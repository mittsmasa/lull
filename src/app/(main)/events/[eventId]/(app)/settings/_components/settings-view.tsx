import { formatDatetimeWeekday, formatYenNumber } from "@/lib/format";
import {
  type SettingsEvent,
  SettingsHeading,
  SettingsTopBar,
  settingsEyebrow,
} from "./settings-parts";

const surface =
  "flex flex-col gap-2.5 rounded-[10px] bg-ticket p-4 md:bg-paper";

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
      <div className="flex flex-col gap-3 px-[18px] pb-10 md:max-w-[860px] md:gap-[18px] md:px-8 md:py-6">
        <SettingsHeading />
        <div className="rounded-lg bg-ticket px-3.5 py-3 text-[13px] text-ink2 md:bg-paper">
          <p className="font-bold text-ink">{reason.title}</p>
          <p>{reason.detail}</p>
        </div>

        <section className={surface}>
          <h2 className={settingsEyebrow}>Basics</h2>
          <table className="w-full border-collapse text-[13px]">
            <tbody>
              <Row label="名前">{event.name}</Row>
              <Row label="日時">
                <span className="font-num">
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
                  <span className="font-num">{event.totalSeats}</span>
                )}
              </Row>
            </tbody>
          </table>
        </section>

        <div className="grid gap-3 md:grid-cols-2 md:gap-4">
          <section className={surface}>
            <h2 className={settingsEyebrow}>Fees</h2>
            <p>
              {event.attendanceFee === 0 ? (
                "参加費は無料"
              ) : (
                <>
                  参加費{" "}
                  <span className="font-num">
                    {formatYenNumber(event.attendanceFee)}
                  </span>{" "}
                  円 / 人
                </>
              )}
            </p>
          </section>
          <section className={surface}>
            <h2 className={settingsEyebrow}>After party</h2>
            <p>
              {event.afterPartyEnabled ? (
                <>
                  会費{" "}
                  <span className="font-num">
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
          <section className={surface}>
            <h2 className={settingsEyebrow}>Payment note</h2>
            <p className="whitespace-pre-wrap text-[13px] text-ink2">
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
    <tr className="border-rule border-b last:border-b-0">
      <th
        scope="row"
        className="w-[120px] py-[11px] pr-2 text-left align-top font-normal text-ink2"
      >
        {label}
      </th>
      <td className="py-[11px] [overflow-wrap:anywhere]">{children}</td>
    </tr>
  );
}
