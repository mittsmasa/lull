import Link from "next/link";
import { Notice } from "@/components/lull/notice";
import { Badge } from "@/components/ui/badge";
import { formatEpochTime } from "@/lib/format";
import { checkInLabel, type DeviceCheckIn } from "@/lib/reception";
import { css } from "@/styled-system/css";
import type { SystemStyleObject } from "@/styled-system/types";

/** 受付の画面で共有する小さな部品（.la-top、.la-cam、This device など） */

export const eyebrow = css.raw({
  textStyle: "cond",
  fontSize: { base: "15px" },
  color: "wine",
  letterSpacing: "0.04em",
});
export const linkStyle = css.raw({
  fontSize: "13px",
  color: "ink",
  textDecorationLine: "underline",
  textUnderlineOffset: "3px",
  _disabled: { opacity: "0.6" },
});

/** 来場数「18 / 28」。数字は省略しない */
export function ArrivalCount({
  arrived,
  expected,
  unit = false,
  css: cssProp,
}: {
  arrived: number;
  expected: number;
  /** PC は「名」まで付ける */
  unit?: boolean;
  css?: SystemStyleObject;
}) {
  return (
    <span
      className={css({ whiteSpace: "nowrap", textStyle: "num" }, cssProp)}
      role="status"
      aria-label={`来場 ${arrived} / ${expected} 名`}
    >
      <b className={css({ fontWeight: "medium", color: "ink" })}>{arrived}</b> /{" "}
      {expected}
      {unit && " 名"}
    </span>
  );
}

/** モバイルの上部バー（.la-top）。左に戻る操作、中央に見出し、右に来場数 */
export function MobileTop({
  left,
  title,
  right,
}: {
  left: React.ReactNode;
  title: React.ReactNode;
  right?: React.ReactNode;
}) {
  return (
    <div
      className={css({
        display: { base: "flex", md: "none" },
        minH: "14",
        alignItems: "center",
        gap: "2.5",
        px: "18px",
        py: "3.5",
      })}
    >
      <div
        className={css({
          display: "flex",
          w: "72px",
          flex: "none",
          justifyContent: "flex-start",
        })}
      >
        {left}
      </div>
      <h1
        className={css({
          minW: "0",
          flex: "1",
          truncate: true,
          textAlign: "center",
          fontWeight: "bold",
          fontSize: "15px",
        })}
      >
        {title}
      </h1>
      <div
        className={css({
          display: "flex",
          w: "72px",
          flex: "none",
          justifyContent: "flex-end",
          fontSize: "15px",
        })}
      >
        {right}
      </div>
    </div>
  );
}

export function TopLink({
  href,
  children,
}: {
  href: string;
  children: string;
}) {
  return (
    <Link href={href} className={css(linkStyle)}>
      {children}
    </Link>
  );
}

export function TopButton({
  onClick,
  children,
}: {
  onClick: () => void;
  children: string;
}) {
  return (
    <button type="button" onClick={onClick} className={css(linkStyle)}>
      {children}
    </button>
  );
}

/** 親指の届く下端の操作（モバイルだけ） */
export function BottomActions({ children }: { children: React.ReactNode }) {
  return (
    <div
      className={css({
        display: { base: "flex", md: "none" },
        gap: "2.5",
        px: "4",
        pt: "2.5",
        pb: "calc(16px + env(safe-area-inset-bottom))",
      })}
    >
      {children}
    </div>
  );
}

/**
 * カメラの面（.la-cam）。映像は video、照会エラーは overlay としてカメラの上に重ねる。
 * エラーは上端に固定し、照準の位置を動かさない。モバイルは残りの高さを埋める
 */
export function CameraArea({
  video,
  overlay,
  caption,
  dimmed = false,
  compact = false,
}: {
  video?: React.ReactNode;
  overlay?: React.ReactNode;
  caption?: React.ReactNode;
  /** 決済 QR を出している間（PC）。読み取りを止めている */
  dimmed?: boolean;
  /** PC でグループを開いているとき。面を低くし、照準を小さくする */
  compact?: boolean;
}) {
  return (
    <div
      className={css(
        {
          position: "relative",
          display: "flex",
          minH: "320px",
          flex: { base: "1", md: "none" },
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: "4",
          overflow: "hidden",
          bg: "ink",
          color: "paper",
          borderRadius: { md: "xl" },
        },
        compact ? { h: { md: "320px" } } : { h: { md: "440px" } },
        dimmed && { opacity: "0.55" },
      )}
    >
      {video && (
        <div
          className={css({
            position: "absolute",
            inset: "0",
            "& canvas": { display: "none" },
            "& video": { h: "full!", w: "full!", objectFit: "cover" },
          })}
        >
          {video}
        </div>
      )}
      {!dimmed && (
        <div
          aria-hidden="true"
          className={css(
            {
              position: "relative",
              borderRadius: "20px",
              shadow: "inset 0 0 0 3px var(--l-card)",
            },
            compact ? { size: "40" } : { size: "220px" },
          )}
        />
      )}
      {caption && (
        <span
          className={css({
            position: "relative",
            px: "6",
            textAlign: "center",
            fontSize: "13px",
            textShadow: "0 1px 4px rgba(43,34,32,0.6)",
          })}
        >
          {caption}
        </span>
      )}
      {overlay && (
        <div
          className={css({
            position: "absolute",
            insetX: "4",
            top: "5",
            zIndex: "10",
            mx: "auto",
            maxW: "360px",
            color: "ink",
          })}
        >
          {overlay}
        </div>
      )}
    </div>
  );
}

