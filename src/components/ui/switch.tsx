"use client";

import { ToggleButton, type ToggleProps } from "@/components/ui/toggle-button";
import { css } from "@/styled-system/css";

function Switch(props: ToggleProps) {
  return (
    <ToggleButton
      role="switch"
      data-slot="switch"
      css={css.raw({
        display: "inline-flex",
        h: "26px",
        w: "11",
        flexShrink: "0",
        alignItems: "center",
        borderRadius: "full",
        px: "3px",
        outline: "none",
        transition: "colors",
        _focusVisible: { ring: "gapWhite" },
        _disabled: { cursor: "not-allowed", opacity: "0.5" },
        _checked: { bg: "wine" },
        _unchecked: {
          bg: "transparent",
          shadow: "inset 0 0 0 1.5px var(--l-line)",
        },
      })}
      {...props}
    >
      {(checked) => (
        <span
          data-slot="switch-thumb"
          className={css(
            {
              pointerEvents: "none",
              display: "block",
              size: "5",
              borderRadius: "full",
              transition: "transform",
              _motionReduce: { transition: "none" },
            },
            checked
              ? { bg: "ticket", translate: "18px" }
              : { bg: "line", translate: "0" },
          )}
        />
      )}
    </ToggleButton>
  );
}

export { Switch };
