import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type * as React from "react";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-bold text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        /** 主ボタン（.la-btn） */
        default: "bg-wine text-ticket hover:bg-wine/90",
        /** 戻せない操作。色はワインの線、区別は文言と確認で行う（.la-btn.is-danger） */
        destructive:
          "bg-transparent text-wine shadow-[inset_0_0_0_1.5px_var(--l-wine)] hover:bg-wine-tint",
        /** 副ボタン（.la-btn.is-sec） */
        outline:
          "bg-transparent text-ink shadow-[inset_0_0_0_1.5px_var(--l-ink)] hover:bg-ink/5",
        /** 控えめなボタン（.la-btn.is-ghost） */
        quiet:
          "bg-transparent font-medium text-ink2 shadow-[inset_0_0_0_1px_var(--l-line)] hover:text-ink",
        /** 枠のないアイコンボタン・メニュー項目 */
        ghost: "font-medium text-ink2 hover:bg-ink/5 hover:text-ink",
        /** 文中のリンク（.la-link）。高さと余白は compoundVariants で size より後ろに出す */
        link: "font-medium text-ink underline underline-offset-[3px]",
      },
      size: {
        default: "h-11 px-[18px]",
        xs: "h-7 gap-1 px-2 text-xs [&_svg:not([class*='size-'])]:size-3",
        sm: "h-9 px-3 text-[13px]",
        lg: "h-14 px-6 text-base",
        /** 高さ 46px・文字 15px。default（44px）より一段大きい（.lv-btn）。ゲスト向け画面の主操作で使う */
        tall: "h-[46px] px-5 text-[15px]",
        icon: "size-11",
        "icon-xs": "size-7 [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-9",
        "icon-lg": "size-14",
      },
    },
    compoundVariants: [
      // size のクラスは variant より後ろに並び twMerge で勝つため、link の高さと余白はここで上書きする
      { variant: "link", class: "h-auto px-0" },
    ],
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot.Root : "button";

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
