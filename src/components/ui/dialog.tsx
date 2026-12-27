"use client";

import { X } from "@phosphor-icons/react";
import type * as React from "react";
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
import type { Unstyled } from "@/components/ui/types";
import { css } from "@/styled-system/css";

const Dialog = ModalRoot;
const DialogTrigger = ModalTrigger;
const DialogClose = ModalClose;

function DialogContent({
  size = "md",
  children,
  ...props
}: ModalContentProps & {
  size?: "sm" | "md";
  initialFocus?: "first" | "self";
}) {
  return (
    <ModalContent
      slot="dialog"
      css={css.raw(
        {
          top: "50%",
          left: "50%",
          display: "grid",
          w: "full",
          maxH: "85dvh",
          maxW: { base: "calc(100% - 2rem)" },
          overflowY: "auto",
          gap: "4",
          borderRadius: "xl",
          bg: "ticket",
          p: "22px",
          shadow: "0 12px 32px rgba(43,34,32,0.18)",
          _closed: { animation: "popOut 200ms ease forwards" },
          _open: { animation: "popIn 200ms ease" },
          translate: "-50% -50%",
        },
        size === "sm" ? { maxW: { sm: "28rem" } } : { maxW: { sm: "32rem" } },
      )}
      {...props}
    >
      {children}
      <ModalClose asChild>
        <button
          type="button"
          data-slot="dialog-close"
          className={css({
            position: "absolute",
            top: "4",
            right: "4",
            borderRadius: "xs",
            opacity: "0.7",
            transition: "opacity",
            _hover: { opacity: "1" },
            _focus: { outline: "none", ring: "gapWhite" },
            "& svg": { pointerEvents: "none", size: "4", flexShrink: "0" },
          })}
        >
          <X />
          <span className={css({ srOnly: true })}>Close</span>
        </button>
      </ModalClose>
    </ModalContent>
  );
}

function DialogHeader(props: Unstyled<React.ComponentProps<"div">>) {
  return (
    <div
      data-slot="dialog-header"
      className={css({
        display: "flex",
        flexDirection: "column",
        gap: "2",
        textAlign: { base: "center", sm: "left" },
      })}
      {...props}
    />
  );
}

function DialogFooter(props: Unstyled<React.ComponentProps<"div">>) {
  return (
    <div
      data-slot="dialog-footer"
      className={css({
        display: "flex",
        flexDirection: { base: "column-reverse", sm: "row" },
        gap: "2",
        justifyContent: { sm: "flex-end" },
      })}
      {...props}
    />
  );
}

function DialogTitle(props: ModalTextProps) {
  return (
    <ModalTitle
      data-slot="dialog-title"
      css={css.raw({
        fontSize: "base",
        lineHeight: "1.375",
        fontWeight: "bold",
      })}
      {...props}
    />
  );
}

function DialogDescription(props: ModalTextProps) {
  return (
    <ModalDescription
      data-slot="dialog-description"
      css={css.raw({ fontSize: "13px", color: "ink2" })}
      {...props}
    />
  );
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
};
