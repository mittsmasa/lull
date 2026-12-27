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

const AlertDialog = ModalRoot;

/** 確認。外側を押しても閉じず、最初のフォーカスはキャンセルに置く */
function AlertDialogContent(props: ModalContentProps) {
  return (
    <ModalContent
      slot="alert-dialog"
      role="alertdialog"
      dismissible={false}
      className="top-[50%] left-[50%] grid w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 rounded-xl bg-ticket p-6 shadow-[0_12px_32px_rgba(43,34,32,0.18)] duration-200 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 sm:max-w-lg"
      {...props}
    />
  );
}

function AlertDialogHeader(props: Unstyled<React.ComponentProps<"div">>) {
  return (
    <div
      data-slot="alert-dialog-header"
      className="grid grid-rows-[auto_1fr] place-items-center gap-1.5 text-center sm:place-items-start sm:text-left"
      {...props}
    />
  );
}

function AlertDialogFooter(props: Unstyled<React.ComponentProps<"div">>) {
  return (
    <div
      data-slot="alert-dialog-footer"
      className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"
      {...props}
    />
  );
}

function AlertDialogTitle(props: ModalTextProps) {
  return (
    <ModalTitle
      data-slot="alert-dialog-title"
      className="text-base font-bold"
      {...props}
    />
  );
}

function AlertDialogDescription(props: ModalTextProps) {
  return (
    <ModalDescription
      data-slot="alert-dialog-description"
      className="text-[13px] text-ink2"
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
