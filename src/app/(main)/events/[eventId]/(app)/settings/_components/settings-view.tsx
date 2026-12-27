import { formatDatetimeWeekday, formatYenNumber } from "@/lib/format";
import { css } from "@/styled-system/css";
import {
  type SettingsEvent,
  SettingsHeading,
  SettingsTopBar,
  settingsEyebrow,
} from "./settings-parts";

const surface = css.raw({
  display: { base: "flex" },
  flexDirection: "column",
  gap: "2.5",
  borderRadius: "10px",
  bg: { base: "ticket", md: "paper" },
  p: "4",
});

/**
 * M4 設定（読むだけ）。開催中・終了、または出演者が開いたとき。
 * 編集できない理由を上に出し、決まっている内容を表で読ませる。
 */
export function SettingsView({
  event,
  reason,
  footer,
}: {
  event: SettingsEvent;
  /** 編集できない理由（太字のひとことと補足） */
  reason: { title: string; detail: string };
  footer?: React.ReactNode;
}) {
  const time = (v: string | null) => v?.split("T")[1];
  const open = time(event.openDatetime);
  return (
    <>
      <SettingsTopBar eventId={event.id} />
      <div
        className={css({
          display: "flex",
          flexDirection: "column",
          gap: { base: "3", md: "18px" },
          px: { base: "18px", md: "8" },
          pb: "10",
          maxW: { md: "860px" },
          py: { md: "6" },
        })}
      >
        <SettingsHeading />
        <div
          className={css({
            borderRadius: "lg",
            bg: { base: "ticket", md: "paper" },
            px: "3.5",
            py: "3",
            fontSize: "13px",
            color: "ink2",
          })}
        >
          <p className={css({ fontWeight: "bold", color: "ink" })}>
            {reason.title}
          </p>
          <p>{reason.detail}</p>
        </div>

        <section className={css(surface)}>
          <h2 className={css(settingsEyebrow)}>Basics</h2>
          <table
            className={css({
              w: "full",
              borderCollapse: "collapse",
              fontSize: "13px",
            })}
          >
            <tbody>
              <Row label="名前">{event.name}</Row>
              <Row label="日時">
                <span className={css({ textStyle: "num" })}>
                  {formatDatetimeWeekday(event.startDatetime.split("T")[0])}
                  {open && ` 開場 ${open} ・`} 開演 {time(event.startDatetime)}
                </span>
              </Row>
              <Row label="会場">
                {event.venue}
                {event.address && ` ・ ${event.address}`}
              </Row>
              <Row label="座席数">
                {event.totalSeats === null ? (
                  "無制限"
                ) : (
                  <span className={css({ textStyle: "num" })}>
                    {event.totalSeats}
                  </span>
                )}
              </Row>
            </tbody>
          </table>
        </section>

        <div
          className={css({
            display: "grid",
            gap: { base: "3", md: "4" },
            gridTemplateColumns: { md: "repeat(2, minmax(0, 1fr))" },
          })}
        >
          <section className={css(surface)}>
            <h2 className={css(settingsEyebrow)}>Fees</h2>
            <p>
              {event.attendanceFee === 0 ? (
                "参加費は無料"
              ) : (
                <>
                  参加費{" "}
                  <span className={css({ textStyle: "num" })}>
                    {formatYenNumber(event.attendanceFee)}
                  </span>{" "}
                  円 / 人
                </>
              )}
            </p>
          </section>
          <section className={css(surface)}>
            <h2 className={css(settingsEyebrow)}>After party</h2>
            <p>
              {event.afterPartyEnabled ? (
                <>
                  会費{" "}
                  <span className={css({ textStyle: "num" })}>
                    {formatYenNumber(event.afterPartyFee)}
                  </span>{" "}
                  円 / 人
                  {event.afterPartyStartTime &&
                    ` ・ ${event.afterPartyStartTime}〜`}
                  {event.afterPartyVenue && ` ${event.afterPartyVenue}`}
                </>
              ) : (
                "懇親会は開きません"
              )}
            </p>
          </section>
        </div>

        {event.paymentNote && (
          <section className={css(surface)}>
            <h2 className={css(settingsEyebrow)}>Payment note</h2>
            <p
              className={css({
                whiteSpace: "pre-wrap",
                fontSize: "13px",
                color: "ink2",
              })}
            >
              {event.paymentNote}
            </p>
          </section>
        )}

        {footer}
      </div>
    </>
  );
}

function Row({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <tr
      className={css({
        borderColor: "rule",
        borderBottomWidth: "1px",
        _last: { borderBottomWidth: "0" },
      })}
    >
      <th
        scope="row"
        className={css({
          w: "120px",
          py: "11px",
          pr: "2",
          textAlign: "left",
          verticalAlign: "top",
          fontWeight: "normal",
          color: "ink2",
        })}
      >
        {label}
      </th>
      <td className={css({ py: "11px", overflowWrap: "anywhere" })}>
        {children}
      </td>
    </tr>
  );
}
