import crypto from "node:crypto";
import { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";
import type { Express, Request, Response } from "express";
import axios from "axios";
import * as db from "../db";
import { getSessionCookieOptions } from "./cookies";
import { sdk } from "./sdk";
import { ENV } from "./env";
import { sanitizeReturnPath } from "@shared/returnTo";

// ─── Facebook OAuth helpers ──────────────────────────────────────────────────

async function exchangeFacebookCode(code: string, redirectUri: string): Promise<string> {
  const params = new URLSearchParams({
    code,
    client_id: ENV.facebookAppId,
    client_secret: ENV.facebookAppSecret,
    redirect_uri: redirectUri,
  });
  const { data } = await axios.get<{ access_token: string }>(
    `https://graph.facebook.com/v19.0/oauth/access_token?${params.toString()}`
  );
  return data.access_token;
}

interface FacebookUserInfo {
  id: string;
  name: string;
  email?: string;
  picture?: { data?: { url?: string } };
}

async function getFacebookUserInfo(accessToken: string): Promise<FacebookUserInfo> {
  const { data } = await axios.get<FacebookUserInfo>(
    `https://graph.facebook.com/v19.0/me?fields=id,name,email,picture&access_token=${accessToken}`
  );
  return data;
}

function getQueryParam(req: Request, key: string): string | undefined {
  const value = req.query[key];
  return typeof value === "string" ? value : undefined;
}

interface GoogleTokenResponse {
  access_token: string;
  id_token: string;
  token_type: string;
  expires_in: number;
}

interface GoogleUserInfo {
  sub: string;
  name: string;
  email: string;
  picture: string;
  email_verified: boolean;
}

async function exchangeGoogleCode(code: string, redirectUri: string): Promise<GoogleTokenResponse> {
  const params = new URLSearchParams({
    code,
    client_id: ENV.googleClientId,
    client_secret: ENV.googleClientSecret,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });

  const { data } = await axios.post<GoogleTokenResponse>(
    "https://oauth2.googleapis.com/token",
    params.toString(),
    { headers: { "Content-Type": "application/x-www-form-urlencoded" } }
  );

  return data;
}

async function getGoogleUserInfo(accessToken: string): Promise<GoogleUserInfo> {
  const { data } = await axios.get<GoogleUserInfo>(
    "https://www.googleapis.com/oauth2/v3/userinfo",
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  return data;
}

// ─── 暫時停用：Google OAuth / 電郵類註冊 ───────────────────────────────────────
// 現階段網站只接受手機號碼註冊。
// - GOOGLE_OAUTH_NEW_USER_ENABLED = false：Google OAuth 唔可以開新帳號（已存在嘅 Google 用戶仍然可以登入）
// - 若需重新啟用，將下方常數改為 true，並同步更新 client/src/const.ts 嘅 getLoginUrl()
const GOOGLE_OAUTH_NEW_USER_ENABLED = true;

export function registerOAuthRoutes(app: Express) {
  // ─── Facebook Login: redirect to FB OAuth ────────────────────────────────
  app.get("/api/auth/facebook", async (req: Request, res: Response) => {
    const returnTo = sanitizeReturnPath(getQueryParam(req, "returnTo") ?? getQueryParam(req, "from") ?? getQueryParam(req, "redirect"));
    const loginWithReturn = (msg: string) =>
      "/login?error=" + encodeURIComponent(msg) + (returnTo !== "/" ? "&returnTo=" + encodeURIComponent(returnTo) : "");
    const enabled = await db.getSiteSetting("facebookLoginEnabled");
    if (enabled !== "true") {
      res.redirect(302, loginWithReturn("Facebook 登入功能未開啟"));
      return;
    }
    if (!ENV.facebookAppId) {
      res.redirect(302, loginWithReturn("Facebook 登入未設定"));
      return;
    }
    const forwardedProto = req.headers["x-forwarded-proto"];
    const protocol = typeof forwardedProto === "string" ? forwardedProto.split(",")[0].trim() : req.protocol;
    const host = req.get("host");
    const redirectUri = `${protocol}://${host}/api/auth/facebook/callback`;
    const params = new URLSearchParams({
      client_id: ENV.facebookAppId,
      redirect_uri: redirectUri,
      scope: "public_profile",
      response_type: "code",
      state: encodeURIComponent(returnTo),
    });
    res.redirect(302, `https://www.facebook.com/v19.0/dialog/oauth?${params.toString()}`);
  });

  // ─── Facebook Login: handle callback ─────────────────────────────────────
  app.get("/api/auth/facebook/callback", async (req: Request, res: Response) => {
    const code = getQueryParam(req, "code");
    const fbError = getQueryParam(req, "error");
    const returnTo = sanitizeReturnPath(getQueryParam(req, "state"));
    const loginWithReturn = (msg: string) =>
      "/login?error=" + encodeURIComponent(msg) + (returnTo !== "/" ? "&returnTo=" + encodeURIComponent(returnTo) : "");
    if (fbError || !code) {
      res.redirect(302, loginWithReturn("Facebook 登入取消或失敗，請重試"));
      return;
    }
    try {
      const enabled = await db.getSiteSetting("facebookLoginEnabled");
      if (enabled !== "true") {
        res.redirect(302, loginWithReturn("Facebook 登入功能未開啟"));
        return;
      }
      const forwardedProto = req.headers["x-forwarded-proto"];
      const protocol = typeof forwardedProto === "string" ? forwardedProto.split(",")[0].trim() : req.protocol;
      const host = req.get("host");
      const redirectUri = `${protocol}://${host}/api/auth/facebook/callback`;
      const accessToken = await exchangeFacebookCode(code, redirectUri);
      const userInfo = await getFacebookUserInfo(accessToken);
      const openId = `facebook_${userInfo.id}`;
      console.log(`[Facebook OAuth] User login - openId: ${openId}, name: ${userInfo.name}, hasEmail: ${!!userInfo.email}`);
      // 只在用戶尚未有 email 時才填入 FB email，避免覆蓋用戶手動設定的 email
      const existing = await db.getUserByOpenId(openId);
      const isNewUser = !existing;
      const emailToSave = existing?.email ? undefined : (userInfo.email ?? null);
      await db.upsertUser({
        openId,
        name: userInfo.name || null,
        ...(emailToSave !== undefined ? { email: emailToSave } : {}),
        loginMethod: "facebook",
        lastSignedIn: new Date(),
        photoUrl: userInfo.picture?.data?.url ?? null,
      });
      // 新用戶自動升銀會員
      if (isNewUser) {
        try {
          const newUser = await db.getUserByOpenId(openId);
          if (newUser?.id) {
            await db.setUserMemberLevel(newUser.id, 'silver');
            console.log(`[Facebook OAuth] New user auto-upgraded to silver: userId=${newUser.id}`);
          }
        } catch (e) {
          console.error('[Facebook OAuth] Failed to set silver level for new user', e);
        }
      }
      const sessionToken = await sdk.createSessionToken(openId, {
        name: userInfo.name || "",
        expiresInMs: ONE_YEAR_MS,
      });
      const cookieOptions = getSessionCookieOptions(req);
      res.cookie(COOKIE_NAME, sessionToken, { ...cookieOptions, maxAge: ONE_YEAR_MS });
      res.redirect(302, returnTo);
    } catch (err) {
      console.error("[Facebook OAuth] Callback failed", err);
      res.redirect(302, loginWithReturn("Facebook 登入失敗，請稍後再試"));
    }
  });

  app.get("/api/oauth/callback", async (req: Request, res: Response) => {
    const code = getQueryParam(req, "code");
    const state = getQueryParam(req, "state");

    if (!code) {
      res.status(400).json({ error: "code is required" });
      return;
    }

    try {
      // Use Google OAuth if Google credentials are configured
      if (ENV.googleClientId && ENV.googleClientSecret) {
        // Railway uses X-Forwarded-Proto which may contain multiple values like "https,http"
        // Take the first value (the outermost proxy protocol)
        const forwardedProto = req.headers["x-forwarded-proto"];
        const protocol = typeof forwardedProto === "string"
          ? forwardedProto.split(",")[0].trim()
          : req.protocol;
        const host = req.get("host");
        const redirectUri = `${protocol}://${host}/api/oauth/callback`;
        console.log(`[OAuth] Callback - protocol: ${protocol}, host: ${host}, redirectUri: ${redirectUri}`);
        const tokenResponse = await exchangeGoogleCode(code, redirectUri);
        const userInfo = await getGoogleUserInfo(tokenResponse.access_token);

        const openId = `google_${userInfo.sub}`;

        const existing = await db.getUserByOpenId(openId);
        const isNewGoogleUser = !existing;

        if (!existing && !GOOGLE_OAUTH_NEW_USER_ENABLED) {
          console.warn(`[OAuth] Blocked new Google registration - openId: ${openId}, email: ${userInfo.email}`);
          const rt = sanitizeReturnPath(state);
          res.redirect(302, "/login?error=" + encodeURIComponent("Google 註冊功能暫時停用，請使用手機號碼註冊") + (rt !== "/" ? "&returnTo=" + encodeURIComponent(rt) : ""));
          return;
        }

        console.log(`[OAuth] Google user login - openId: ${openId}, email: ${userInfo.email}, name: ${userInfo.name}, isNew: ${isNewGoogleUser}`);

        await db.upsertUser({
          openId,
          name: userInfo.name || null,
          email: userInfo.email ?? null,
          loginMethod: "google",
          lastSignedIn: new Date(),
          photoUrl: userInfo.picture ?? null,
        });

        // 新用戶自動升銀會員
        if (isNewGoogleUser) {
          try {
            const newUser = await db.getUserByOpenId(openId);
            if (newUser?.id) {
              await db.setUserMemberLevel(newUser.id, 'silver');
              console.log(`[OAuth] New Google user auto-upgraded to silver: userId=${newUser.id}`);
            }
          } catch (e) {
            console.error('[OAuth] Failed to set silver level for new Google user', e);
          }
        }

        // 註：早鳥領取只對電話註冊（/api/auth/register with phone）生效，Google OAuth 唔會觸發。

        const sessionToken = await sdk.createSessionToken(openId, {
          name: userInfo.name || "",
          expiresInMs: ONE_YEAR_MS,
        });

        const cookieOptions = getSessionCookieOptions(req);
        res.cookie(COOKIE_NAME, sessionToken, { ...cookieOptions, maxAge: ONE_YEAR_MS });
        const redirectTo = sanitizeReturnPath(state);
        res.redirect(302, redirectTo);
        return;
      }

      // Fallback: Manus OAuth
      if (!state) {
        res.status(400).json({ error: "state is required" });
        return;
      }

      const tokenResponse = await sdk.exchangeCodeForToken(code, state);
      const userInfo = await sdk.getUserInfo(tokenResponse.accessToken);

      if (!userInfo.openId) {
        res.status(400).json({ error: "openId missing from user info" });
        return;
      }

      await db.upsertUser({
        openId: userInfo.openId,
        name: userInfo.name || null,
        email: userInfo.email ?? null,
        loginMethod: userInfo.loginMethod ?? userInfo.platform ?? null,
        lastSignedIn: new Date(),
      });

      const sessionToken = await sdk.createSessionToken(userInfo.openId, {
        name: userInfo.name || "",
        expiresInMs: ONE_YEAR_MS,
      });

      const cookieOptions = getSessionCookieOptions(req);
      res.cookie(COOKIE_NAME, sessionToken, { ...cookieOptions, maxAge: ONE_YEAR_MS });
      res.redirect(302, "/");
    } catch (error) {
      console.error("[OAuth] Callback failed", error);
      res.status(500).json({ error: "OAuth callback failed" });
    }
  });

  // ─── One-Click Facebook Fan Page OAuth Connect (CardZx Merchant / Admin) ──
  const signFbPageState = (payload: { userId: number; mode: "merchant" | "admin"; ts: number }) => {
    const secret = ENV.cookieSecret || ENV.facebookAppSecret || "fb-page-state-secret";
    const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
    const sig = crypto.createHmac("sha256", secret).update(encoded).digest("base64url");
    return `${encoded}.${sig}`;
  };

  const verifyFbPageState = (
    raw: string | undefined
  ): { userId: number; mode: "merchant" | "admin"; ts: number } | null => {
    if (!raw || !raw.includes(".")) return null;
    const [encoded, sig] = raw.split(".");
    if (!encoded || !sig) return null;
    const secret = ENV.cookieSecret || ENV.facebookAppSecret || "fb-page-state-secret";
    const expected = crypto.createHmac("sha256", secret).update(encoded).digest("base64url");
    if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
      return null;
    }
    try {
      const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
      if (
        typeof parsed?.userId !== "number" ||
        (parsed?.mode !== "merchant" && parsed?.mode !== "admin") ||
        typeof parsed?.ts !== "number"
      ) {
        return null;
      }
      if (Date.now() - parsed.ts > 10 * 60 * 1000) return null;
      return parsed;
    } catch {
      return null;
    }
  };

  const getReturnPath = (mode: "merchant" | "admin") =>
    mode === "admin" ? "/admin/settings" : "/merchant-settings";

  app.get("/api/auth/facebook-page/start", async (req: Request, res: Response) => {
    const mode: "merchant" | "admin" = getQueryParam(req, "mode") === "admin" ? "admin" : "merchant";
    const returnPath = getReturnPath(mode);

    let user: Awaited<ReturnType<typeof sdk.authenticateRequest>> | null = null;
    try {
      user = await sdk.authenticateRequest(req);
    } catch {
      user = null;
    }
    if (!user) {
      res.redirect(302, `/login?from=${encodeURIComponent(returnPath)}`);
      return;
    }

    const isAdmin = user.role === "admin";
    if (mode === "admin" && !isAdmin) {
      res.redirect(302, `${returnPath}?fb_page_error=${encodeURIComponent("只有管理員可設定全站預設專頁")}`);
      return;
    }
    if (mode === "merchant" && !isAdmin) {
      const appRow = await db.getMerchantApplicationByUser(user.id);
      if (appRow?.status !== "approved") {
        res.redirect(302, `${returnPath}?fb_page_error=${encodeURIComponent("只有已認證商戶可連結專屬 Facebook 專頁")}`);
        return;
      }
    }

    if (!ENV.facebookAppId || !ENV.facebookAppSecret) {
      res.redirect(
        302,
        `${returnPath}?fb_page_error=${encodeURIComponent("系統尚未設定 FACEBOOK_APP_ID / FACEBOOK_APP_SECRET，請管理員於環境變數補齊")}`
      );
      return;
    }

    const forwardedProto = req.headers["x-forwarded-proto"];
    const protocol = typeof forwardedProto === "string" ? forwardedProto.split(",")[0].trim() : req.protocol;
    const host = req.get("host");
    const redirectUri = `${protocol}://${host}/api/auth/facebook-page/callback`;
    const state = signFbPageState({ userId: user.id, mode, ts: Date.now() });

    const params = new URLSearchParams({
      client_id: ENV.facebookAppId,
      redirect_uri: redirectUri,
      scope: "pages_show_list,pages_read_engagement,pages_manage_posts,business_management",
      response_type: "code",
      state,
      auth_type: "rerequest",
    });
    res.redirect(302, `https://www.facebook.com/v20.0/dialog/oauth?${params.toString()}`);
  });

  app.get("/api/auth/facebook-page/callback", async (req: Request, res: Response) => {
    const state = verifyFbPageState(getQueryParam(req, "state"));
    const returnPath = getReturnPath(state?.mode ?? "merchant");
    const fbError = getQueryParam(req, "error");
    const fbErrorDesc = getQueryParam(req, "error_description");
    const code = getQueryParam(req, "code");

    if (!state) {
      res.redirect(302, `${returnPath}?fb_page_error=${encodeURIComponent("授權驗證已過期，請重新點選「一鍵連結 Facebook 專頁」")}`);
      return;
    }
    if (fbError || !code) {
      res.redirect(
        302,
        `${returnPath}?fb_page_error=${encodeURIComponent(fbErrorDesc || "已取消 Facebook 專頁授權，請重試")}`
      );
      return;
    }

    let user: Awaited<ReturnType<typeof sdk.authenticateRequest>> | null = null;
    try {
      user = await sdk.authenticateRequest(req);
    } catch {
      user = null;
    }
    if (!user || user.id !== state.userId) {
      res.redirect(302, `${returnPath}?fb_page_error=${encodeURIComponent("登入狀態已變更，請重新登入後再授權")}`);
      return;
    }

    try {
      const forwardedProto = req.headers["x-forwarded-proto"];
      const protocol = typeof forwardedProto === "string" ? forwardedProto.split(",")[0].trim() : req.protocol;
      const host = req.get("host");
      const redirectUri = `${protocol}://${host}/api/auth/facebook-page/callback`;

      // 1. Exchange code for short-lived User Access Token
      const shortParams = new URLSearchParams({
        client_id: ENV.facebookAppId,
        client_secret: ENV.facebookAppSecret,
        redirect_uri: redirectUri,
        code,
      });
      const shortRes = await fetch(`https://graph.facebook.com/v20.0/oauth/access_token?${shortParams.toString()}`);
      const shortData: any = await shortRes.json().catch(() => ({}));
      if (!shortRes.ok || !shortData?.access_token) {
        const msg = shortData?.error?.message || "無法取得 Facebook 授權權杖";
        res.redirect(302, `${returnPath}?fb_page_error=${encodeURIComponent(msg)}`);
        return;
      }

      // 2. Exchange for Long-Lived User Access Token so Page Access Tokens never expire
      let userToken = String(shortData.access_token);
      try {
        const longParams = new URLSearchParams({
          grant_type: "fb_exchange_token",
          client_id: ENV.facebookAppId,
          client_secret: ENV.facebookAppSecret,
          fb_exchange_token: userToken,
        });
        const longRes = await fetch(`https://graph.facebook.com/v20.0/oauth/access_token?${longParams.toString()}`);
        const longData: any = await longRes.json().catch(() => ({}));
        if (longRes.ok && longData?.access_token) {
          userToken = String(longData.access_token);
        }
      } catch {
        // Fallback to short-lived token if exchange fails
      }

      // 3. Fetch managed Facebook Pages (personal + Business Portfolio owned/client pages)
      const pagesRes = await fetch(
        `https://graph.facebook.com/v20.0/me/accounts?fields=id,name,access_token,picture{url}&limit=100&access_token=${encodeURIComponent(userToken)}`
      );
      const pagesData: any = await pagesRes.json().catch(() => ({}));
      if (!pagesRes.ok || pagesData?.error) {
        const msg = pagesData?.error?.message || "讀取 Facebook 專頁清單失敗";
        res.redirect(302, `${returnPath}?fb_page_error=${encodeURIComponent(msg)}`);
        return;
      }

      const pageMap = new Map<string, { id: string; name: string; accessToken: string; pictureUrl: string | null }>();
      const addPages = (list: any) => {
        if (!Array.isArray(list)) return;
        for (const p of list) {
          if (!p?.id || !p?.access_token) continue;
          const id = String(p.id);
          if (!pageMap.has(id)) {
            pageMap.set(id, {
              id,
              name: String(p.name || p.id),
              accessToken: String(p.access_token),
              pictureUrl: typeof p?.picture?.data?.url === "string" ? p.picture.data.url : null,
            });
          }
        }
      };

      addPages(pagesData?.data);

      // Also fetch Business Portfolio pages (owned_pages + client_pages)
      try {
        const bizRes = await fetch(
          `https://graph.facebook.com/v20.0/me/businesses?fields=id,name,owned_pages.limit(100){id,name,access_token,picture{url}},client_pages.limit(100){id,name,access_token,picture{url}}&limit=50&access_token=${encodeURIComponent(userToken)}`
        );
        const bizData: any = await bizRes.json().catch(() => ({}));
        if (bizRes.ok && Array.isArray(bizData?.data)) {
          for (const biz of bizData.data) {
            addPages(biz?.owned_pages?.data);
            addPages(biz?.client_pages?.data);
          }
        }
      } catch {
        // Non-fatal: personal pages from me/accounts are already collected
      }

      const pages = Array.from(pageMap.values());

      if (pages.length === 0) {
        res.redirect(
          302,
          `${returnPath}?fb_page_error=${encodeURIComponent("找不到可管理的 Facebook 專頁，請確認在授權畫面有勾選你的專頁")}`
        );
        return;
      }

      const {
        getCardFbShareConfigRaw,
        saveCardFbShareConfig,
        storePendingFbPageChoices,
      } = await import("../cardFbShare");

      if (pages.length === 1) {
        const only = pages[0];
        const ownerUserId = state.mode === "admin" ? 0 : user.id;
        const existing = await getCardFbShareConfigRaw(ownerUserId);
        await saveCardFbShareConfig(ownerUserId, {
          pageName: only.name,
          pageId: only.id,
          pageAccessToken: only.accessToken,
          clearToken: false,
          autoShareEnabled: existing ? existing.autoShareEnabled : true,
          autoShareListing: existing ? existing.autoShareListing : true,
          autoShareWtb: existing ? existing.autoShareWtb : true,
          postMode: existing ? existing.postMode : "link",
          customTemplate: existing?.customTemplate ?? null,
        });
        res.redirect(
          302,
          `${returnPath}?fb_page_connected=1&fb_page_name=${encodeURIComponent(only.name)}`
        );
        return;
      }

      const pickToken = storePendingFbPageChoices(user.id, state.mode, pages);
      res.redirect(302, `${returnPath}?fb_page_pick=${encodeURIComponent(pickToken)}`);
    } catch (err: any) {
      console.error("[Facebook Page OAuth] Callback error:", err);
      res.redirect(
        302,
        `${returnPath}?fb_page_error=${encodeURIComponent(err?.message || "連結 Facebook 專頁時發生錯誤，請稍後再試")}`
      );
    }
  });
}
