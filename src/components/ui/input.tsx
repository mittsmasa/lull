import type * as React from "react";
import type { Unstyled } from "@/components/ui/types";
import { css } from "@/styled-system/css";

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
      className={css(
        {
          w: "full",
          minW: "0",
          borderRadius: "md",
          borderWidth: "1.5px",
          borderColor: "line",
          bg: "ticket",
          pr: "3",
          fontSize: { base: "base", md: "sm" },
          color: "ink",
          outline: "none",
          transition: "colors",
          _placeholder: { color: "ink2" },
        },
        { _focusVisible: { borderColor: "wine", ring: "field" } },
        {
          _readOnly: {
            borderStyle: "dashed",
            bg: "transparent",
            color: "ink2",
          },
          _disabled: { cursor: "not-allowed", opacity: "0.5" },
        },
        { _invalid: { borderWidth: "2px", borderColor: "wine" } },
        {
          "&::file-selector-button": {
            borderWidth: "0",
            bg: "transparent",
            fontWeight: "medium",
            fontSize: "sm",
          },
        },
        size === "tall" ? { h: "46px" } : { h: "11" },
        withIcon ? { pl: "9" } : { pl: "3" },
        numericTypes.has(type) && { textStyle: "num" },
      )}
      {...props}
    />
  );
}

export { Input };
