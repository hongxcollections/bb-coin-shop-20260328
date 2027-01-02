import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { protectedProcedure, publicProcedure, router } from "../_core/trpc";
import {
  addManualEntry, addTicketImages, clearTicketImages, completeRound, deleteEntry, deleteRound, fetchOfficialResult, generateFillNumbers, isOperator, myEntry, operatorMarkSix,
  pendingPaymentCount, publicMarkSix, registerEntry, removeTicketImage, saveRound, setEntryStatus, setPayoutDone,
  setResult, updateEntryAmount, updateNomination,
} from "./service";

const wrap = async <T>(fn: () => Promise<T>): Promise<T> => {
  try { return await fn(); }
  catch (e: any) { throw new TRPCError({ code: "BAD_REQUEST", message: e?.message ?? "操作失敗" }); }
};

/**
 * 操作員：超級管理員（role='admin'）或已批准商戶「大BB錢幣店」。
 * Server-side 查 merchantApplications，唔信 client。
 */
const operatorProcedure = protectedProcedure.use(async (opts) => {
  const { ctx, next } = opts;
  if (!(await isOperator(ctx.user))) {
    throw new TRPCError({ code: "FORBIDDEN", message: "只限超級管理員同大BB錢幣店商戶操作" });
  }
  return next({ ctx });
});

/**
 * 六合彩夾份團：公開名單（無單據、無電話）；登記要手機登入綁戶口；
 * 管理批核喺公開頁操作員區，唔設後台頁。
 */
