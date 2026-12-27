import Link from "next/link";
import { Notice } from "@/components/lull/notice";
import { Button } from "@/components/ui/button";
import { formatEpochMonthDayJa, formatYenJa } from "@/lib/format";
import { type GuestPaymentState, isSeatFull } from "@/lib/invitation-view";
import type { InvitationForResponse } from "@/lib/queries/invitations";
import type { ProgramWithPerformers } from "@/lib/queries/programs";
import { css } from "@/styled-system/css";
import { EventDetailsWide } from "./event-details";
import { selfName } from "./guest-party";
import { InviteBody, InvitePanel, InviteTab } from "./invite-parts";
import { ProgramSection } from "./program-section";
import { InviterBand } from "./view-before";

/** G1 欠席（公開中・開催中 × 欠席） */
export function DeclinedView({
  invitation,
  programs,
  remainingSeats,
  answerHref,
  paymentState,
}: {
  invitation: InvitationForResponse;
  programs: ProgramWithPerformers[];
  remainingSeats: number | null;
  /** 出席を選んだ状態で回答シートを開く URL。変更できないときは null */
  answerHref: string | null;
  paymentState: GuestPaymentState;
}) {
  const { event } = invitation;
  const isFull = isSeatFull(remainingSeats);
  return (
    <>
      <InviterBand invitation={invitation} />
      <InviteBody
        aside={
          <>
            <InvitePanel raised aria-labelledby="declined-title">
              <div
                className={css({
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "3",
                })}
              >
                <h2
                  id="declined-title"
                  className={css({
                    fontWeight: "bold",
                    fontSize: { base: "17px", lg: "lg" },
                  })}
                >
                  欠席で承りました
                </h2>
                <InviteTab tone="mute">欠席</InviteTab>
              </div>
              <p className={css({ fontSize: "13px", color: "ink2" })}>
                {selfName(invitation)} さん
                {invitation.respondedAt &&
                  ` ・ ${formatEpochMonthDayJa(invitation.respondedAt)}に回答`}
              </p>
              {!answerHref ? (
                <p className={css({ color: "ink2", fontSize: "xs" })}>
                  回答の変更期間は終わりました。
                </p>
              ) : isFull ? (
                <p className={css({ color: "ink2", fontSize: "xs" })}>
                  いまは満席のため、出席には変えられません。席が空くと、この招待状から変えられます。
                </p>
              ) : (
                <>
                  <Button asChild size="tall" variant="outline" width="full">
                    <Link href={answerHref} scroll={false}>
                      出席に変更する
                    </Link>
                  </Button>
                  <p className={css({ color: "ink2", fontSize: "xs" })}>
                    公開期間中は回答を変えられます
                    {remainingSeats !== null && `（残り ${remainingSeats} 席）`}
                    。
                  </p>
                </>
              )}
            </InvitePanel>
            {paymentState.kind === "refund" && (
              <Notice
                tone="info"
                title={`${formatYenJa(paymentState.paidAmount)}を受け取っています`}
              >
                お返しについては、招待者・主催者にお問い合わせください。
              </Notice>
            )}
          </>
        }
        main={
          <>
            <EventDetailsWide event={event} />
            {event.showProgram && <ProgramSection programs={programs} />}
          </>
        }
      />
    </>
  );
}
