import type * as React from "react";
import type { Unstyled } from "@/components/ui/types";
import { cva } from "@/styled-system/css";
import type { RecipeVariantProps } from "@/styled-system/types";

const labelVariants = cva({
  base: { userSelect: "none" },
  variants: {
    variant: {
      default: {
        display: "flex",
        alignItems: "center",
        gap: "1",
        fontSize: "13px",
        fontWeight: "bold",
        lineHeight: "1",
      },
      /** FormField の枠の中 */
      field: {
        display: "flex",
        alignItems: "center",
        gap: "1",
        fontSize: "13px",
        fontWeight: "bold",
        lineHeight: "1.5",
      },
      /** スイッチの横に添える、控えめなラベル */
      quiet: {
        display: "flex",
        alignItems: "center",
        fontSize: "13px",
        color: "ink2",
        fontWeight: "normal",
      },
      /** 画面には出さず、読み上げだけに使う */
      hidden: { srOnly: true },
    },
  },
  defaultVariants: { variant: "default" },
});

function Label({
  variant,
  ...props
}: Unstyled<React.ComponentProps<"label">> &
  RecipeVariantProps<typeof labelVariants>) {
  return (
    <label
      data-slot="label"
      className={labelVariants({ variant })}
      {...props}
    />
  );
}

export { Label };