/** 照会・カメラのエラー（「!」付きのワインの枠）。次の QR を読めば消える */
export function ScanAlert({
  title,
  children,
  action,
}: {
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <Notice
      live
      title={title}
      css={css.raw({ shadow: "0 6px 18px rgba(43,34,32,0.24)" })}
    >
      {children}
      {action && <div className={css({ mt: "2" })}>{action}</div>}
    </Notice>
  );
}

/** 照会中の知らせ（カメラの上） */
export function ScanBusy() {
  return (
    <div
      role="status"
      className={css({
        mx: "auto",
        w: "fit-content",
        borderRadius: "full",
        bg: "ticket",
        px: "3",
        py: "1",
        fontWeight: "bold",
        fontSize: "12px",
        color: "ink",
      })}
    >
      照会しています…
    </div>
  );
}

/** モバイル: この端末で最後に記録した来場（.la-surface.is-tight） */
export function LastCheckIn({
  checkIn,
  onOpen,
}: {
  checkIn: DeviceCheckIn | null;
  onOpen: (invitationId: string) => void;
}) {
  if (!checkIn) return null;
  return (
    <section
      aria-label="この端末で最後に記録"
      className={css({
        px: "18px",
        pt: "3.5",
        pb: "1.5",
        display: { md: "none" },
      })}
    >
      <div
        className={css({
          display: "flex",
          flexDirection: "column",
          gap: "1",
          borderRadius: "10px",
          bg: "ticket",
          px: "3.5",
          py: "3",
        })}
      >
        <div
          className={css({
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "2.5",
          })}
        >
          <span
            aria-hidden="true"
            className={css({ fontSize: "13px", color: "ink2" })}
          >
            この端末で最後に記録
          </span>
          <button
            type="button"
            className={css(linkStyle)}
            onClick={() => onOpen(checkIn.invitationId)}
          >
            開く
          </button>
        </div>
        <span>
          <b>{checkInLabel(checkIn.persons.map((p) => p.name))}</b>{" "}
          <span
            className={css({
              textStyle: "num",
              fontSize: "12px",
              color: "ink2",
            })}
          >
            {formatEpochTime(checkIn.at)}
          </span>
        </span>
      </div>
    </section>
  );
}

/** PC: この端末で記録した来場（新しい順に 3 件。いちばん新しい記録だけ取り消せる） */
export function DeviceCheckIns({
  checkIns,
  undoing,
  onUndo,
}: {
  /** 一覧と突き合わせ済みの記録（selectDeviceCheckIns） */
  checkIns: DeviceCheckIn[];
  undoing: boolean;
  onUndo: (checkIn: DeviceCheckIn) => void;
}) {
  const shown = checkIns.slice(0, 3);
  return (
    <div
      className={css({
        display: "flex",
        flexDirection: "column",
        gap: "3",
        px: "8",
        py: "6",
      })}
    >
      <span className={css(eyebrow)}>This device</span>
      {shown.length === 0 ? (
        <p className={css({ fontSize: "13px", color: "ink2" })}>
          この端末で記録した人はまだいません。QR
          を読むか、名前で探して記録します。
        </p>
      ) : (
        <ul
          className={css({
            display: "flex",
            flexDirection: "column",
            gap: "3",
          })}
        >
          {shown.map((r, i) => (
            <li
              key={r.id}
              className={css({
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "3",
              })}
            >
              <span className={css({ minW: "0", overflowWrap: "break-word" })}>
                {checkInLabel(r.persons.map((p) => p.name))}
              </span>
              <span
                className={css({
                  display: "flex",
                  flex: "none",
                  alignItems: "center",
                  gap: "2",
                  textStyle: "num",
                  fontSize: "12px",
                  color: "ink2",
                })}
              >
                {formatEpochTime(r.at)}
                {i === 0 && (
                  <button
                    type="button"
                    disabled={undoing}
                    onClick={() => onUndo(r)}
                    className={css(linkStyle, { fontFamily: "sans" })}
                  >
                    取り消す
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      <span className={css({ fontSize: "12px", color: "ink2" })}>
        ほかの端末で記録した来場は「最新にする」で反映されます。
      </span>
    </div>
  );
}

/** 「18:42 に来場済みです」。注意ではなく情報なので塗りのラベルで出す */
export function AlreadyBadge({ at }: { at: number }) {
  return (
    <Badge variant="yes" role="status">
      <span className={css({ textStyle: "num" })}>{formatEpochTime(at)}</span>{" "}
      に来場済みです
    </Badge>
  );
}
