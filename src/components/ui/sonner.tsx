"use client";

import {
  CheckCircle,
  Info,
  SpinnerGap,
  Warning,
  WarningOctagon,
} from "@phosphor-icons/react";
import { useLayoutEffect, useRef } from "react";
import { Toaster as Sonner, type ToasterProps } from "sonner";

/** いま描かれているトーストの置き場。popover に対応しない iOS 16 以前では空のまま */
const shown = new Set<HTMLElement>();

/** 後から開いた <dialog> より手前に出し直す */
export function raiseToaster() {
  for (const element of shown) {
    element.hidePopover();
    element.showPopover();
  }
}

const Toaster = ({ ...props }: ToasterProps) => {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || !("showPopover" in element)) return;
    element.showPopover();
    shown.add(element);
    return () => {
      shown.delete(element);
      element.hidePopover();
    };
  }, []);
  return (
    <div
      ref={ref}
      popover="manual"
      className="pointer-events-none static m-0 size-0 overflow-visible border-0 bg-transparent p-0 text-inherit [&_[data-sonner-toast]]:pointer-events-auto"
    >
      <Sonner
        theme="light"
        className="toaster group"
        icons={{
          success: <CheckCircle className="size-4" />,
          info: <Info className="size-4" />,
          warning: <Warning className="size-4" />,
          error: <WarningOctagon className="size-4" />,
          loading: <SpinnerGap className="size-4 animate-spin" />,
        }}
        toastOptions={{
          unstyled: false,
          classNames: {
            toast:
              "!bg-ticket !text-ink !border-0 !rounded-lg !shadow-[inset_0_0_0_1.5px_var(--l-wine),0_6px_18px_rgba(43,34,32,0.16)] !font-sans !text-[13px]",
            description: "!text-ink2",
            actionButton:
              "!bg-transparent !text-wine !font-bold !underline !underline-offset-[3px] !px-1",
            cancelButton: "!bg-transparent !text-ink2",
            icon: "!text-wine",
          },
        }}
        {...props}
      />
    </div>
  );
};

export { Toaster };
