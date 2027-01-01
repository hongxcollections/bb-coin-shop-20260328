import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { adminProcedure, publicProcedure, router } from "../_core/trpc";
import {
  addTicketImages, adminMarkSix, deleteEntry, publicMarkSix, registerEntry,
  saveRound, setEntryStatus, setPayoutDone, setResult,
} from "./service";

const wrap = async <T>(fn: () => Promise<T>): Promise<T> => {
  try { return await fn(); }
  catch (e: any) { throw new TRPCError({ code: "BAD_REQUEST", message: e?.message ?? "操作失敗" }); }
};

/**
 * 六合彩夾份團：公開登記／名單（無單據、無電話）＋管理員後台（連單據）。
 */
export const markSixPoolRouter = router({
  public: publicProcedure.query(() => wrap(() => publicMarkSix())),
  register: publicProcedure
    .input(z.object({
      roundId: z.number().int().positive(),
      fbName: z.string().min(1).max(255),
      phoneLast4: z.string().regex(/^\d{4}$/),
      shares: z.number().int().min(1).max(100),
      nominatedNumber: z.number().int().min(1).max(49),
      adultConfirmed: z.literal(true),
      receiptImage: z.string().max(3_000_000),
    }))
    .mutation(({ input }) => wrap(() => registerEntry(input))),

  adminList: adminProcedure.query(() => wrap(() => adminMarkSix())),
  saveRound: adminProcedure
    .input(z.object({
      id: z.number().int().positive().optional(),
      title: z.string().min(1).max(255),
      drawDate: z.string(),
      sharePrice: z.number().positive(),
      totalShares: z.number().int().min(1).max(10000),
      deadline: z.string(),
      ticketPlan: z.string().max(500).nullish(),
      fbPostUrl: z.string().max(500).nullish(),
      status: z.enum(["draft", "open", "closed", "cancelled", "drawn", "completed"]),
    }))
    .mutation(({ input }) => wrap(() => saveRound(input))),
  setEntryStatus: adminProcedure
    .input(z.object({
      entryId: z.number().int().positive(),
      status: z.enum(["pending", "confirmed", "rejected", "refunded"]),
    }))
    .mutation(({ input }) => wrap(() => setEntryStatus(input.entryId, input.status))),
  deleteEntry: adminProcedure
    .input(z.object({ entryId: z.number().int().positive() }))
    .mutation(({ input }) => wrap(() => deleteEntry(input.entryId))),
  addTicketImages: adminProcedure
    .input(z.object({
      roundId: z.number().int().positive(),
      images: z.array(z.string().max(3_000_000)).min(1).max(10),
    }))
    .mutation(({ input }) => wrap(() => addTicketImages(input.roundId, input.images))),
  setResult: adminProcedure
    .input(z.object({
      roundId: z.number().int().positive(),
      drawnNumbers: z.string(),
      extraNumber: z.number().int().min(1).max(49).nullable(),
      totalPrize: z.number().min(0),
    }))
    .mutation(({ input }) => wrap(() => setResult(input.roundId, input.drawnNumbers, input.extraNumber, input.totalPrize))),
  setPayoutDone: adminProcedure
    .input(z.object({ entryId: z.number().int().positive(), done: z.boolean() }))
    .mutation(({ input }) => wrap(() => setPayoutDone(input.entryId, input.done))),
});
