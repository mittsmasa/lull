import type * as React from "react";
import type { Unstyled } from "@/components/ui/types";
import { cva } from "@/styled-system/css";
import type { RecipeVariantProps } from "@/styled-system/types";

/**
 * 状態ラベル（.la-status）。色だけで区別しないよう、塗り・線・打ち消し線・「!」を使い分ける
 */
const badgeVariants = cva({
  base: {
    display: "inline-flex",
    h: "22px",
    w: "fit-content",
    flexShrink: "0",
    alignItems: "center",
    justifyContent: "center",
    gap: "1",
    overflow: "hidden",
    whiteSpace: "nowrap",
    borderRadius: "full",
    px: "9px",
    fontWeight: "bold",
    fontSize: "xs",
    "& > svg": { pointerEvents: "none", size: "3" },
  },
  variants: {
    variant: {
      /** 確定・前向き（出席、受領済み、いま） */
      yes: { bg: "wine", color: "ticket" },
      /** 待ち（回答待ち、未払い） */
      wait: { color: "wine", shadow: "inset 0 0 0 1.5px var(--l-wine)" },
      /** 否定・対象外（欠席） */
      no: {
        fontWeight: "medium",
        color: "ink2",
        shadow: "inset 0 0 0 1px var(--l-line)",
      },
      /** 注意（返金待ち、満席） */
      alert: {
        bg: "wineTint",
        color: "wine",
        _before: { fontWeight: "extrabold", content: '"!"' },
      },
      /** 無効になったもの */
      off: {
        fontWeight: "medium",
        color: "ink2",
        textDecorationLine: "line-through",
      },
      /** 線も塗りもない注記（状態ではなく補足。管理画面のタブ横の「開催前」など） */
      ghost: { fontWeight: "medium", color: "ink2" },
    },
  },
  defaultVariants: {
    variant: "yes",
  },
});

function Badge({
  variant = "yes",
  ...props
}: Unstyled<React.ComponentProps<"span">> &
  RecipeVariantProps<typeof badgeVariants>) {
  return (
    <span
      data-slot="badge"
      data-variant={variant}
      className={badgeVariants({ variant })}
      {...props}
    />
  );
}

export { Badge };
