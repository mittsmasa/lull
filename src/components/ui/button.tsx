import type * as React from "react";
import { Slot } from "@/components/ui/slot";
import type { Unstyled } from "@/components/ui/types";
import { cva } from "@/styled-system/css";
import type { RecipeVariantProps } from "@/styled-system/types";

const buttonVariants = cva({
  base: {
    display: "inline-flex",
    flexShrink: "0",
    alignItems: "center",
    justifyContent: "center",
    gap: "1.5",
    whiteSpace: "nowrap",
    borderRadius: "md",
    fontWeight: "bold",
    fontSize: "sm",
    transition: "colors",
    outline: "none",
    _focusVisible: { ring: "gap" },
    _disabled: { pointerEvents: "none", opacity: "0.5" },
    "& svg": { pointerEvents: "none", flexShrink: "0" },
    "& svg:not([class*='size_'])": { size: "4" },
  },
  variants: {
    variant: {
      /** 主ボタン（.la-btn） */
      default: { bg: "wine", color: "ticket", _hover: { bg: "wine/90" } },
      /** 戻せない操作。色はワインの線、区別は文言と確認で行う（.la-btn.is-danger） */
      destructive: {
        bg: "transparent",
        color: "wine",
        shadow: "inset 0 0 0 1.5px var(--l-wine)",
        _hover: { bg: "wineTint" },
      },
      /** 副ボタン（.la-btn.is-sec） */
      outline: {
        bg: "transparent",
        color: "ink",
        shadow: "inset 0 0 0 1.5px var(--l-ink)",
        _hover: { bg: "ink/5" },
      },
      /** 控えめなボタン（.la-btn.is-ghost） */
      quiet: {
        bg: "transparent",
        fontWeight: "medium",
        color: "ink2",
        shadow: "inset 0 0 0 1px var(--l-line)",
        _hover: { color: "ink" },
      },
      /** 枠のないアイコンボタン・メニュー項目 */
      ghost: {
        fontWeight: "medium",
        color: "ink2",
        _hover: { bg: "ink/5", color: "ink" },
      },
      /** 文中のリンク（.la-link）。高さと余白は compoundVariants で size より後ろに出す */
      link: {
        fontWeight: "medium",
        color: "ink",
        textDecorationLine: "underline",
        textUnderlineOffset: "3px",
      },
      /** 補足の行に置く、小さめのリンク */
      quietLink: {
        fontWeight: "medium",
        color: "ink2",
        textDecorationLine: "underline",
        textUnderlineOffset: "3px",
      },
    },
    size: {
      default: { h: "11", px: "18px" },
      xs: {
        h: "7",
        gap: "1",
        px: "2",
        fontSize: "xs",
        "& svg:not([class*='size_'])": { size: "3" },
      },
      sm: { h: "9", px: "3", fontSize: "13px" },
      lg: { h: "14", px: "6", fontSize: "base" },
      /** 高さ 46px・文字 15px。default（44px）より一段大きい（.lv-btn）。ゲスト向け画面の主操作で使う */
      tall: { h: "46px", px: "5", fontSize: "15px" },
      /** 文字は sm、押せる高さは 44px */
      touch: { h: "11", px: "3", fontSize: "13px" },
      /** 画面の見出しの横に置く操作。スマホは sm、md 以上は default */
      pageAction: {
        h: { base: "9", md: "11" },
        px: { base: "3", md: "18px" },
        fontSize: { base: "13px", md: "sm" },
      },
      /** フォームの送信。スマホは lg、md 以上は高さ 44px */
      formSubmit: {
        h: { base: "14", md: "11" },
        px: "6",
        fontSize: { base: "base", md: "sm" },
      },
      icon: { size: "11" },
      "icon-xs": { size: "7", "& svg:not([class*='size_'])": { size: "3" } },
      "icon-sm": { size: "9" },
      "icon-lg": { size: "14" },
    },
    width: {
      auto: {},
      full: { w: "full" },
      /** スマホだけ幅いっぱい */
      fullOnMobile: { w: { base: "full", md: "auto" } },
    },
  },
  compoundVariants: [
    // size は variant より後ろに重なるため、link の高さと余白はここで上書きする
    { variant: "link", css: { h: "auto", px: "0" } },
    { variant: "quietLink", css: { h: "auto", px: "0", fontSize: "13px" } },
  ],
  defaultVariants: {
    variant: "default",
    size: "default",
    width: "auto",
  },
});

function Button({
  variant = "default",
  size = "default",
  width = "auto",
  asChild = false,
  ...props
}: Unstyled<React.ComponentProps<"button">> &
  RecipeVariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot : "button";

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={buttonVariants({ variant, size, width })}
      {...props}
    />
  );
}

export { Button };
