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
import { cn } from "@/lib/utils";

const Sheet = ModalRoot;
const SheetTrigger = ModalTrigger;
const SheetClose = ModalClose;

function SheetContent({
  className,
  children,
  side = "right",
  showCloseButton = true,
  ...props
}: ModalContentProps & {
  side?: "right" | "bottom";
  showCloseButton?: boolean;
  initialFocus?: "first" | "self";
}) {
  return (
    <ModalContent
      slot="sheet"
      className={cn(
        "flex flex-col gap-4 bg-ticket shadow-lg transition ease-in-out data-[state=closed]:animate-out data-[state=closed]:duration-300 data-[state=open]:animate-in data-[state=open]:duration-500",
        side === "right" &&
          "inset-y-0 right-0 h-full w-3/4 border-l data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right sm:max-w-sm",
        side === "bottom" &&
          "inset-x-0 bottom-0 h-auto rounded-t-[18px] data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom",
        className,
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <ModalClose className="absolute top-4 right-4 rounded-xs opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:outline-hidden">
          <X weight="light" className="size-4" />
          <span className="sr-only">Close</span>
        </ModalClose>
      )}
    </ModalContent>
  );
}

function SheetTitle({ className, ...props }: ModalTextProps) {
  return (
    <ModalTitle
      data-slot="sheet-title"
      className={cn("font-bold text-foreground", className)}
      {...props}
    />
  );
}

function SheetDescription({ className, ...props }: ModalTextProps) {
  return (
    <ModalDescription
      data-slot="sheet-description"
      className={cn("text-[13px] text-ink2", className)}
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
