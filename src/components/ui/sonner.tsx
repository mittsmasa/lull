"use client";

import {
  CheckCircle,
  Info,
  SpinnerGap,
  Warning,
  WarningOctagon,
} from "@phosphor-icons/react";
import { Toaster as Sonner, type ToasterProps } from "sonner";

const Toaster = ({ ...props }: ToasterProps) => {
  return (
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
  );
};

export { Toaster };
