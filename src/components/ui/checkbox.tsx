"use client";

import { Check } from "@phosphor-icons/react";
import { ToggleButton, type ToggleProps } from "@/components/ui/toggle-button";
import { cn } from "@/lib/utils";

function Checkbox({
  size = "default",
  onKeyDown,
  ...props
}: ToggleProps & {
  /** sm は 24px。行の中に文字と並べるときに使う */
  size?: "default" | "sm";
}) {
  return (
    <ToggleButton
      role="checkbox"
      data-slot="checkbox"
      className={cn(
        "peer shrink-0 rounded-md bg-ticket text-ticket shadow-[inset_0_0_0_1.5px_var(--l-line)] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:shadow-[inset_0_0_0_2px_var(--l-wine)] data-[state=checked]:bg-wine data-[state=checked]:shadow-none",
        size === "sm" ? "size-6" : "size-7",
      )}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        // チェックボックスは Space だけで切り替える
        if (event.key === "Enter") event.preventDefault();
      }}
      {...props}
    >
      {(checked) =>
        checked && (
          <span
            data-slot="checkbox-indicator"
            className="grid place-content-center text-current"
          >
            <Check weight="bold" className="size-4" />
          </span>
        )
      }
    </ToggleButton>
  );
}

export { Checkbox };
