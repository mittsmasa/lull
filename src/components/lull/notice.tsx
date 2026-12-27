import { css } from "@/styled-system/css";
import type { SystemStyleObject } from "@/styled-system/types";

/**
 * 知らせ。
 * - alert: 利用者が直す・判断すること。ワインの枠と「!」と文言のセットで、色だけに頼らない
 * - info: 補足。券の地に墨2
 */
export function Notice({
  tone = "alert",
  title,
  children,
  css: cssProp,
  live = false,
}: {
  tone?: "alert" | "info";
  /** 太字のひとこと（何が起きたか） */
  title?: React.ReactNode;
  /** 次に何をするか */
  children?: React.ReactNode;
  css?: SystemStyleObject;
  /** 操作の結果として現れるときは true（読み上げる） */
  live?: boolean;
}) {
  if (tone === "info") {
    return (
      <div
        role={live ? "status" : undefined}
        className={css(
          {
            borderRadius: "lg",
            bg: { base: "ticket" },
            px: "3.5",
            py: "3",
            fontSize: "13px",
            color: "ink2",
          },
          cssProp,
        )}
      >
        {title && (
          <p className={css({ fontWeight: "bold", color: "ink" })}>{title}</p>
        )}
        {children}
      </div>
    );
  }
  return (
    <div
      role={live ? "alert" : undefined}
      className={css(
        {
          display: "grid",
          gridTemplateColumns: "22px minmax(0, 1fr)",
          gapX: "2",
          gapY: "1",
          borderRadius: "lg",
          borderWidth: "2px",
          borderColor: "wine",
          bg: { base: "ticket" },
          px: "3.5",
          py: "3",
          fontSize: "13px",
          color: "ink",
        },
        cssProp,
      )}
    >
      <span
        aria-hidden="true"
        className={css({
          gridRow: "span 2 / span 2",
          display: "flex",
          size: "22px",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: "full",
          bg: "wine",
          fontWeight: "extrabold",
          fontSize: "13px",
          color: "ticket",
        })}
      >
        !
      </span>
      {title && (
        <p className={css({ fontWeight: "bold", color: "wine" })}>{title}</p>
      )}
      {children && (
        <div className={css({ gridColumnStart: "2" })}>{children}</div>
      )}
    </div>
  );
}

/** 入力欄の下に出すエラー（.la-err） */
export function FieldError({
  id,
  children,
}: {
  id?: string;
  children: React.ReactNode;
}) {
  return (
    <p
      id={id}
      className={css({
        display: "flex",
        alignItems: "flex-start",
        gap: "1.5",
        fontSize: "13px",
        color: "wine",
      })}
    >
      <span
        aria-hidden="true"
        className={css({
          mt: "1px",
          display: "flex",
          size: "18px",
          flex: "none",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: "full",
          bg: "wine",
          fontWeight: "extrabold",
          fontSize: "11px",
          color: "ticket",
        })}
      >
        !
      </span>
      <span>{children}</span>
    </p>
  );
}
