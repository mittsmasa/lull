import {
  formatDateDot,
  formatMonthDayDot,
  formatTime,
  formatYenJa,
  formatYenNumber,
} from "@/lib/format";
import type { InvitationForResponse } from "@/lib/queries/invitations";
import { css } from "@/styled-system/css";
import { InviteRow, InviteTab, MapLink } from "./invite-parts";

export type InviteEvent = InvitationForResponse["event"];

/** 「18:30 / 19:00」（開場が無ければ開演だけ） */
export function openStartLabel(event: InviteEvent): string {
  const start = formatTime(event.startDatetime);
  return event.openDatetime
    ? `${formatTime(event.openDatetime)} / ${start}`
    : start;
}

/** 「開場 18:30 ・ 開演 19:00」 */
function openStartJa(event: InviteEvent): string {
  const start = `開演 ${formatTime(event.startDatetime)}`;
  return event.openDatetime
    ? `開場 ${formatTime(event.openDatetime)} ・ ${start}`
    : start;
}

/** 懇親会の案内（「3,000 円 / 人 ・ 21:00〜 同じ店で」） */
export function afterPartyLabel(event: InviteEvent): string {
  return [
    event.afterPartyFee > 0
      ? `${formatYenJa(event.afterPartyFee)} / 人`
      : "無料",
    event.afterPartyStartTime ? `${event.afterPartyStartTime}〜` : null,
    event.afterPartyVenue,
  ]
    .filter(Boolean)
    .join(" ・ ");
}

/** パネルの中の日時・会場（モバイル用） */
export function EventRows({
  event,
  withMap = true,
}: {
  event: InviteEvent;
  withMap?: boolean;
}) {
  return (
    <div
      className={css({ display: "flex", flexDirection: "column", gap: "1" })}
    >
      <InviteRow label="日時">
        <span className={css({ textStyle: "num" })}>
          {formatMonthDayDot(event.startDatetime)} ・ {openStartJa(event)}
        </span>
      </InviteRow>
      <InviteRow label="会場">
        {event.venue}
        {withMap && (
          <>
            {" "}
            <MapLink venue={event.venue} address={event.address} />
          </>
        )}
      </InviteRow>
    </div>
  );
}

/** パネルの中の会費（回答前に見せる） */
export function FeeRows({ event }: { event: InviteEvent }) {
  return (
    <div
      className={css({ display: "flex", flexDirection: "column", gap: "1" })}
    >
      <InviteRow label="参加費">
        {event.attendanceFee > 0 ? (
          <>
            <span className={css({ textStyle: "num" })}>
              {formatYenNumber(event.attendanceFee)}
            </span>{" "}
            円 / 人
          </>
        ) : (
          "無料"
        )}
      </InviteRow>
      {event.afterPartyEnabled && (
        <InviteRow label="懇親会">{afterPartyLabel(event)}</InviteRow>
      )}
    </div>
  );
}

/** PC の左カラム上段の Date / Open / Place（.lv-tab の見出し付き） */
export function EventDetailsWide({
  event,
  showDate = true,
  showAfterParty = false,
}: {
  event: InviteEvent;
  showDate?: boolean;
  showAfterParty?: boolean;
}) {
  return (
    <dl
      className={css({
        display: { base: "none", lg: "flex" },
        flexWrap: "wrap",
        gapX: "7",
        gapY: "3",
      })}
    >
      {showDate && (
        <div
          className={css({
            display: "flex",
            flexDirection: "column",
            gap: "0.5",
          })}
        >
          <dt>
            <InviteTab>Date</InviteTab>
          </dt>
          <dd className={css({ textStyle: "num", fontSize: "base" })}>
            {formatDateDot(event.startDatetime)}
          </dd>
        </div>
      )}
      <div
        className={css({
          display: "flex",
          flexDirection: "column",
          gap: "0.5",
        })}
      >
        <dt>
          <InviteTab>Open / Start</InviteTab>
        </dt>
        <dd className={css({ textStyle: "num", fontSize: "base" })}>
          {openStartLabel(event)}
        </dd>
      </div>
      <div
        className={css({
          display: "flex",
          flexDirection: "column",
          gap: "0.5",
        })}
      >
        <dt>
          <InviteTab>Place</InviteTab>
        </dt>
        <dd className={css({ fontSize: "15px" })}>
          {event.venue}
          {event.address && ` ・ ${event.address}`}{" "}
          <MapLink venue={event.venue} address={event.address}>
            地図を開く
          </MapLink>
        </dd>
      </div>
      {showAfterParty && event.afterPartyEnabled && (
        <div
          className={css({
            display: "flex",
            flexDirection: "column",
            gap: "0.5",
          })}
        >
          <dt>
            <InviteTab>After party</InviteTab>
          </dt>
          <dd className={css({ fontSize: "15px" })}>
            {[
              event.afterPartyStartTime
                ? `${event.afterPartyStartTime}〜`
                : null,
              event.afterPartyVenue,
            ]
              .filter(Boolean)
              .join(" ") || "あり"}
          </dd>
        </div>
      )}
    </dl>
  );
}
