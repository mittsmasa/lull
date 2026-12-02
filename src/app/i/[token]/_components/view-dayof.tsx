import { QrCode } from "@/app/_components/qr-code";
import { Ticket, TicketCut } from "@/components/lull/ticket";
import { formatEpochTime, formatInviteDate, formatTime } from "@/lib/format";
import type { GuestPaymentState } from "@/lib/invitation-view";
import type { InvitationForResponse } from "@/lib/queries/invitations";
import type { ProgramWithPerformers } from "@/lib/queries/programs";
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
          <span className="flex items-center justify-between gap-3 lg:justify-start">
            <InviteTab tone="card">Tonight</InviteTab>
            <span>
              {formatInviteDate(event.startDatetime, "short")} ・{" "}
              <span className="hidden lg:inline">START </span>
              {formatTime(event.startDatetime)}
            </span>
          </span>
        }
        title={event.name}
        scale="small"
        sub={
          <span className="hidden lg:inline">
            本日 {formatTime(event.startDatetime)} 開演 ・ {event.venue}
          </span>
        }
      />
      <InviteBody
        asideWidth={420}
        aside={
          <>
            <Ticket raised>
              <div className="flex flex-col items-center gap-2.5 px-4 pt-[18px] pb-3 text-center">
                <QrCode path={qrPath} size={220} alt="入場用の QR コード" />
                <span className="font-bold text-base">
                  {partyLabel(invitation)}
                </span>
                <span className="text-[13px] text-ink2">
                  受付のスタッフにこのコードをお見せください
                </span>
              </div>
              <TicketCut />
              <ul
                aria-label="受付の記録"
                className="flex flex-col gap-2 px-4 pt-3 pb-3.5"
              >
                {partyMembers(invitation).map((m) => (
                  <li
                    key={m.key}
                    className="flex items-center justify-between gap-3"
                  >
                    <span className="min-w-0 [overflow-wrap:anywhere]">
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
            <p className="text-center text-ink2 text-xs">
              読み取りにくいときは画面を明るくしてください
            </p>
            {payment}
            <p className="text-ink2 text-xs">
              {canPayAtReception &&
                "受付で決済用の QR を読んで支払うこともできます。"}
              回答の変更期間は終わりました。
            </p>
          </>
        }
        main={
          event.showProgram && programs.length > 0 ? (
            <div className="hidden lg:block">
              <ProgramSection programs={programs} art={false} />
            </div>
          ) : undefined
        }
      />
    </>
  );
}
