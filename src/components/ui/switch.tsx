"use client";

import { ToggleButton, type ToggleProps } from "@/components/ui/toggle-button";
import { cn } from "@/lib/utils";

function Switch({ className, ...props }: ToggleProps) {
  return (
    <ToggleButton
      role="switch"
      data-slot="switch"
      className={cn(
        "peer inline-flex h-[26px] w-11 shrink-0 items-center rounded-full px-[3px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-wine data-[state=unchecked]:bg-transparent data-[state=unchecked]:shadow-[inset_0_0_0_1.5px_var(--l-line)]",
        className,
      )}
      {...props}
    >
      {(checked) => (
        <span
          data-slot="switch-thumb"
          className={cn(
            "pointer-events-none block size-5 rounded-full transition-transform motion-reduce:transition-none",
            checked ? "translate-x-[18px] bg-ticket" : "translate-x-0 bg-line",
          )}
        />
      )}
    </ToggleButton>
  );
}

export { Switch };
