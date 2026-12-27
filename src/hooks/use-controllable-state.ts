import { useState } from "react";

/** value があれば呼び出し側の値に従い、無ければ自分で持つ */
export function useControllableState<T>({
  value,
  defaultValue,
  onChange,
}: {
  value: T | undefined;
  defaultValue: T;
  onChange?: (value: T) => void;
}) {
  const [inner, setInner] = useState(defaultValue);
  const setValue = (next: T) => {
    if (value === undefined) setInner(next);
    onChange?.(next);
  };
  return [value ?? inner, setValue] as const;
}
