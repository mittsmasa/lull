"use client";

import type * as React from "react";
import { Button } from "@/components/ui/button";
import {
  initialFocusProps,
  ModalContent,
  type ModalContentProps,
  ModalDescription,
  ModalRoot,
  type ModalTextProps,
  ModalTitle,
  useModalCloseClick,
} from "@/components/ui/modal";
import type { Unstyled } from "@/components/ui/types";
import { css } from "@/styled-system/css";

const AlertDialog = ModalRoot;

/** 確認。外側を押しても閉じず、最初のフォーカスはキャンセルに置く */
function AlertDialogContent(props: ModalContentProps) {
  return (
    <ModalContent
      slot="alert-dialog"
      role="alertdialog"
      dismissible={false}
      css={css.raw({
        top: "50%",
        left: "50%",
        display: "grid",
        w: "full",
        maxW: { base: "calc(100% - 2rem)", sm: "32rem" },
        gap: "4",
        borderRadius: "xl",
        bg: "ticket",
        p: "6",
        shadow: "0 12px 32px rgba(43,34,32,0.18)",
        _closed: { animation: "popOut 200ms ease forwards" },
        _open: { animation: "popIn 200ms ease" },
        translate: "-50% -50%",
      })}
      {...props}
    />
  );
}

function AlertDialogHeader(props: Unstyled<React.ComponentProps<"div">>) {
  return (
    <div
      data-slot="alert-dialog-header"
      className={css({
        display: "grid",
        gridTemplateRows: "auto 1fr",
        placeItems: { base: "center", sm: "start" },
        gap: "1.5",
        textAlign: { base: "center", sm: "left" },
      })}
      {...props}
    />
  );
}

function AlertDialogFooter(props: Unstyled<React.ComponentProps<"div">>) {
  return (
    <div
      data-slot="alert-dialog-footer"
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

function AlertDialogTitle(props: ModalTextProps) {
  return (
    <ModalTitle
      data-slot="alert-dialog-title"
      css={css.raw({ fontSize: "base", fontWeight: "bold" })}
      {...props}
    />
  );
}

function AlertDialogDescription(props: ModalTextProps) {
  return (
    <ModalDescription
      data-slot="alert-dialog-description"
      css={css.raw({ fontSize: "13px", color: "ink2" })}
      {...props}
    />
  );
}

type AlertDialogButtonProps = Omit<
  React.ComponentProps<typeof Button>,
  "asChild"
>;

function AlertDialogAction({ onClick, ...props }: AlertDialogButtonProps) {
  return (
    <Button
      type="button"
      data-slot="alert-dialog-action"
      {...props}
      onClick={useModalCloseClick(onClick)}
    />
  );
}

function AlertDialogCancel({
  onClick,
  variant = "outline",
  ...props
}: AlertDialogButtonProps) {
  return (
    <Button
      type="button"
      data-slot="alert-dialog-cancel"
      variant={variant}
      {...initialFocusProps}
      {...props}
      onClick={useModalCloseClick(onClick)}
    />
  );
}

export {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
};
