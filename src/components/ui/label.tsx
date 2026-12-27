import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";
import type { Unstyled } from "@/components/ui/types";

const labelVariants = cva(
  "select-none peer-disabled:cursor-not-allowed peer-disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "flex items-center gap-1 text-[13px] font-bold leading-none",
        /** FormField の枠の中 */
        field: "flex items-center gap-1 text-[13px] font-bold leading-normal",
        /** スイッチの横に添える、控えめなラベル */
        quiet:
          "flex items-center text-[13px] text-ink2 font-normal",
        /** 画面には出さず、読み上げだけに使う */
        hidden: "sr-only",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

function Label({
  variant,
  ...props
}: Unstyled<React.ComponentProps<"label">> &
  VariantProps<typeof labelVariants>) {
  return (
    <label
      data-slot="label"
      className={labelVariants({ variant })}
      {...props}
    />
  );
}

export { Label };
