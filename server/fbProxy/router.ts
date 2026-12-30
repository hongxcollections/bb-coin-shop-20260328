import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { publicProcedure, protectedProcedure, adminProcedure, router } from "../_core/trpc";
import { getAuctionById, getUserById } from "../db";
import { MERCHANT_VISIBILITY_NOTICE, reminderProxyLine } from "./engine";
import {
  adminBindIdentity,
  adminGetBinding,
  bindWithPhoneOtp,
  sendPhoneBindOtp,
  cancelProxy,
  executeProxyOutcome,
  getIdentity,
  getPublicState,
  isProxyEnabledFor,
  issueVerificationCode,
  listRegistrations,
  merchantView,
  merchantProxyStates,
  setGlobalProxyEnabled,
  getProxyEnableState,
  modifyProxy,
  myProxyTimeline,
  registerProxy,
  reevaluateProxy,
  settlementBasis,
  unbindIdentity,
  setCampaign,
  verifyCommentCode,
} from "./service";

function wrap<T>(fn: () => Promise<T>): Promise<T> {
  return fn().catch((e: any) => {
    if (e instanceof TRPCError) throw e;
    throw new TRPCError({ code: "BAD_REQUEST", message: e?.message ?? "代理出價處理失敗" });
  });
}

async function assertMerchantOwner(auctionId: number, user: { id: number; role?: string | null }) {
  const auction: any = await getAuctionById(auctionId);
  if (!auction) throw new TRPCError({ code: "NOT_FOUND", message: "找不到拍賣" });
  if (auction.createdBy !== user.id && user.role !== "admin") {
    throw new TRPCError({ code: "FORBIDDEN", message: "只有所屬商戶或管理員可以睇代理後台" });
  }
  return auction;
}

