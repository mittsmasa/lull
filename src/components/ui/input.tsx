import type * as React from "react";
import type { Unstyled } from "@/components/ui/types";
import { cn } from "@/lib/utils";

/** 数字を読む種類の入力欄。等幅の数字にする */
const numericTypes = new Set<string | undefined>(["date", "time", "number"]);

function Input({
  size = "default",
  withIcon = false,
  type,
  ...props
}: Unstyled<Omit<React.ComponentProps<"input">, "size">> & {
  /** tall は高さ 46px。Button の tall と並べる、ゲスト向け画面で使う */
  size?: "default" | "tall";
  /** 左端に重ねて置くアイコンの分だけ、文字を右へずらす */
  withIcon?: boolean;
}) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "w-full min-w-0 rounded-md border-[1.5px] border-line bg-ticket pr-3 text-base text-ink outline-none transition-colors placeholder:text-ink2 md:text-sm",
        "focus-visible:border-wine focus-visible:ring-2 focus-visible:ring-wine/25",
        "read-only:border-dashed read-only:bg-transparent read-only:text-ink2 disabled:cursor-not-allowed disabled:opacity-50",
        "aria-invalid:border-2 aria-invalid:border-wine",
        "file:border-0 file:bg-transparent file:font-medium file:text-sm",
        size === "tall" ? "h-[46px]" : "h-11",
        withIcon ? "pl-9" : "pl-3",
        numericTypes.has(type) && "font-num",
      )}
      {...props}
    />
  );
}

export { Input };
