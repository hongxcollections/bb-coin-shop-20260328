import { createHmac, timingSafeEqual } from "crypto";
import type { Express, Request, Response } from "express";
import { ENV } from "../_core/env";
import { sdk } from "../_core/sdk";
import { bindIdentity, completeCommentJob, correctSelfChase, executeProxyOutcome, failCommentJob, listPendingCommentJobs, logFbProxyEvent } from "./service";

/**
 * Facebook 官方綁定（優先路徑）：已登入網站用戶跳去 Facebook 官方頁確認，
 * 回傳帳戶編號綁定到現有網站帳戶。密碼唔經我哋，認編號唔認名。
 * 綁定 ID 同群組留言者 ID 係咪同一套，要 UAT 用真帳戶留言核對；
 * 對唔上就用留言驗證碼後備（見 service.issueVerificationCode）。
 */

const fbAppId = () => process.env.FB_PROXY_FACEBOOK_APP_ID || ENV.facebookAppId;
const fbAppSecret = () => process.env.FB_PROXY_FACEBOOK_APP_SECRET || ENV.facebookAppSecret;

function signState(payload: string): string {
  const secret = ENV.cookieSecret || fbAppSecret() || "fb-proxy-state";
  return createHmac("sha256", secret).update(payload).digest("hex").slice(0, 32);
}

function makeState(userId: number, auctionId: number): string {
  const payload = `${userId}.${auctionId}.${Date.now()}`;
  return `${payload}.${signState(payload)}`;
}

function parseState(state: string): { userId: number; auctionId: number } | null {
  const parts = state.split(".");
  if (parts.length !== 4) return null;
  const payload = parts.slice(0, 3).join(".");
  const expected = signState(payload);
  const given = parts[3];
  if (given.length !== expected.length || !timingSafeEqual(Buffer.from(given), Buffer.from(expected))) return null;
  if (Date.now() - Number(parts[2]) > 15 * 60 * 1000) return null;
  return { userId: Number(parts[0]), auctionId: Number(parts[1]) };
}

function redirectUri(req: Request): string {
  const host = req.get("host") ?? "";
  const protocol = host.includes("localhost") ? "http" : "https";
  return `${protocol}://${host}/api/fb-proxy/bind/facebook/callback`;
}

export function registerFbProxyRoutes(app: Express) {
  app.get("/api/fb-proxy/bind/facebook", async (req: Request, res: Response) => {
    const auctionId = Number(req.query.auctionId ?? 0);
    const back = auctionId > 0 ? `/auctions/${auctionId}/proxy` : "/auctions";
    try {
      const user = await sdk.authenticateRequest(req as any);
      if (!user) return res.redirect(302, `/login?redirect=${encodeURIComponent(back)}`);
      if (!fbAppId()) {
        return res.redirect(302, `${back}?bind_error=${encodeURIComponent("Facebook 綁定未設定，請用留言驗證碼")}`);
      }
      const params = new URLSearchParams({
        client_id: fbAppId(),
        redirect_uri: redirectUri(req),
        state: makeState(user.id, auctionId),
        scope: "public_profile",
        response_type: "code",
      });
      return res.redirect(302, `https://www.facebook.com/v19.0/dialog/oauth?${params.toString()}`);
    } catch {
      return res.redirect(302, `/login?redirect=${encodeURIComponent(back)}`);
    }
  });

  app.get("/api/fb-proxy/bind/facebook/callback", async (req: Request, res: Response) => {
    const state = parseState(String(req.query.state ?? ""));
    const back = state && state.auctionId > 0 ? `/auctions/${state.auctionId}/proxy` : "/auctions";
    try {
      if (!state) throw new Error("綁定已過期，請重新撳綁定");
      const user = await sdk.authenticateRequest(req as any);
      if (!user || user.id !== state.userId) throw new Error("登入狀態唔一致，請重新登入再綁定");
      const code = String(req.query.code ?? "");
      if (!code) throw new Error("Facebook 綁定已取消");
      const tokenParams = new URLSearchParams({
        client_id: fbAppId(),
        client_secret: fbAppSecret(),
        redirect_uri: redirectUri(req),
        code,
      });
      const tokenRes = await fetch(`https://graph.facebook.com/v19.0/oauth/access_token?${tokenParams.toString()}`);
      const tokenData: any = await tokenRes.json();
      if (!tokenRes.ok || !tokenData.access_token) throw new Error("Facebook 授權失敗，請用留言驗證碼");
      const meRes = await fetch(
        `https://graph.facebook.com/v19.0/me?fields=id,name&access_token=${encodeURIComponent(tokenData.access_token)}`,
      );
      const me: any = await meRes.json();
      if (!meRes.ok || !me.id) throw new Error("讀唔到 Facebook 帳戶資料，請用留言驗證碼");
      await bindIdentity({ userId: user.id, facebookId: String(me.id), facebookName: String(me.name ?? ""), method: "oauth" });
      return res.redirect(302, `${back}?bound=1`);
    } catch (e: any) {
      await logFbProxyEvent(state?.auctionId || null, state?.userId ?? null, "identity_bind_failed", {
        error: String(e?.message ?? e),
      });
      return res.redirect(302, `${back}?bind_error=${encodeURIComponent(e?.message ?? "綁定失敗，請用留言驗證碼")}`);
    }
  });
}

