"use client";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { css } from "@/styled-system/css";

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
        <div
          className={css({
            position: "sticky",
            top: "0",
            zIndex: "1",
            display: { base: "grid", md: "flex" },
            minH: "14",
            gridTemplateColumns: "72px 1fr 72px",
            alignItems: "center",
            gap: "2.5",
            bg: "ticket",
            px: "18px",
            py: "2.5",
          })}
        >
          <button
            type="button"
            onClick={onClose}
            className={css({
              w: "fit-content",
              fontSize: "13px",
              color: "ink",
              textDecorationLine: "underline",
              textUnderlineOffset: "3px",
              order: { md: "3" },
              ml: { md: "auto" },
            })}
          >
            {closeLabel}
          </button>
          <SheetTitle asChild>
            <h2
              className={css({
                textAlign: { base: "center", md: "left" },
                fontWeight: "bold",
                fontSize: "15px",
                color: "ink",
                order: { md: "1" },
                overflowWrap: "anywhere",
              })}
            >
              {title}
            </h2>
          </SheetTitle>
          {headerEnd && (
            <div
              className={css({
                display: "flex",
                justifyContent: "flex-end",
                order: { md: "2" },
              })}
            >
              {headerEnd}
            </div>
          )}
        </div>
        <SheetDescription asChild>
          <p className={css({ srOnly: true })}>{description}</p>
        </SheetDescription>
        {children}
      </SheetContent>
    </Sheet>
  );
}
