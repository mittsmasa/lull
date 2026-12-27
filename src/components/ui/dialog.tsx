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
import { cn } from "@/lib/utils";

const Dialog = ModalRoot;
const DialogTrigger = ModalTrigger;
const DialogClose = ModalClose;

function DialogContent({
  className,
  children,
  ...props
}: ModalContentProps & { initialFocus?: "first" | "self" }) {
  return (
    <ModalContent
      slot="dialog"
      className={cn(
        "top-[50%] left-[50%] grid w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 rounded-xl bg-ticket p-[22px] shadow-[0_12px_32px_rgba(43,34,32,0.18)] duration-200 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 sm:max-w-lg",
        className,
      )}
      {...props}
    >
      {children}
      <ModalClose
        data-slot="dialog-close"
        className="absolute top-4 right-4 rounded-xs opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:outline-hidden [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0"
      >
        <X />
        <span className="sr-only">Close</span>
      </ModalClose>
    </ModalContent>
  );
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-2 text-center sm:text-left", className)}
      {...props}
    />
  );
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        className,
      )}
      {...props}
    />
  );
}

function DialogTitle({ className, ...props }: ModalTextProps) {
  return (
    <ModalTitle
      data-slot="dialog-title"
      className={cn("text-base leading-snug font-bold", className)}
      {...props}
    />
  );
}

function DialogDescription({ className, ...props }: ModalTextProps) {
  return (
    <ModalDescription
      data-slot="dialog-description"
      className={cn("text-[13px] text-ink2", className)}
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
