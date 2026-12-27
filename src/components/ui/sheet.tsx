"use client";

import { X } from "@phosphor-icons/react";
import { cva } from "class-variance-authority";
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

const Sheet = ModalRoot;
const SheetTrigger = ModalTrigger;
const SheetClose = ModalClose;

const fromRight =
  "inset-y-0 right-0 h-full w-full overflow-y-auto shadow-[-1px_0_0_var(--l-rule)] data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right";
const fromBottom =
  "inset-x-0 bottom-0 h-auto shadow-lg data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom";

const sheetVariants = cva(
  "flex flex-col transition ease-in-out data-[state=closed]:animate-out data-[state=closed]:duration-300 data-[state=open]:animate-in data-[state=open]:duration-500",
  {
    variants: {
      variant: {
        /** 管理画面の右のパネル。スマホは全画面 */
        panel: `${fromRight} bg-ticket sm:max-w-[480px]`,
        /** ゲスト向け画面の右のパネル。スマホは全画面 */
        guestPanel: `${fromRight} bg-paper sm:max-w-[470px]`,
        /** 管理画面の下から出るシート。閉じるボタンが付く */
        bottom: `${fromBottom} max-h-[85dvh] gap-4 overflow-y-auto rounded-t-lg bg-ticket p-6`,
        /** ゲスト向け画面の下から出るシート */
        guestBottom: `${fromBottom} gap-3 rounded-t-[18px] bg-paper px-[22px] pt-[22px] pb-[max(22px,env(safe-area-inset-bottom))]`,
      },
    },
  },
);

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
    <ModalContent
      slot="sheet"
      className={sheetVariants({ variant })}
      {...props}
    >
      {children}
      {variant === "bottom" && (
        <ModalClose className="absolute top-4 right-4 rounded-xs opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:outline-hidden">
          <X weight="light" className="size-4" />
          <span className="sr-only">Close</span>
        </ModalClose>
      )}
    </ModalContent>
  );
}

function SheetTitle(props: ModalTextProps) {
  return (
    <ModalTitle
      data-slot="sheet-title"
      className="font-bold text-foreground"
      {...props}
    />
  );
}

function SheetDescription(props: ModalTextProps) {
  return (
    <ModalDescription
      data-slot="sheet-description"
      className="text-[13px] text-ink2"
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
