"use client";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";

/**
 * 一覧の上に開くパネル（M6-edit・M8）。モバイルは全画面、PC は右に 480px。
 * 上端に固定の見出し行（閉じる・題・headerEnd）を置き、中身は children。
 * Esc・外側の押下も onClose に渡す（閉じてよいかは呼び出し側が決める）
 */
export function SidePanel({
  title,
  description,
  onClose,
  closeLabel = "閉じる",
  headerEnd,
  children,
}: {
  /** パネルの題。ダイアログの名前にもなる */
  title: React.ReactNode;
  /** 読み上げ用の説明 */
  description: string;
  onClose: () => void;
  /** 閉じるボタンの文字 */
  closeLabel?: React.ReactNode;
  /** 見出し行の右側（モバイルは右端、PC は題の右） */
  headerEnd?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent variant="panel">
        <div className="sticky top-0 z-[1] grid min-h-14 grid-cols-[72px_1fr_72px] items-center gap-2.5 bg-ticket px-[18px] py-2.5 md:flex">
          <button
            type="button"
            onClick={onClose}
            className="w-fit text-[13px] text-ink underline underline-offset-[3px] md:order-3 md:ml-auto"
          >
            {closeLabel}
          </button>
          <SheetTitle asChild>
            <h2 className="text-center font-bold text-[15px] text-ink md:order-1 md:text-left [overflow-wrap:anywhere]">
              {title}
            </h2>
          </SheetTitle>
          {headerEnd && (
            <div className="flex justify-end md:order-2">{headerEnd}</div>
          )}
        </div>
        <SheetDescription asChild>
          <p className="sr-only">{description}</p>
        </SheetDescription>
        {children}
      </SheetContent>
    </Sheet>
  );
}
