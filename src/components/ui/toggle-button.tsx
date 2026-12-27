"use client";

import type * as React from "react";
import type { Unstyled } from "@/components/ui/types";
import { useControllableState } from "@/hooks/use-controllable-state";
import { css } from "@/styled-system/css";
import type { SystemStyleObject } from "@/styled-system/types";

export type ToggleProps = Omit<
  Unstyled<React.ComponentProps<"button">>,
  "type" | "role" | "value" | "onChange" | "children"
> & {
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  /** オンのときにフォームで送る値 */
  value?: string;
};

/** Checkbox と Switch の土台。オンのときだけ、name と value をフォームで送る */
export function ToggleButton({
  role,
  checked: checkedProp,
  defaultChecked = false,
  onCheckedChange,
  name,
  value = "on",
  disabled,
  onClick,
  css: cssProp,
  children,
  ...props
}: ToggleProps & {
  css: SystemStyleObject;
  role: "checkbox" | "switch";
  children: (checked: boolean) => React.ReactNode;
}) {
  const [checked, setChecked] = useControllableState({
    value: checkedProp,
    defaultValue: defaultChecked,
    onChange: onCheckedChange,
  });
  return (
    <>
      <button
        {...props}
        type="button"
        role={role}
        className={css(cssProp)}
        aria-checked={checked}
        data-state={checked ? "checked" : "unchecked"}
        disabled={disabled}
        onClick={(event) => {
          onClick?.(event);
          if (!event.defaultPrevented) setChecked(!checked);
        }}
      >
        {children(checked)}
      </button>
      {name && checked && (
        <input type="hidden" name={name} value={value} disabled={disabled} />
      )}
    </>
  );
}
