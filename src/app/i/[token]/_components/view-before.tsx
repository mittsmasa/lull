import Link from "next/link";
import { Notice } from "@/components/lull/notice";
import { Button } from "@/components/ui/button";
import { formatDateDot, formatTime } from "@/lib/format";
import type { InvitationForResponse } from "@/lib/queries/invitations";
import type { ProgramWithPerformers } from "@/lib/queries/programs";
import { css } from "@/styled-system/css";
import { EventDetailsWide, EventRows, FeeRows } from "./event-details";
import { InviteBand, InviteBody, InvitePanel, InviteTab } from "./invite-parts";
import { ProgramSection } from "./program-section";

type BeforeProps = {
  invitation: InvitationForResponse;
  programs: ProgramWithPerformers[];
  /** 残席。無制限なら null */
  remainingSeats: number | null;
  /** 回答シートを開く URL（?answer） */
  answerHref: string;
  stripeEnabled: boolean;
};

/** 回答前・満席・欠席の帯: 招待者からの招待状であることを先に言う */
export function InviterBand({
  invitation,
}: {
  invitation: InvitationForResponse;
}) {
  const { event } = invitation;
  return (
    <InviteBand
      eyebrow={`${invitation.inviterDisplayName}さんからの招待状`}
      title={event.name}
      sub={`${formatDateDot(event.startDatetime)} ・ 開演 ${formatTime(event.startDatetime)}`}
    />
  );
}

/** 会費の補足（PC の「お支払いについて」）。会費も案内文も無ければ出さない */
function PaymentGuide({
  event,
  stripeEnabled,
}: {
  event: InvitationForResponse["event"];
  stripeEnabled: boolean;
}) {
  const hasFee =
    event.attendanceFee > 0 ||
    (event.afterPartyEnabled && event.afterPartyFee > 0);
  if (!hasFee && !event.paymentNote) return null;
  return (
    <Notice tone="info" title="お支払いについて">
      {event.paymentNote && <p>{event.paymentNote}</p>}
      {hasFee && (
        <p>
          {stripeEnabled
            ? "出席の回答後、この招待状からカードで支払えます。"
            : "会費は当日、受付でお支払いください。"}
        </p>
      )}
    </Notice>
  );
}

/** G1 回答前（公開中・開催中 × 未回答） */
export function BeforeView({
  invitation,
  programs,
  remainingSeats,
  answerHref,
  stripeEnabled,
}: BeforeProps) {
  const { event } = invitation;
  const changeNote =
    event.status === "ongoing"
      ? "同伴者は 4 名まで。開催中のため、回答のあとは変えられません。"
      : "同伴者は 4 名まで。公開期間中は何度でも回答を変えられます。";
  return (
    <>
      <InviterBand invitation={invitation} />
      <InviteBody
        aside={
          <>
            <InvitePanel raised aria-labelledby="answer-panel-title">
              <div
                className={css({
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "3",
                })}
              >
                <h2
                  id="answer-panel-title"
                  className={css({
                    fontWeight: "bold",
                    fontSize: { base: "17px", lg: "lg" },
                  })}
                >
                  出欠を教えてください
                </h2>
                {remainingSeats !== null && (
                  <InviteTab tone="line">残り {remainingSeats} 席</InviteTab>
                )}
              </div>
              <div className={css({ display: { lg: "none" } })}>
                <EventRows event={event} />
              </div>
              <FeeRows event={event} />
              <Button asChild size="tall" width="full">
                <Link href={answerHref} scroll={false}>
                  出欠を回答する
                </Link>
              </Button>
              <p className={css({ color: "ink2", fontSize: "xs" })}>
                {changeNote}
              </p>
            </InvitePanel>
            <PaymentGuide event={event} stripeEnabled={stripeEnabled} />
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

/** G1 満席（未回答 × 残席 0）。出席の入口を閉じ、欠席の連絡だけ受ける */
export function FullView({
  invitation,
  programs,
  declineHref,
}: {
  invitation: InvitationForResponse;
  programs: ProgramWithPerformers[];
  /** 欠席を選んだ状態で回答シートを開く URL（?answer=decline） */
  declineHref: string;
}) {
  const { event } = invitation;
  return (
    <>
      <InviterBand invitation={invitation} />
      <InviteBody
        aside={
          <>
            <InvitePanel raised aria-labelledby="full-panel-title">
              <div
                className={css({
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "3",
                })}
              >
                <h2
                  id="full-panel-title"
                  className={css({ fontWeight: "bold", fontSize: "17px" })}
                >
                  満席になりました
                </h2>
                <InviteTab>残り 0 席</InviteTab>
              </div>
              <p className={css({ fontSize: "13px", color: "ink2" })}>
                いまは出席の回答を受け付けていません。席が空くと、この招待状から回答できるようになります。
              </p>
              <Button asChild size="tall" variant="outline" width="full">
                <Link href={declineHref} scroll={false}>
                  欠席を伝える
                </Link>
              </Button>
            </InvitePanel>
            <div className={css({ display: { lg: "none" } })}>
              <EventRows event={event} />
            </div>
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