/** Muse watcher 授權：共享密鑰 header，冇設定 env 一律唔開 */
function watcherAuthorized(req: Request): boolean {
  const secret = process.env.FB_PROXY_WATCHER_SECRET ?? "";
  const given = String(req.get("x-fb-proxy-secret") ?? "");
  if (!secret || given.length !== secret.length) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(secret));
}

export function registerFbProxyWatcherRoutes(app: Express) {
  app.get("/api/fb-proxy/watcher/jobs", async (req: Request, res: Response) => {
    if (!watcherAuthorized(req)) return res.status(401).json({ error: "unauthorized" });
    try { return res.json({ jobs: await listPendingCommentJobs() }); }
    catch (e: any) { return res.status(500).json({ error: String(e?.message ?? e) }); }
  });
  app.post("/api/fb-proxy/watcher/jobs/:id/complete", async (req: Request, res: Response) => {
    if (!watcherAuthorized(req)) return res.status(401).json({ error: "unauthorized" });
    try { return res.json(await completeCommentJob(Number(req.params.id), req.body?.fbCommentId ?? null)); }
    catch (e: any) { return res.status(400).json({ error: String(e?.message ?? e) }); }
  });
  app.post("/api/fb-proxy/watcher/jobs/:id/fail", async (req: Request, res: Response) => {
    if (!watcherAuthorized(req)) return res.status(401).json({ error: "unauthorized" });
    try { return res.json(await failCommentJob(Number(req.params.id), String(req.body?.error ?? "watcher failed"))); }
    catch (e: any) { return res.status(400).json({ error: String(e?.message ?? e) }); }
  });
  /** 監察讀到 Facebook 人手出價即刻餵入，觸發代理追價計算同待發 job */
  app.post("/api/fb-proxy/watcher/ingest", async (req: Request, res: Response) => {
    if (!watcherAuthorized(req)) return res.status(401).json({ error: "unauthorized" });
    try {
      const auctionId = Number(req.body?.auctionId);
      const phase = ["live", "countdown", "closed"].includes(req.body?.phase) ? req.body.phase : "live";
      const manualBids = Array.isArray(req.body?.manualBids) ? req.body.manualBids.slice(0, 500) : [];
      const { outcome, comment } = await executeProxyOutcome({ auctionId, manualBids, phase });
      return res.json({ leader: outcome.leader, price: outcome.price, comment });
    } catch (e: any) { return res.status(400).json({ error: String(e?.message ?? e) }); }
  });
  /** 更正自己代理追自己事故（商戶指示）：改返 executed/floor 再 reconcile 重算 */
  app.post("/api/fb-proxy/watcher/correct-self-chase", async (req: Request, res: Response) => {
    if (!watcherAuthorized(req)) return res.status(401).json({ error: "unauthorized" });
    try {
      const result = await correctSelfChase({
        auctionId: Number(req.body?.auctionId),
        facebookName: String(req.body?.facebookName ?? ""),
        executedPrice: Number(req.body?.executedPrice),
        floorAmount: Number(req.body?.floorAmount),
        manualBids: Array.isArray(req.body?.manualBids) ? req.body.manualBids.slice(0, 500) : [],
      });
      return res.json({ correctedRegistrationId: result.correctedRegistrationId, leader: result.outcome.leader, price: result.outcome.price, comment: result.comment });
    } catch (e: any) { return res.status(400).json({ error: String(e?.message ?? e) }); }
  });
}
