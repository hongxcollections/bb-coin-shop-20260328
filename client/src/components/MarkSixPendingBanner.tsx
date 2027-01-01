import { Link } from "wouter";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";

/**
 * 六合彩夾份團：操作員待核對付款全站頂部提示（Yee 2027-01-01）。
 * - 只限操作員（超級管理員／大BB錢幣店商戶）見到；未登入／非操作員完全唔顯示、唔報錯。
 * - operatorCheck 先行，確認係操作員先查 pendingCount，非操作員唔會觸發 FORBIDDEN。
 * - 登入狀態改變即重新查（enabled 跟 isAuthenticated），之後每60秒輪詢。
 */
export default function MarkSixPendingBanner() {
  const { isAuthenticated } = useAuth();
  const opQ = trpc.markSixPool.operatorCheck.useQuery(undefined, {
    enabled: isAuthenticated,
    retry: false,
    staleTime: 60_000,
  });
  const isOperator = isAuthenticated && opQ.data?.isOperator === true;
  const pendingQ = trpc.markSixPool.pendingCount.useQuery(undefined, {
    enabled: isOperator,
    retry: false,
    refetchInterval: 60_000,
    staleTime: 30_000,
  });

  const count = pendingQ.data?.count ?? 0;
  if (!isOperator || count <= 0) return null;

  return (
    <div
      role="alert"
      className="sticky top-0 z-[99990] bg-amber-400 text-amber-950 shadow-md"
      style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
    >
      <Link
        href="/mark-six-pool#operator"
        className="flex items-center justify-center gap-1 px-3 py-2 text-center text-sm font-black leading-snug"
      >
        <span>⚠️ 有 {count} 位用戶已登記上載付款，等你核對 👉 去管理</span>
      </Link>
    </div>
  );
}
