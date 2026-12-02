import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type * as React from "react";

import { cn } from "@/lib/utils";

/**
 * 状態ラベル（.la-status）。色だけで区別しないよう、塗り・線・打ち消し線・「!」を使い分ける
 */
const badgeVariants = cva(
  "inline-flex h-[22px] w-fit shrink-0 items-center justify-center gap-1 overflow-hidden whitespace-nowrap rounded-full px-[9px] font-bold text-xs [&>svg]:pointer-events-none [&>svg]:size-3",
  {
    variants: {
      variant: {
        /** 確定・前向き（出席、受領済み、いま） */
        yes: "bg-wine text-ticket",
        /** 待ち（回答待ち、未払い） */
        wait: "text-wine shadow-[inset_0_0_0_1.5px_var(--l-wine)]",
        /** 否定・対象外（欠席） */
        no: "font-medium text-ink2 shadow-[inset_0_0_0_1px_var(--l-line)]",
        /** 注意（返金待ち、満席） */
        alert:
          "bg-wine-tint text-wine before:font-extrabold before:content-['!']",
        /** 無効になったもの */
        off: "font-medium text-ink2 line-through",
        ghost: "font-medium text-ink2",
        link: "text-wine underline underline-offset-[3px]",
      },
    },
    defaultVariants: {
      variant: "yes",
    },
  },
);

function Badge({
  className,
  variant = "yes",
  asChild = false,
  ...props
}: React.ComponentProps<"span"> &
  VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "span";

  return (
    <Comp
      data-slot="badge"
      data-variant={variant}
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  );
}

export { Badge, badgeVariants };
