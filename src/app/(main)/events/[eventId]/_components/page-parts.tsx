import { TextBone } from "@/components/lull/skeleton";
import { css } from "@/styled-system/css";
import type { SystemStyleObject } from "@/styled-system/types";

/**
 * M5〜M7 の画面の共通の枠。モバイルは上部バー（イベント名）の下に画面名と主操作を 1 行で、
 * PC は欧文の小見出し・画面名・主操作を並べる
 */

/** 欧文の小見出し（.la-eyebrow） */
export const eyebrowStyle = css.raw({
  textStyle: "cond",
  fontSize: "15px",
  color: "wine",
  letterSpacing: "0.04em",
});

/** 作業面（.la-surface）。PC は本文が券の地なので紙の地にする */
export const surfaceStyle = css.raw({
  borderRadius: "10px",
  bg: { base: "ticket", md: "paper" },
});

/** 画面の本文の枠（左右の余白と、PC の上下の余白） */
export function PageBody({
  children,
  css: cssProp,
}: {
  children: React.ReactNode;
  css?: SystemStyleObject;
}) {
  return (
    <div
      className={css(
        {
          display: "flex",
          flexDirection: "column",
          gap: { base: "3", md: "18px" },
          px: { base: "18px", md: "8" },
          pb: "6",
          py: { md: "6" },
        },
        cssProp,
      )}
    >
      {children}
    </div>
  );
}

export function PageHead({
  eyebrow,
  title,
  action,
}: {
  eyebrow: string;
  title: string;
  /** 主操作（出演者を招く・演目を追加・招待を作る） */
  action?: React.ReactNode;
}) {
  return (
    <div
      className={css({
        display: "flex",
        minH: "12",
        alignItems: { base: "center", md: "flex-end" },
        justifyContent: "space-between",
        gap: "3",
      })}
    >
      <div
        className={css({ display: "flex", flexDirection: "column", gap: "1" })}
      >
        <span
          className={css(eyebrowStyle, {
            display: { base: "none", md: "block" },
          })}
        >
          {eyebrow}
        </span>
        <h1
          className={css({
            fontWeight: "bold",
            fontSize: { base: "17px", md: "22px" },
            lineHeight: "1.375",
          })}
        >
          {title}
        </h1>
      </div>
      {action && (
        <div
          className={css({ display: "flex", alignItems: "center", gap: "3" })}
        >
          {action}
        </div>
      )}
    </div>
  );
}

/**
 * 読み込み中の PageHead。小見出し（PC だけ）と画面名の棒を同じ行の高さで置き、
 * 右に主操作の骨格（`action`）を置く。画面ごとの本文の骨格はこの下に各ページで並べる
 */
export function PageHeadSkeleton({
  eyebrowWidth,
  titleWidth,
  action,
}: {
  /** 欧文の小見出しの棒の幅 */
  eyebrowWidth: SystemStyleObject;
  /** 画面名の棒の幅 */
  titleWidth: SystemStyleObject;
  /** 主操作の骨格 */
  action?: React.ReactNode;
}) {
  return (
    <div
      className={css({
        display: "flex",
        minH: "12",
        alignItems: { base: "center", md: "flex-end" },
        justifyContent: "space-between",
        gap: "3",
      })}
    >
      <div
        className={css({ display: "flex", flexDirection: "column", gap: "1" })}
      >
        <TextBone
          text={css.raw(eyebrowStyle, {
            display: { base: "none", md: "flex" },
          })}
          css={eyebrowWidth}
        />
        <TextBone
          text={css.raw({
            fontWeight: "bold",
            fontSize: { base: "17px", md: "22px" },
            lineHeight: "1.375",
          })}
          css={titleWidth}
        />
      </div>
      {action && (
        <div
          className={css({ display: "flex", alignItems: "center", gap: "3" })}
        >
          {action}
        </div>
      )}
    </div>
  );
}
