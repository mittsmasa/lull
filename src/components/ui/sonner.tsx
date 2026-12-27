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
import { css } from "@/styled-system/css";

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
      className={css({
        pointerEvents: "none",
        position: "static",
        m: "0",
        size: "0",
        overflow: "visible",
        borderWidth: "0",
        bg: "transparent",
        p: "0",
        color: "inherit",
        "& [data-sonner-toast]": { pointerEvents: "auto" },
      })}
    >
      <Sonner
        theme="light"
        className="toaster"
        icons={{
          success: <CheckCircle className={css({ size: "4" })} />,
          info: <Info className={css({ size: "4" })} />,
          warning: <Warning className={css({ size: "4" })} />,
          error: <WarningOctagon className={css({ size: "4" })} />,
          loading: (
            <SpinnerGap
              className={css({
                size: "4",
                animation: "spin 1s linear infinite",
              })}
            />
          ),
        }}
        toastOptions={{
          unstyled: false,
          classNames: {
            toast: css({
              bg: "ticket!",
              color: "ink!",
              borderWidth: "0!",
              borderRadius: "lg!",
              shadow:
                "inset 0 0 0 1.5px var(--l-wine), 0 6px 18px rgba(43,34,32,0.16)!",
              fontFamily: "sans!",
              fontSize: "13px!",
            }),
            description: css({ color: "ink2!" }),
            actionButton: css({
              bg: "transparent!",
              color: "wine!",
              fontWeight: "bold!",
              textDecorationLine: "underline!",
              textUnderlineOffset: "3px!",
              px: "1!",
            }),
            cancelButton: css({ bg: "transparent!", color: "ink2!" }),
            icon: css({ color: "wine!" }),
          },
        }}
        {...props}
      />
    </div>
  );
};

export { Toaster };
