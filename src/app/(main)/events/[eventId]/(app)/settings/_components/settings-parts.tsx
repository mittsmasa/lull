import Link from "next/link";
import type { EventStatus } from "@/db/schema";
import { eventPath } from "@/lib/event-routes";
import { css } from "@/styled-system/css";

export type SettingsEvent = {
  id: string;
  name: string;
  status: EventStatus;
  startDatetime: string;
  openDatetime: string | null;
  venue: string;
  address: string | null;
  totalSeats: number | null;
  attendanceFee: number;
  afterPartyEnabled: boolean;
  afterPartyVenue: string | null;
  afterPartyStartTime: string | null;
  afterPartyFee: number;
  paymentNote: string | null;
};

export const settingsEyebrow = css.raw({
  textStyle: "cond",
  fontSize: "15px",
  color: "wine",
  letterSpacing: "0.04em",
});

/**
 * 設定のモバイルの上部バー（戻る / 設定 / 主操作）。
 * 設定ではイベントの枠の上部バーを出さず、この画面がバーを持つ。
 */
export function SettingsTopBar({
  eventId,
  action,
}: {
  eventId: string;
  /** 右端の主操作（保存）。読むだけのときは無い */
  action?: React.ReactNode;
}) {
  return (
    <header
      className={css({
        position: "sticky",
        top: "0",
        zIndex: "30",
        display: { base: "grid", md: "none" },
        minH: "14",
        gridTemplateColumns: "72px 1fr 72px",
        alignItems: "center",
        gap: "2.5",
        bg: "paper",
        px: "18px",
        py: "2.5",
      })}
    >
      <Link
        href={eventPath(eventId)}
        className={css({
          fontSize: "13px",
          color: "ink",
          textDecorationLine: "underline",
          textUnderlineOffset: "3px",
        })}
      >
        戻る
      </Link>
      <h1
        className={css({
          textAlign: "center",
          fontWeight: "bold",
          fontSize: "15px",
        })}
      >
        設定
      </h1>
      <div className={css({ display: "flex", justifyContent: "flex-end" })}>
        {action}
      </div>
    </header>
  );
}

/** PC の見出し（Settings / 設定） */
export function SettingsHeading({ children }: { children?: React.ReactNode }) {
  return (
    <div
      className={css({
        display: { base: "none", md: "flex" },
        alignItems: "flex-end",
        justifyContent: "space-between",
        gap: "4",
      })}
    >
      <div
        className={css({ display: "flex", flexDirection: "column", gap: "1" })}
      >
        <span className={css(settingsEyebrow)}>Settings</span>
        <h1
          className={css({
            fontWeight: "bold",
            fontSize: "22px",
            lineHeight: "1.375",
          })}
        >
          設定
        </h1>
      </div>
      {children}
    </div>
  );
}
