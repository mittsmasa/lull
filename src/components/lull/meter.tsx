import { css } from "@/styled-system/css";
import type { SystemStyleObject } from "@/styled-system/types";

/**
 * 埋まり具合のメーター（.la-meter）。座席の埋まりなど。
 * 読み上げはネイティブの meter に任せ、見た目は飾りの棒で描く。
 */
export function Meter({
  value,
  max,
  label,
  css: cssProp,
}: {
  value: number;
  max: number;
  /** 読み上げ用の名前（例: 座席の埋まり） */
  label: string;
  css?: SystemStyleObject;
}) {
  const ratio = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  return (
    <div className={css(cssProp)}>
      <meter
        className={css({ srOnly: true })}
        aria-label={label}
        value={value}
        min={0}
        max={max}
      />
      <div
        aria-hidden="true"
        className={css({
          h: "2",
          overflow: "hidden",
          borderRadius: "sm",
          bg: "rule",
        })}
      >
        <i
          className={css({ display: "block", h: "full", bg: "wine" })}
          style={{ width: `${ratio * 100}%` }}
        />
      </div>
    </div>
  );
}
