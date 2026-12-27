import { QrCode } from "@/app/_components/qr-code";
import { Ticket, TicketCut } from "@/components/lull/ticket";
import { formatEpochTime, formatMonthDayDot, formatTime } from "@/lib/format";
import type { GuestPaymentState } from "@/lib/invitation-view";
import type { InvitationForResponse } from "@/lib/queries/invitations";
import type { ProgramWithPerformers } from "@/lib/queries/programs";
import { css } from "@/styled-system/css";
import { partyLabel, partyMembers } from "./guest-party";
import { InviteBand, InviteBody, InviteTab } from "./invite-parts";
import { ProgramSection } from "./program-section";

/** G1 当日（開催中 × 出席）。受付の列で片手で見せる */
export function DayofView({
  invitation,
  programs,
  qrPath,
  payment,
  paymentState,
}: {
  invitation: InvitationForResponse;
  programs: ProgramWithPerformers[];
  qrPath: string;
  payment?: React.ReactNode;
  paymentState: GuestPaymentState;
}) {
  const { event } = invitation;
  // 受付の決済 QR もカード決済（Stripe）なので、カードで払えるときだけ案内する
  const canPayAtReception = paymentState.kind === "due" && paymentState.online;
  return (
    <>
      <InviteBand
        eyebrow={
          <span
            className={css({
              display: "flex",
              alignItems: "center",
              justifyContent: { base: "space-between", lg: "flex-start" },
              gap: "3",
            })}
          >
            <InviteTab tone="card">Tonight</InviteTab>
            <span>
              {formatMonthDayDot(event.startDatetime)} ・{" "}
              <span
                className={css({ display: { base: "none", lg: "inline" } })}
              >
                START{" "}
              </span>
              {formatTime(event.startDatetime)}
            </span>
          </span>
        }
        title={event.name}
        scale="small"
        sub={
          <span className={css({ display: { base: "none", lg: "inline" } })}>
            本日 {formatTime(event.startDatetime)} 開演 ・ {event.venue}
          </span>
        }
      />
      <InviteBody
        asideWidth={420}
        aside={
          <>
            <Ticket raised>
              <div
                className={css({
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: "2.5",
                  px: "4",
                  pt: "18px",
                  pb: "3",
                  textAlign: "center",
                })}
              >
                <QrCode path={qrPath} size={220} alt="入場用の QR コード" />
                <span className={css({ fontWeight: "bold", fontSize: "base" })}>
                  {partyLabel(invitation)}
                </span>
                <span className={css({ fontSize: "13px", color: "ink2" })}>
                  受付のスタッフにこのコードをお見せください
                </span>
              </div>
              <TicketCut />
              <ul
                aria-label="受付の記録"
                className={css({
                  display: "flex",
                  flexDirection: "column",
                  gap: "2",
                  px: "4",
                  pt: "3",
                  pb: "3.5",
                })}
              >
                {partyMembers(invitation).map((m) => (
                  <li
                    key={m.key}
                    className={css({
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "3",
                    })}
                  >
                    <span
                      className={css({ minW: "0", overflowWrap: "anywhere" })}
                    >
                      {m.name}
                      {m.isSelf && "（本人）"}
                    </span>
                    {m.checkedIn ? (
                      <InviteTab>
                        {m.checkedInAt
                          ? `${formatEpochTime(m.checkedInAt)} 受付済み`
                          : "受付済み"}
                      </InviteTab>
                    ) : (
                      <InviteTab tone="mute">まだ</InviteTab>
                    )}
                  </li>
                ))}
              </ul>
            </Ticket>
            <p
              className={css({
                textAlign: "center",
                color: "ink2",
                fontSize: "xs",
              })}
            >
              読み取りにくいときは画面を明るくしてください
            </p>
            {payment}
            <p className={css({ color: "ink2", fontSize: "xs" })}>
              {canPayAtReception &&
                "受付で決済用の QR を読んで支払うこともできます。"}
              回答の変更期間は終わりました。
            </p>
          </>
        }
        main={
          event.showProgram && programs.length > 0 ? (
            <div className={css({ display: { base: "none", lg: "block" } })}>
              <ProgramSection programs={programs} art={false} />
            </div>
          ) : undefined
        }
      />
    </>
  );
}
