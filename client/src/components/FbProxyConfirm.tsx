import { useEffect, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/**
 * 代理出價確認彈窗（取消綁定／同意登記共用）。
 *
 * 唔可以用自己 portal 去 document.body 嘅 div：代理 popup 本身係 Radix
 * Dialog（modal），開住嗰陣 Radix 會將 body 設 pointer-events:none，
 * portal 出去嘅 div 繼承咗就撳唔到任何掣，手指觸摸仲會穿過去捲背後畫面。
 * 用嵌套 AlertDialog：Radix 自己處理 pointer-events、捲動鎖同
 * dismissable layer 層級，撳確認掣唔會誤關外層 popup。
 */
export function FbProxyConfirm({
  title,
  description,
  onClose,
  children,
}: {
  title: string;
  description: string;
  onClose: () => void;
  children: ReactNode;
}) {
  // 鎖住背景捲動，關閉後還原（Radix modal 本身亦會鎖，呢度雙重保險，
  // 喺獨立 /auctions/:id/proxy 頁開彈窗都一樣鎖得住）
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <AlertDialogContent
        overlayClassName="touch-none"
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain"
      >
        <AlertDialogTitle className="text-base font-bold">{title}</AlertDialogTitle>
        <AlertDialogDescription className="text-sm leading-relaxed text-foreground">
          {description}
        </AlertDialogDescription>
        <div className="space-y-2">{children}</div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
