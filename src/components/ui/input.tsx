import type * as React from "react";

import { cn } from "@/lib/utils";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "h-11 w-full min-w-0 rounded-md border-[1.5px] border-line bg-ticket px-3 text-base text-ink outline-none transition-colors placeholder:text-ink2 md:text-sm",
        "focus-visible:border-wine focus-visible:ring-2 focus-visible:ring-wine/25",
        "read-only:border-dashed read-only:bg-transparent read-only:text-ink2 disabled:cursor-not-allowed disabled:opacity-50",
        "aria-invalid:border-2 aria-invalid:border-wine",
        "file:border-0 file:bg-transparent file:font-medium file:text-sm",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
