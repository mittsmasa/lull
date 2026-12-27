import { css } from "@/styled-system/css";
import type { SystemStyleObject } from "@/styled-system/types";

/**
 * 半券。切り取り線（TicketCut）で上下に分ける。
 * 招待状の入場パスは少し傾ける（tilt）。当日の QR・出演者の参加・受付は傾けない。
 */
export function Ticket({
  tilt = false,
  raised = false,
  css: cssProp,
  ...props
}: React.ComponentProps<"div"> & {
  css?: SystemStyleObject;
  tilt?: boolean;
  /** 紙から少し浮かせる影（招待状側） */
  raised?: boolean;
}) {
  return (
    <div
      data-slot="ticket"
      className={css(
        {
          position: "relative",
          overflow: "hidden",
          borderRadius: "md",
          bg: "ticket",
        },
        raised && { shadow: { base: "0 2px 0 rgba(43,34,32,0.12)" } },
        tilt && { rotate: "-1.5deg", _motionReduce: { rotate: "none" } },
        cssProp,
      )}
      {...props}
    />
  );
}

/**
 * 切り取り線。両端を縁ごと半円に切り取る。
 * 半円の色は置かれた面の色（既定は紙）に合わせる。
 */
export function TicketCut({
  css: cssProp,
  hole = "paper",
}: {
  css?: SystemStyleObject;
  /** 半券が置かれた面の色 */
  hole?: "paper" | "wine";
}) {
  const holeStyle =
    hole === "wine"
      ? css.raw({
          _before: { content: '""', bg: "wine" },
          _after: { content: '""', bg: "wine" },
        })
      : css.raw({
          _before: { content: '""', bg: "paper" },
          _after: { content: '""', bg: "paper" },
        });
  return (
    <div
      aria-hidden="true"
      className={css(
        {
          position: "relative",
          mx: "3.5",
          h: "0",
          borderTopWidth: "2px",
          borderStyle: "dashed",
          borderColor: "rule",
        },
        {
          _before: {
            content: '""',
            position: "absolute",
            top: "-3",
            left: "-25px",
            size: "22px",
            borderRadius: "full",
          },
        },
        {
          _after: {
            content: '""',
            position: "absolute",
            top: "-3",
            right: "-25px",
            size: "22px",
            borderRadius: "full",
          },
        },
        holeStyle,
        cssProp,
      )}
    />
  );
}

/**
 * 半券の中の見出し付きの値（日時・会場など）。
 * - plain: 見出しは小さな欧文、値は太字（.la。出演者の参加・管理画面）
 * - pass: 見出しをワインの札（.lv-tab）にし、値は標準の太さ（招待状の入場パス）
 *
 * どちらも長い値（会場名・URL）は枠の中で折り返す
 */
export function TicketField({
  label,
  variant = "plain",
  children,
  css: cssProp,
}: {
  label: string;
  variant?: "plain" | "pass";
  children: React.ReactNode;
  css?: SystemStyleObject;
}) {
  return (
    <div
      className={css(
        { display: "flex", minW: "0", flexDirection: "column", gap: "1" },
        cssProp,
      )}
    >
      <span
        className={css(
          {
            textStyle: "num",
            fontSize: "10px",
            textTransform: "uppercase",
            letterSpacing: "0.08em",
          },
          variant === "plain" && { color: "ink2" },
          variant === "pass" && {
            display: "inline-flex",
            h: "5",
            alignItems: "center",
            alignSelf: "flex-start",
            whiteSpace: "nowrap",
            bg: "wine",
            px: "2",
            color: "ticket",
          },
        )}
      >
        {label}
      </span>
      <span
        className={css(
          { minW: "0", overflowWrap: "anywhere" },
          variant === "plain" && { fontWeight: "bold", color: "ink" },
        )}
      >
        {children}
      </span>
    </div>
  );
}
