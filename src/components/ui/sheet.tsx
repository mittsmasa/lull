"use client";

import { X } from "@phosphor-icons/react";
import {
  ModalClose,
  ModalContent,
  type ModalContentProps,
  ModalDescription,
  ModalRoot,
  type ModalTextProps,
  ModalTitle,
  ModalTrigger,
} from "@/components/ui/modal";
import { css, cva } from "@/styled-system/css";

const Sheet = ModalRoot;
const SheetTrigger = ModalTrigger;
const SheetClose = ModalClose;

const fromRight = css.raw({
  insetY: "0",
  right: "0",
  h: "full",
  w: "full",
  overflowY: "auto",
  shadow: "-1px 0 0 var(--l-rule)",
  _closed: {
    animation: "slideOutRight 300ms cubic-bezier(0.4, 0, 0.2, 1) forwards",
  },
  _open: { animation: "slideInRight 500ms cubic-bezier(0.4, 0, 0.2, 1)" },
});
const fromBottom = css.raw({
  insetX: "0",
  bottom: "0",
  h: "auto",
  shadow: "0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)",
  _closed: {
    animation: "slideOutBottom 300ms cubic-bezier(0.4, 0, 0.2, 1) forwards",
  },
  _open: { animation: "slideInBottom 500ms cubic-bezier(0.4, 0, 0.2, 1)" },
});

const sheetVariants = cva({
  base: { display: "flex", flexDirection: "column" },
  variants: {
    variant: {
      /** 管理画面の右のパネル。スマホは全画面 */
      panel: { ...fromRight, bg: "ticket", maxW: { sm: "480px" } },
      /** ゲスト向け画面の右のパネル。スマホは全画面 */
      guestPanel: { ...fromRight, bg: "paper", maxW: { sm: "470px" } },
      /** 管理画面の下から出るシート。閉じるボタンが付く */
      bottom: {
        ...fromBottom,
        maxH: "85dvh",
        gap: "4",
        overflowY: "auto",
        borderTopRadius: "lg",
        bg: "ticket",
        p: "6",
      },
      /** ゲスト向け画面の下から出るシート */
      guestBottom: {
        ...fromBottom,
        gap: "3",
        borderTopRadius: "18px",
        bg: "paper",
        px: "22px",
        pt: "22px",
        pb: "max(22px, env(safe-area-inset-bottom))",
      },
    },
  },
});

type SheetVariant = "panel" | "guestPanel" | "bottom" | "guestBottom";

function SheetContent({
  children,
  variant,
  ...props
}: ModalContentProps & {
  variant: SheetVariant;
  initialFocus?: "first" | "self";
}) {
  return (
    <ModalContent slot="sheet" css={sheetVariants.raw({ variant })} {...props}>
      {children}
      {variant === "bottom" && (
        <ModalClose asChild>
          <button
            type="button"
            className={css({
              position: "absolute",
              top: "4",
              right: "4",
              borderRadius: "xs",
              opacity: "0.7",
              transition: "opacity",
              _hover: { opacity: "1" },
              _focus: { outline: "none", ring: "gapWhite" },
            })}
          >
            <X weight="light" className={css({ size: "4" })} />
            <span className={css({ srOnly: true })}>Close</span>
          </button>
        </ModalClose>
      )}
    </ModalContent>
  );
}

function SheetTitle(props: ModalTextProps) {
  return (
    <ModalTitle
      data-slot="sheet-title"
      css={css.raw({ fontWeight: "bold", color: "ink" })}
      {...props}
    />
  );
}

function SheetDescription(props: ModalTextProps) {
  return (
    <ModalDescription
      data-slot="sheet-description"
      css={css.raw({ fontSize: "13px", color: "ink2" })}
      {...props}
    />
  );
}

export {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
};
