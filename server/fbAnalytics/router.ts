import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { adminProcedure, router } from "../_core/trpc";
import { fbMonthlyStats, importFbAuctionPost } from "./service";

/** Facebook 拍賣數據後台：只限管理員（店主／超級管理員），唔公開。 */
export const fbAnalyticsRouter = router({
  monthlyStats: adminProcedure
    .input(z.object({ month: z.string().regex(/^\d{4}-\d{2}$/) }))
    .query(async ({ input }) => {
      try {
        return await fbMonthlyStats(input.month);
      } catch (e: any) {
        throw new TRPCError({ code: "BAD_REQUEST", message: e?.message ?? "統計失敗" });
      }
    }),
  importPost: adminProcedure
    .input(z.object({ payload: z.any() }))
    .mutation(async ({ input }) => {
      try {
        return await importFbAuctionPost(input.payload);
      } catch (e: any) {
        throw new TRPCError({ code: "BAD_REQUEST", message: e?.message ?? "匯入失敗" });
      }
    }),
});
