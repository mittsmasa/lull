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
import { cn } from "@/lib/utils";

type ResponsiveModalSize = "sm" | "md";

const desktopSizeClass: Record<ResponsiveModalSize, string> = {
  sm: "sm:max-w-md",
  md: "",
};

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

type WithoutClassName<T> = Omit<T, "className">;

function ResponsiveModalTrigger(
  props: WithoutClassName<React.ComponentProps<typeof DialogTrigger>>,
) {
  const { isDesktop } = useResponsiveModalContext();
  const Trigger = isDesktop ? DialogTrigger : SheetTrigger;
  return <Trigger {...props} />;
}

function ResponsiveModalClose(
  props: WithoutClassName<React.ComponentProps<typeof DialogClose>>,
) {
  const { isDesktop } = useResponsiveModalContext();
  const Close = isDesktop ? DialogClose : SheetClose;
  return <Close {...props} />;
}

/** 入力欄に飛ばず、題名から読み上げるよう、最初のフォーカスはダイアログ自身に置く */
function ResponsiveModalContent(
  props: WithoutClassName<
    Omit<React.ComponentProps<typeof DialogContent>, "initialFocus">
  >,
) {
  const { isDesktop, size } = useResponsiveModalContext();
  if (isDesktop) {
    return (
      <DialogContent
        initialFocus="self"
        className={cn("max-h-[85dvh] overflow-y-auto", desktopSizeClass[size])}
        {...props}
      />
    );
  }
  return (
    <SheetContent
      initialFocus="self"
      side="bottom"
      className="max-h-[85dvh] overflow-y-auto rounded-t-lg p-6"
      {...props}
    />
  );
}

function ResponsiveModalTitle(
  props: WithoutClassName<React.ComponentProps<typeof DialogTitle>>,
) {
  const { isDesktop } = useResponsiveModalContext();
  const Title = isDesktop ? DialogTitle : SheetTitle;
  return <Title {...props} />;
}

function ResponsiveModalDescription(
  props: WithoutClassName<React.ComponentProps<typeof DialogDescription>>,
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