export const fbProxyRouter = router({
  /** 公開狀態：只回人數同標籤，唔回名同上限 */
  publicState: publicProcedure
    .input(z.object({ auctionId: z.number().int().positive() }))
    .query(({ input }) => wrap(() => getPublicState(input.auctionId))),

  /** 登記頁資料：商戶可睇上限嘅聲明要顯示俾用戶睇 */
  registrationInfo: protectedProcedure
    .input(z.object({ auctionId: z.number().int().positive() }))
    .query(async ({ input, ctx }) =>
      wrap(async () => {
        const state = await getPublicState(input.auctionId);
        const identity = await getIdentity(ctx.user.id);
        const mine = (await listRegistrations(input.auctionId)).find((r) => r.userId === ctx.user.id) ?? null;
        return {
          ...state,
          merchantVisibilityNotice: MERCHANT_VISIBILITY_NOTICE,
          identity: identity
            ? {
                bound: !String(identity.facebookId).startsWith("pending_"),
                facebookName: identity.facebookName ?? null,
                phone: identity.phone ?? null,
                method: identity.method,
                identityStatus: identity.identityStatus,
              }
            : { bound: false, facebookName: null, phone: null, method: null, identityStatus: "unknown" },
          // 已用電話註冊可預填，仍要收碼確認一次
          prefillPhone: (ctx.user as any).phone ?? identity?.phone ?? null,
          myTimeline: await myProxyTimeline(input.auctionId, ctx.user.id),
          settlementBasis: await settlementBasis(input.auctionId, ctx.user.id),
          myRegistration: mine
            ? {
                maxAmount: mine.maxAmount,
                status: mine.status,
                used: mine.used,
                executedPrice: mine.executedPrice,
                floorAmount: mine.floorAmount,
              }
            : null,
        };
      }),
    ),

  /** 主綁定：Facebook 用戶名 + 手機驗證碼（一次性；改名重新驗證） */
  sendBindOtp: protectedProcedure
    .input(z.object({ facebookName: z.string().min(1).max(100), phone: z.string().min(7).max(32) }))
    .mutation(({ input, ctx }) => wrap(() => sendPhoneBindOtp({ userId: ctx.user.id, ...input }))),

  bindWithPhoneOtp: protectedProcedure
    .input(z.object({
      facebookName: z.string().min(1).max(100),
      phone: z.string().min(7).max(32),
      code: z.string().min(6).max(6),
    }))
    .mutation(({ input, ctx }) =>
      wrap(async () => {
        const identity: any = await bindWithPhoneOtp({ userId: ctx.user.id, ...input });
        return { bound: true, facebookName: identity?.facebookName ?? input.facebookName, phone: identity?.phone ?? input.phone };
      }),
    ),

  /** 超級管理員後台：查某會員代理綁定狀態 */
  adminBinding: adminProcedure
    .input(z.object({ userId: z.number().int().positive() }))
    .query(({ input }) => wrap(() => adminGetBinding(input.userId))),

  /** 超級管理員後台：只輸入 Facebook 用戶名代會員登記代理出價綁定（唔使驗證碼） */
  adminBind: adminProcedure
    .input(z.object({ userId: z.number().int().positive(), facebookName: z.string().min(1).max(100) }))
    .mutation(({ input, ctx }) =>
      wrap(async () => {
        const target: any = await getUserById(input.userId);
        if (!target) throw new Error("找不到用戶");
        return adminBindIdentity({
          userId: input.userId,
          facebookName: input.facebookName,
          actorId: ctx.user.id,
          userPhone: target.phone ?? null,
        });
      }),
    ),

  /** 超級管理員後台：取消某會員代理登記綁定（生效中代理一併取消，已執行價保留） */
  adminUnbind: adminProcedure
    .input(z.object({ userId: z.number().int().positive() }))
    .mutation(({ input }) => wrap(() => unbindIdentity({ userId: input.userId }))),

  /** 取消綁定 Facebook 用戶：有生效中代理登記會一併取消（已執行價仍然有效） */
  unbind: protectedProcedure.mutation(({ ctx }) => wrap(() => unbindIdentity({ userId: ctx.user.id }))),

  register: protectedProcedure
    .input(z.object({ auctionId: z.number().int().positive(), maxAmount: z.number().positive(), consent: z.boolean().optional() }))
    .mutation(({ input, ctx }) =>
      wrap(() => registerProxy({ auctionId: input.auctionId, user: ctx.user as any, maxAmount: input.maxAmount, consent: input.consent })),
    ),

  modify: protectedProcedure
    .input(z.object({ auctionId: z.number().int().positive(), maxAmount: z.number().positive(), consent: z.boolean().optional() }))
    .mutation(({ input, ctx }) =>
      wrap(() => modifyProxy({ auctionId: input.auctionId, userId: ctx.user.id, maxAmount: input.maxAmount, consent: input.consent })),
    ),

  /** 安全重新評估：用戶主動撳先重新計算領先顯示，唔改登記資料 */
  reevaluate: protectedProcedure
    .input(z.object({ auctionId: z.number().int().positive() }))
    .mutation(({ input, ctx }) => wrap(() => reevaluateProxy({ auctionId: input.auctionId, userId: ctx.user.id }))),

  cancel: protectedProcedure
    .input(z.object({ auctionId: z.number().int().positive() }))
    .mutation(({ input, ctx }) => wrap(() => cancelProxy({ auctionId: input.auctionId, userId: ctx.user.id }))),

  /** 驗證碼後備：官方綁定失敗／ID 對唔上先用 */
  issueVerificationCode: protectedProcedure.mutation(({ ctx }) => wrap(() => issueVerificationCode(ctx.user.id))),

  verifyCommentCode: protectedProcedure
    .input(
      z.object({
        userId: z.number().int().positive(),
        code: z.string().min(4).max(32),
        commenterFacebookId: z.string().min(1).max(64),
        commenterName: z.string().min(1).max(255),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      if (ctx.user.role !== "admin") {
        // 商戶只可以核對自己帖嘅留言；呢度要求管理員或商戶身分由前端帖上下文把關，
        // 後端再驗證 actor 係 admin 或已批商戶（簡化：admin 先行，商戶核對經 merchantView 流程）
        const { getMerchantApplicationByUser } = await import("../db");
        const app = await getMerchantApplicationByUser(ctx.user.id);
        if ((app as any)?.status !== "approved") {
          throw new TRPCError({ code: "FORBIDDEN", message: "只有商戶或管理員可以核對驗證碼留言" });
        }
      }
      return wrap(() => verifyCommentCode({ ...input, actorId: ctx.user.id }));
    }),

  /** 商戶後台拍賣頁：頂部全部開／全部關 + 每帖狀態（逐行開關） */
  merchantProxyStates: protectedProcedure.query(async ({ ctx }) => {
    const { getMerchantApplicationByUser } = await import("../db");
    const app = await getMerchantApplicationByUser(ctx.user.id);
    if (ctx.user.role !== "admin" && (app as any)?.status !== "approved") {
      throw new TRPCError({ code: "FORBIDDEN", message: "只有商戶或管理員可以睇代理後台" });
    }
    return wrap(() => merchantProxyStates(ctx.user.id, ctx.user.role === "admin"));
  }),

  /** 全部關＝全域暫停；全部開只解除全域暫停，逐帖關閉嘅帖維持關閉 */
  setGlobal: protectedProcedure
    .input(z.object({ enabled: z.boolean() }))
    .mutation(async ({ input, ctx }) => {
      const { getMerchantApplicationByUser } = await import("../db");
      const app = await getMerchantApplicationByUser(ctx.user.id);
      if (ctx.user.role !== "admin" && (app as any)?.status !== "approved") {
        throw new TRPCError({ code: "FORBIDDEN", message: "只有商戶或管理員可以開關代理出價" });
      }
      return wrap(() => setGlobalProxyEnabled({ enabled: input.enabled, actorId: ctx.user.id }));
    }),

  /** 商戶逐帖開／關代理：展示型預設開，關咗停登記同追價，已執行價保留 */
  setCampaign: protectedProcedure
    .input(
      z.object({
        auctionId: z.number().int().positive(),
        enabled: z.boolean(),
        fbPostId: z.string().max(64).nullable().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await assertMerchantOwner(input.auctionId, ctx.user as any);
      return wrap(() =>
        setCampaign({ auctionId: input.auctionId, enabled: input.enabled, fbPostId: input.fbPostId ?? null, actorId: ctx.user.id }),
      );
    }),

  /** 商戶後台：登記人、Facebook 名、上限、狀態、執行紀錄（查閱會留紀錄） */
  merchantView: protectedProcedure
    .input(z.object({ auctionId: z.number().int().positive() }))
    .query(async ({ input, ctx }) => {
      await assertMerchantOwner(input.auctionId, ctx.user as any);
      return wrap(async () => ({
        enabled: await isProxyEnabledFor(input.auctionId),
        state: await getProxyEnableState(input.auctionId),
        ...(await merchantView(input.auctionId, ctx.user.id)),
      }));
    }),

  /** 監察流程餵入 Facebook 人手出價後執行代理計算（dry-run 預設唔真留言） */
  ingestManualBids: protectedProcedure
    .input(
      z.object({
        auctionId: z.number().int().positive(),
        phase: z.enum(["live", "countdown", "closed"]).default("live"),
        manualBids: z
          .array(
            z.object({
              facebookId: z.string().max(64).nullable(),
              name: z.string().min(1).max(255),
              amount: z.number().min(0),
              at: z.number(),
            }),
          )
          .max(500),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await assertMerchantOwner(input.auctionId, ctx.user as any);
      return wrap(() =>
        executeProxyOutcome({ auctionId: input.auctionId, manualBids: input.manualBids, phase: input.phase }),
      );
    }),

  /** 20:00／21:00 提醒加行文案（只限開代理帖；21:30 截止，兩次都寫 9時半停止） */
  reminderLine: publicProcedure
    .input(z.object({ auctionId: z.number().int().positive(), kind: z.enum(["two_hours", "one_hour"]) }))
    .query(async ({ input }) => ({
      line: reminderProxyLine(input.kind, await isProxyEnabledFor(input.auctionId)),
    })),
});