export const markSixPoolRouter = router({
  public: publicProcedure.query(({ ctx }) => wrap(async () => publicMarkSix(!!ctx.user, ctx.user?.id ?? null, ctx.user ? await isOperator(ctx.user) : false))),

  /** 登入用戶係咪操作員（只回 boolean，唔回任何單據／電話） */
  operatorCheck: protectedProcedure.query(async ({ ctx }) => ({
    isOperator: await isOperator(ctx.user),
  })),

  myEntry: protectedProcedure.query(({ ctx }) => wrap(() => myEntry(ctx.user.id))),

  register: protectedProcedure
    .input(z.object({
      roundId: z.number().int().positive(),
      fbName: z.string().min(1).max(255),
      amount: z.number().int().min(10).refine((v)=>v%10===0,"金額必須係$10倍數"),
      nominatedNumber: z.number().int().min(1).max(49).nullable(),
      adultConfirmed: z.literal(true),
      receiptImage: z.string().max(3_000_000),
    }))
    .mutation(({ ctx, input }) => wrap(() => registerEntry({
      ...input,
      userId: ctx.user.id,
      phone: ctx.user.phone ?? "",
    }))),

  updateNomination: protectedProcedure
    .input(z.object({
      entryId: z.number().int().positive(),
      nominatedNumber: z.number().int().min(1).max(49).nullable(),
    }))
    .mutation(({ ctx, input }) =>
      wrap(() => updateNomination(ctx.user.id, input.entryId, input.nominatedNumber))),

  /** 操作員待核對付款人數（全站頂部提示用；非操作員 FORBIDDEN） */
  pendingCount: operatorProcedure.query(() => wrap(() => pendingPaymentCount())),
  operatorList: operatorProcedure.query(() => wrap(() => operatorMarkSix())),
  saveRound: operatorProcedure
    .input(z.object({
      id: z.number().int().positive().optional(),
      title: z.string().min(1).max(255),
      drawDate: z.string(),
      sharePrice: z.number().positive(),
      totalShares: z.number().int().min(1).max(10000),
      maxSharesPerUser: z.number().int().min(1).max(10000).optional(),
      deadline: z.string(),
      ticketPlan: z.string().max(500).nullish(),
      paymentInfo: z.string().max(2000).nullish(),
      fbPostUrl: z.string().max(500).nullish(),
      status: z.enum(["draft", "open", "closed", "cancelled", "drawn", "completed"]),
    }))
    .mutation(({ input }) => wrap(() => saveRound(input))),
  setEntryStatus: operatorProcedure
    .input(z.object({
      entryId: z.number().int().positive(),
      status: z.enum(["pending", "confirmed", "rejected", "refunded", "cancelled"]),
    }))
    .mutation(({ input }) => wrap(() => setEntryStatus(input.entryId, input.status))),
  addManualEntry: operatorProcedure
    .input(z.object({
      roundId: z.number().int().positive(),
      fbName: z.string().min(1).max(255),
      amount: z.number().int().min(10).refine((v)=>v%10===0,"金額必須係$10倍數"),
      nominatedNumber: z.number().int().min(1).max(49).nullable(),
    }))
    .mutation(({ input }) => wrap(() => addManualEntry(input))),
  updateEntryAmount: operatorProcedure
    .input(z.object({ entryId: z.number().int().positive(), amount: z.number().int().min(10).refine((v)=>v%10===0,"金額必須係$10倍數"), nominatedNumber: z.number().int().min(1).max(49).nullable().optional(), confirmDecrease: z.boolean().optional() }))
    .mutation(({ input }) => wrap(() => updateEntryAmount(input.entryId, input.amount, input.nominatedNumber, input.confirmDecrease))),
  deleteEntry: operatorProcedure
    .input(z.object({ entryId: z.number().int().positive() }))
    .mutation(({ input }) => wrap(() => deleteEntry(input.entryId))),
  deleteRound: operatorProcedure
    .input(z.object({ roundId: z.number().int().positive() }))
    .mutation(({ input }) => wrap(() => deleteRound(input.roundId))),
  addTicketImages: operatorProcedure
    .input(z.object({
      roundId: z.number().int().positive(),
      images: z.array(z.string().max(3_000_000)).min(1).max(10),
      kind: z.enum(["masked", "full"]).default("masked"),
    }))
    .mutation(({ input }) => wrap(() => addTicketImages(input.roundId, input.images, input.kind))),
  replaceTicketImages: operatorProcedure
    .input(z.object({
      roundId: z.number().int().positive(),
      images: z.array(z.string().max(3_000_000)).min(1).max(10),
      kind: z.enum(["masked", "full"]),
    }))
    .mutation(({ input }) => wrap(() => addTicketImages(input.roundId, input.images, input.kind, true))),
  removeTicketImage: operatorProcedure
    .input(z.object({
      roundId: z.number().int().positive(),
      kind: z.enum(["masked", "full"]),
      index: z.number().int().min(0).max(9),
    }))
    .mutation(({ input }) => wrap(() => removeTicketImage(input.roundId, input.kind, input.index))),
  clearTicketImages: operatorProcedure
    .input(z.object({
      roundId: z.number().int().positive(),
      kind: z.enum(["masked", "full"]),
    }))
    .mutation(({ input }) => wrap(() => clearTicketImages(input.roundId, input.kind))),
  fetchOfficialResult: operatorProcedure
    .input(z.object({ roundId: z.number().int().positive() }))
    .mutation(({ input }) => wrap(() => fetchOfficialResult(input.roundId))),
  setResult: operatorProcedure
    .input(z.object({
      roundId: z.number().int().positive(),
      drawnNumbers: z.string(),
      extraNumber: z.number().int().min(1).max(49).nullable(),
      totalPrize: z.number().min(0),
      dividends: z.object({
        source: z.string().max(100), sourceUrl: z.string().max(500),
        drawId: z.string().max(32).nullable(), drawNo: z.string().max(16).nullable(),
        drawDate: z.string(), fetchedAt: z.string().max(32),
        poolStatus: z.string().max(32).nullable(),
        totalInvestment: z.number().nullable(), jackpot: z.number().nullable(),
        unitBet: z.number().positive(),
        prizes: z.array(z.object({
          type: z.number().int().min(1).max(7), label: z.string().max(16),
          dividend: z.number().min(0), winningUnits: z.number().min(0),
        })).max(7),
      }).nullish(),
    }))
    .mutation(({ input }) => wrap(() => setResult(input.roundId, input.drawnNumbers, input.extraNumber, input.totalPrize, input.dividends))),
  generateFillNumbers: operatorProcedure
    .input(z.object({ roundId: z.number().int().positive() }))
    .mutation(({ input }) => wrap(() => generateFillNumbers(input.roundId))),
  completeRound: operatorProcedure
    .input(z.object({ roundId: z.number().int().positive() }))
    .mutation(({ input }) => wrap(() => completeRound(input.roundId))),
  setPayoutDone: operatorProcedure
    .input(z.object({ entryId: z.number().int().positive(), done: z.boolean() }))
    .mutation(({ input }) => wrap(() => setPayoutDone(input.entryId, input.done))),
});
