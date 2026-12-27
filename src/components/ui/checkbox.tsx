"use client";

import { Check } from "@phosphor-icons/react";
import { ToggleButton, type ToggleProps } from "@/components/ui/toggle-button";
import { css } from "@/styled-system/css";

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
      css={css.raw(
        {
          flexShrink: "0",
          borderRadius: "md",
          bg: "ticket",
          color: "ticket",
          shadow: "inset 0 0 0 1.5px var(--l-line)",
          outline: "none",
          transition: "colors",
          _focusVisible: { ring: "gapWhite" },
          _disabled: { cursor: "not-allowed", opacity: "0.5" },
          _invalid: { shadow: "inset 0 0 0 2px var(--l-wine)" },
          _checked: { bg: "wine", shadow: "none" },
        },
        size === "sm" ? { size: "6" } : { size: "7" },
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
            className={css({
              display: "grid",
              placeContent: "center",
              color: "currentcolor",
            })}
          >
            <Check weight="bold" className={css({ size: "4" })} />
          </span>
        )
      }
    </ToggleButton>
  );
}

export { Checkbox };
