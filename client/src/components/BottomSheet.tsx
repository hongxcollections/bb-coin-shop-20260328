import React, { useEffect, useRef, useState } from "react";

// Ref-counted body scroll lock so nested BottomSheets never unlock prematurely
let bodyScrollLockCount = 0;
let savedBodyOverflow = "";
let savedHtmlOverflow = "";

export function useBottomSheetScrollLock(locked: boolean) {
  useEffect(() => {
    if (!locked) return;
    if (bodyScrollLockCount === 0) {
      savedBodyOverflow = document.body.style.overflow;
      savedHtmlOverflow = document.documentElement.style.overflow;
      document.body.style.overflow = "hidden";
      document.documentElement.style.overflow = "hidden";
    }
    bodyScrollLockCount += 1;
    return () => {
      bodyScrollLockCount = Math.max(0, bodyScrollLockCount - 1);
      if (bodyScrollLockCount === 0) {
        document.body.style.overflow = savedBodyOverflow;
        document.documentElement.style.overflow = savedHtmlOverflow;
      }
    };
  }, [locked]);
}

export function useBottomSheetPullDismiss(opts: {
  onClose: () => void;
  disabled?: boolean;
  thresholdPx?: number;
  scrollRef?: React.RefObject<HTMLElement | null>;
}) {
  const { onClose, disabled = false, thresholdPx = 80, scrollRef } = opts;
  const [dragY, setDragY] = useState(0);
  const startYRef = useRef<number | null>(null);
  const draggingRef = useRef(false);

  const onTouchStart = (e: React.TouchEvent) => {
    if (disabled) return;
    const scroller = scrollRef?.current;
    // Allow pull-down from handle (no scroller or target outside scroller) OR from content when scrollTop <= 0
    if (scroller && scroller.contains(e.target as Node) && scroller.scrollTop > 0) {
      startYRef.current = null;
      draggingRef.current = false;
      return;
    }
    startYRef.current = e.touches[0]?.clientY ?? null;
    draggingRef.current = false;
  };

  const onTouchMove = (e: React.TouchEvent) => {
    if (disabled || startYRef.current === null) return;
    const dy = (e.touches[0]?.clientY ?? 0) - startYRef.current;
    if (dy <= 0) {
      if (draggingRef.current) setDragY(0);
      return;
    }
    const scroller = scrollRef?.current;
    if (scroller && scroller.contains(e.target as Node) && scroller.scrollTop > 0) {
      startYRef.current = null;
      draggingRef.current = false;
      setDragY(0);
      return;
    }
    draggingRef.current = true;
    setDragY(Math.min(dy, 360));
  };

  const onTouchEnd = () => {
    if (startYRef.current === null) return;
    const finalY = dragY;
    startYRef.current = null;
    draggingRef.current = false;
    if (!disabled && finalY >= thresholdPx) {
      setDragY(0);
      onClose();
    } else {
      setDragY(0);
    }
  };

  return {
    dragY,
    isDragging: startYRef.current !== null && dragY > 0,
    sheetTouchProps: {
      onTouchStart,
      onTouchMove,
      onTouchEnd,
    },
    sheetTransformStyle: {
      transform: dragY > 0 ? `translateY(${dragY}px)` : undefined,
      transition: draggingRef.current ? "none" : "transform 0.2s ease-out",
    } as React.CSSProperties,
  };
}

export interface BottomSheetProps {
  onClose: () => void;
  disabled?: boolean;
  zIndexClass?: string;
  maxHeight?: string;
  hintText?: string;
  testId?: string;
  scrollRef?: React.RefObject<HTMLDivElement | null>;
  children: React.ReactNode;
}

/**
 * 統一全站 Bottom Sheet 容器（嚴格依循 bottom-sheet-modal-pattern.md）：
 * - absolute 背景遮罩 + relative z-10 內容層 + 底部 h-6 固定空位
 * - 支援拖動 handle 或內容區 scrollTop=0 向下拉關閉，未達門檻自動回彈
 * - ref-counted 背景捲動鎖定，關閉時還原
 * - 刻意不設右上角「關閉」文字或 X 按鈕
 */
export default function BottomSheet({
  onClose,
  disabled = false,
  zIndexClass = "z-[10000]",
  maxHeight = "88vh",
  hintText = "向下拉即可關閉",
  testId,
  scrollRef,
  children,
}: BottomSheetProps) {
  useBottomSheetScrollLock(true);
  const { sheetTouchProps, sheetTransformStyle } = useBottomSheetPullDismiss({
    onClose,
    disabled,
    scrollRef,
  });

  return (
    <div
      className={`fixed inset-0 ${zIndexClass} flex items-end overscroll-none`}
      onClick={() => {
        if (!disabled) onClose();
      }}
    >
      <div className="absolute inset-0 bg-black/60 touch-none" />
      <div
        data-testid={testId}
        data-bottom-sheet="unified"
        className="relative z-10 w-full bg-white rounded-t-2xl shadow-2xl flex flex-col overflow-hidden overscroll-contain"
        style={{ maxHeight, ...sheetTransformStyle }}
        onClick={(e) => e.stopPropagation()}
        {...sheetTouchProps}
      >
        <div className="flex flex-col items-center pt-2.5 pb-1.5 flex-shrink-0 cursor-grab touch-none">
          <div className="w-11 h-1.5 bg-gray-300 rounded-full" />
          {hintText && (
            <span className="text-[10px] text-gray-400 mt-1">{hintText}</span>
          )}
        </div>
        {children}
        <div className="h-6 flex-shrink-0" />
      </div>
    </div>
  );
}
