import {
  formatDateDot,
  formatDateDotPadded,
  formatDateJa,
  formatEpochTime,
  formatYenJa,
} from "@/lib/format";
import type { GuestPaymentState } from "@/lib/invitation-view";
import type { InvitationForResponse } from "@/lib/queries/invitations";
import type { ProgramWithPerformers } from "@/lib/queries/programs";
import { cn } from "@/lib/utils";
import { partyMembers } from "./guest-party";
import { dottedTop, InviteBand, InviteBody, InviteTab } from "./invite-parts";
import { PassToggle } from "./pass-toggle";
import { ProgramSection } from "./program-section";

const recordBox =
  "flex flex-col gap-2.5 lg:rounded-lg lg:border-0 lg:bg-ticket lg:p-[18px]";

/** 領収。受領の履歴は持たないので、合計 1 行で出す（※履歴は後続のスキーマ変更で） */
function Receipt({ paymentState }: { paymentState: GuestPaymentState }) {
  if (paymentState.kind === "none") return null;
  return (
    <section
      aria-labelledby="receipt-title"
      className={cn(dottedTop, recordBox)}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="receipt-title" className="font-bold">
          領収
        </h2>
        {paymentState.kind === "due" ? (
          <InviteTab>未払い {formatYenJa(paymentState.due)}</InviteTab>
        ) : (
          <InviteTab tone="line">
            受領済み {formatYenJa(paymentState.paidAmount)}
          </InviteTab>
        )}
      </div>
      {paymentState.paidAmount > 0 && (
        <div className="flex justify-between gap-3 text-ink2 text-xs">
          {/* 受領日・方法は初回の 1 件しか残らないため、合計だけを出す */}
          <span>受領の合計</span>
          <span className="font-num">
            {formatYenJa(paymentState.paidAmount)}
          </span>
        </div>
      )}
      {paymentState.kind === "due" && (
        <p className="text-ink2 text-xs">
          お支払いについては、招待者・主催者にお問い合わせください。
        </p>
      )}
      {paymentState.kind === "refund" && (
        <p className="text-ink2 text-xs">
          ご請求は {formatYenJa(paymentState.billingTotal)}{" "}
          です。お返しについては、招待者・主催者にお問い合わせください。
        </p>
      )}
    </section>
  );
}

/** G1 終演後（終了 × 出席）。あとから見返す記録 */
export function MemoryView({
  invitation,
  programs,
  qrPath,
  paymentState,
}: {
  invitation: InvitationForResponse;
  programs: ProgramWithPerformers[];
  qrPath: string;
  paymentState: GuestPaymentState;
}) {
  const { event } = invitation;
  return (
    <>
      <InviteBand
        height="short"
        eyebrow={`${formatDateDotPadded(event.startDatetime)} ・ CLOSED`}
        title="Thank you"
        scale="small"
        sub={`ご来場ありがとうございました ・ ${event.name}`}
      />
      <InviteBody
        lift={false}
        mainFirstOnMobile
        asideWidth={380}
        aside={
          <>
            <section
              aria-labelledby="record-title"
              className={cn(dottedTop, recordBox)}
            >
              <h2 id="record-title" className="font-bold">
                あなたの記録
              </h2>
              <ul className="flex flex-col gap-2">
                {partyMembers(invitation).map((m) => (
                  <li
                    key={m.key}
                    className="flex items-center justify-between gap-3"
                  >
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      {m.name}
                      {m.isSelf && "（本人）"}
                    </span>
                    <span className="shrink-0 font-num text-ink2 text-xs">
                      {[
                        m.checkedIn
                          ? m.checkedInAt
                            ? `${formatEpochTime(m.checkedInAt)} 受付`
                            : "受付済み"
                          : "受付の記録なし",
                        m.afterParty ? "懇親会" : null,
                      ]
                        .filter(Boolean)
                        .join(" ・ ")}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
            <Receipt paymentState={paymentState} />
            <PassToggle qrPath={qrPath} />
          </>
        }
        main={
          event.showProgram && programs.length > 0 ? (
            <ProgramSection
              programs={programs}
              art={false}
              caption={`${formatDateDot(event.startDatetime).replace(/ \w+$/, "")} ・ ${event.venue}`}
            />
          ) : (
            <p className="text-[13px] text-ink2">
              {formatDateJa(event.startDatetime)} ・ {event.venue}
            </p>
          )
        }
      />
    </>
  );
}
