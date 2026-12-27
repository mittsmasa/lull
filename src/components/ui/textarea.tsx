import type * as React from "react";
import type { Unstyled } from "@/components/ui/types";
import { css } from "@/styled-system/css";

function Textarea(props: Unstyled<React.ComponentProps<"textarea">>) {
  return (
    <textarea
      data-slot="textarea"
      className={css(
        { display: "flex", fieldSizing: "content", minH: "20", py: "2.5" },
        {
          w: "full",
          minW: "0",
          borderRadius: "md",
          borderWidth: "1.5px",
          borderColor: "line",
          bg: "ticket",
          px: "3",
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
      )}
      {...props}
    />
  );
}

export { Textarea };
