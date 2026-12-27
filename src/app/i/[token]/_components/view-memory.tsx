import {
  formatDateDot,
  formatDateDotPadded,
  formatDateJa,
  formatEpochMonthDay,
  formatEpochTime,
  formatYenJa,
} from "@/lib/format";
import type { GuestPaymentState } from "@/lib/invitation-view";
import { PAID_METHOD_LABELS } from "@/lib/payment";
import type { InvitationForResponse } from "@/lib/queries/invitations";
import type { ProgramWithPerformers } from "@/lib/queries/programs";
import { css } from "@/styled-system/css";
import { partyMembers } from "./guest-party";
import { dottedTop, InviteBand, InviteBody, InviteTab } from "./invite-parts";
import { PassToggle } from "./pass-toggle";
import { ProgramSection } from "./program-section";

const recordBox = css.raw({
  display: "flex",
  flexDirection: "column",
  gap: "2.5",
  borderRadius: { lg: "lg" },
  borderWidth: { lg: "0" },
  bg: { lg: "ticket" },
  p: { lg: "18px" },
});

/** 領収。受領を 1 回ずつ（日付・方法・金額）並べ、合計はタブに出す */
function Receipt({ paymentState }: { paymentState: GuestPaymentState }) {
  if (paymentState.kind === "none") return null;
  return (
    <section
      aria-labelledby="receipt-title"
      className={css(dottedTop, recordBox)}
    >
      <div
        className={css({
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "3",
        })}
      >
        <h2 id="receipt-title" className={css({ fontWeight: "bold" })}>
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
      {paymentState.receipts.map((receipt) => (
        <div
          key={receipt.id}
          className={css({
            display: "flex",
            justifyContent: "space-between",
            gap: "3",
            color: "ink2",
            fontSize: "xs",
          })}
        >
          <span>
            {formatEpochMonthDay(receipt.receivedAt)}{" "}
            {PAID_METHOD_LABELS[receipt.method]}
          </span>
          <span className={css({ textStyle: "num" })}>
            {formatYenJa(receipt.amount)}
          </span>
        </div>
      ))}
      {paymentState.kind === "due" && (
        <p className={css({ color: "ink2", fontSize: "xs" })}>
          お支払いについては、招待者・主催者にお問い合わせください。
        </p>
      )}
      {paymentState.kind === "refund" && (
        <p className={css({ color: "ink2", fontSize: "xs" })}>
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
              className={css(dottedTop, recordBox)}
            >
              <h2 id="record-title" className={css({ fontWeight: "bold" })}>
                あなたの記録
              </h2>
              <ul
                className={css({
                  display: "flex",
                  flexDirection: "column",
                  gap: "2",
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
                    <span
                      className={css({
                        flexShrink: "0",
                        textStyle: "num",
                        color: "ink2",
                        fontSize: "xs",
                      })}
                    >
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
            <p className={css({ fontSize: "13px", color: "ink2" })}>
              {formatDateJa(event.startDatetime)} ・ {event.venue}
            </p>
          )
        }
      />
    </>
  );
}
