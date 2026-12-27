import { css } from "@/styled-system/css";
import type { SystemStyleObject } from "@/styled-system/types";

/**
 * 空の状態（.la-empty）。「何もありません」で終わらせず、理由と次の操作を置く。
 * 文言の型: 0 件は「{対象}はありません。」、検索 0 件は「該当する{対象}はありません。別の条件を試してください。」
 */
export function EmptyState({
  title,
  description,
  action,
  css: cssProp,
}: {
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  css?: SystemStyleObject;
}) {
  return (
    <div
      className={css(
        {
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
          gap: "2.5",
          px: "5",
          py: "7",
          color: "ink",
        },
        cssProp,
      )}
    >
      <p className={css({ fontWeight: "bold", fontSize: "base" })}>{title}</p>
      {description && (
        <p className={css({ fontSize: "13px", color: "ink2" })}>
          {description}
        </p>
      )}
      {action && <div className={css({ mt: "1" })}>{action}</div>}
    </div>
  );
}
