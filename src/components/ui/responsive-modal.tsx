"use client";

import type * as React from "react";
import { createContext, useContext } from "react";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { useMediaQuery } from "@/hooks/use-media-query";

type ResponsiveModalSize = "sm" | "md";

type ResponsiveModalContextValue = {
  isDesktop: boolean;
  size: ResponsiveModalSize;
};

const ResponsiveModalContext =
  createContext<ResponsiveModalContextValue | null>(null);

function useResponsiveModalContext() {
  const ctx = useContext(ResponsiveModalContext);
  if (!ctx) {
    throw new Error(
      "ResponsiveModal subcomponents must be used within <ResponsiveModal>",
    );
  }
  return ctx;
}

function ResponsiveModal({
  size = "md",
  children,
  ...props
}: React.ComponentProps<typeof Dialog> & {
  size?: ResponsiveModalSize;
}) {
  const isDesktop = useMediaQuery("(min-width: 768px)", true);
  const Root = isDesktop ? Dialog : Sheet;
  return (
    <ResponsiveModalContext.Provider value={{ isDesktop, size }}>
      <Root {...props}>{children}</Root>
    </ResponsiveModalContext.Provider>
  );
}

function ResponsiveModalTrigger(
  props: React.ComponentProps<typeof DialogTrigger>,
) {
  const { isDesktop } = useResponsiveModalContext();
  const Trigger = isDesktop ? DialogTrigger : SheetTrigger;
  return <Trigger {...props} />;
}

function ResponsiveModalClose(props: React.ComponentProps<typeof DialogClose>) {
  const { isDesktop } = useResponsiveModalContext();
  const Close = isDesktop ? DialogClose : SheetClose;
  return <Close {...props} />;
}

/** 入力欄に飛ばず、題名から読み上げるよう、最初のフォーカスはダイアログ自身に置く */
function ResponsiveModalContent(
  props: Omit<
    React.ComponentProps<typeof DialogContent>,
    "initialFocus" | "size"
  >,
) {
  const { isDesktop, size } = useResponsiveModalContext();
  return isDesktop ? (
    <DialogContent initialFocus="self" size={size} {...props} />
  ) : (
    <SheetContent initialFocus="self" variant="bottom" {...props} />
  );
}

function ResponsiveModalTitle(props: React.ComponentProps<typeof DialogTitle>) {
  const { isDesktop } = useResponsiveModalContext();
  const Title = isDesktop ? DialogTitle : SheetTitle;
  return <Title {...props} />;
}

function ResponsiveModalDescription(
  props: React.ComponentProps<typeof DialogDescription>,
) {
  const { isDesktop } = useResponsiveModalContext();
  const Description = isDesktop ? DialogDescription : SheetDescription;
  return <Description {...props} />;
}

export {
  ResponsiveModal,
  ResponsiveModalClose,
  ResponsiveModalContent,
  ResponsiveModalDescription,
  ResponsiveModalTitle,
  ResponsiveModalTrigger,
};
