import { css, cx } from "@/styled-system/css";
import type { SystemStyleObject } from "@/styled-system/types";

/**
 * 骨格の 1 本。文字や部品が入る場所を、罫の色の角丸の棒で示す。
 * 大きさと角の丸みは `css` で決める（例: `css.raw({ h: "46px", w: "full" })`）。
 * 骨格は置く場所ごとに形が違うので、寸法を外から受け取る。
 */
export function Bone({ css: cssProp }: { css?: SystemStyleObject }) {
  return (
    <span
      aria-hidden
      className={css(
        {
          display: { base: "block" },
          h: "4",
          borderRadius: "sm",
          bg: "rule",
          _motionSafe: {
            animation: "pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite",
          },
        },
        cssProp,
      )}
    />
  );
}

/**
 * 読み込み中の領域。読み上げでは「{subject}を読み込んでいます」と伝え、
 * 見た目は 400ms 待ってから 300ms かけて opacity で出す（短い待ちではちらつかせない）。
 * 中には `Bone` と、実物と同じ枠（券の地、区切り線など）を置く。
 */
export function LoadingRegion({
  subject,
  css: cssProp,
  children,
}: {
  /** 読み込んでいるもの。「招待」「設定」など */
  subject: string;
  /** 実物と同じ並びにするための枠のスタイル */
  css?: SystemStyleObject;
  children: React.ReactNode;
}) {
  return (
    <div
      role="status"
      aria-busy="true"
      className={cx("lull-skeleton-in", css(cssProp))}
    >
      <span className={css({ srOnly: true })}>{subject}を読み込んでいます</span>
      {children}
    </div>
  );
}

/**
 * 1 行の文字の骨格。実物の文字と同じ大きさと行の高さを `text` に渡すと、
 * 行の箱は実物と同じ高さ（1lh）になり、棒は字の高さ（0.8em）で縦の中央に置かれる。
 * 幅は `css` で決める。
 */
export function TextBone({
  text,
  css: cssProp,
}: {
  /** 実物の文字の大きさと行の高さ（例: `css.raw({ fontSize: "xs" })`） */
  text?: SystemStyleObject;
  /** 棒の幅など */
  css?: SystemStyleObject;
}) {
  return (
    <span
      aria-hidden
      className={css(
        { display: { base: "flex" }, h: "1lh", alignItems: "center" },
        text,
      )}
    >
      <Bone css={css.raw({ h: "0.8em" }, cssProp)} />
    </span>
  );
}
