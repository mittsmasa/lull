import Link from "next/link";
import { QrCode } from "@/app/_components/qr-code";
import { Ticket, TicketCut, TicketField } from "@/components/lull/ticket";
import { formatDateDotPadded, formatMonthDayDot } from "@/lib/format";
import type { InvitationForResponse } from "@/lib/queries/invitations";
import type { ProgramWithPerformers } from "@/lib/queries/programs";
import { css } from "@/styled-system/css";
import { EventDetailsWide, openStartLabel } from "./event-details";
import { admitCount, answerSummary, partyLabel } from "./guest-party";
import {
  dottedTop,
  InviteBand,
  InviteBody,
  inviteLinkStyle,
} from "./invite-parts";
import { ProgramSection } from "./program-section";

/** 出席・当日の帯: 日付を先に、会の名前を大きく */
function DateBand({ invitation }: { invitation: InvitationForResponse }) {
  const { event } = invitation;
  return (
    <InviteBand
      eyebrow={formatDateDotPadded(event.startDatetime)}
      title={event.name}
      sub={`${invitation.inviterDisplayName}さんからの招待状`}
    />
  );
}

/** 入場パス（公開中は傾けた半券、QR は 92px） */
export function AdmissionPass({
  invitation,
  qrPath,
}: {
  invitation: InvitationForResponse;
  qrPath: string;
}) {
  const { event } = invitation;
  return (
    <Ticket tilt raised aria-label="入場パス">
      <div
        className={css({
          display: "grid",
          gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
          gapX: "3",
          gapY: "2.5",
          px: "4",
          py: "3.5",
        })}
      >
        <TicketField
          variant="pass"
          label="Guest"
          css={css.raw({ gridColumn: "span 2 / span 2" })}
        >
          <span
            className={css({
              fontWeight: "bold",
              fontSize: { base: "15px", lg: "base" },
            })}
          >
            {partyLabel(invitation)}
          </span>
        </TicketField>
        <TicketField variant="pass" label="Date">
          <span className={css({ textStyle: "num", fontSize: "sm" })}>
            {formatMonthDayDot(event.startDatetime)}
          </span>
        </TicketField>
        <TicketField variant="pass" label="Open / Start">
          <span className={css({ textStyle: "num", fontSize: "sm" })}>
            {openStartLabel(event)}
          </span>
        </TicketField>
        <TicketField
          variant="pass"
          label="Place"
          css={css.raw({ gridColumn: "span 2 / span 2" })}
        >
          <span className={css({ fontSize: "13px" })}>{event.venue}</span>
        </TicketField>
      </div>
      <TicketCut />
      <div
        className={css({
          display: "flex",
          alignItems: "center",
          gap: "3.5",
          px: "4",
          py: "3.5",
        })}
      >
        <QrCode path={qrPath} size={92} alt="入場用の QR コード" />
        <span
          className={css({
            display: "flex",
            flexDirection: "column",
            gap: "1",
          })}
        >
          <span
            className={css({
              textStyle: "cond",
              fontSize: { base: "26px", lg: "28px" },
              color: "wine",
            })}
          >
            Admit {admitCount(invitation)}
          </span>
          <span className={css({ fontSize: "xs", lineHeight: "1.6" })}>
            当日、受付でお見せください。
            <span className={css({ display: { base: "none", lg: "inline" } })}>
              <br />
              スマホで開いても同じパスです。
            </span>
          </span>
        </span>
      </div>
    </Ticket>
  );
}

/** 「あなたの回答」（人ごとの並び＋変更の入口） */
export function AnswerSummary({
  invitation,
  answerHref,
}: {
  invitation: InvitationForResponse;
  /** 回答シートを開く URL。変更できないときは null */
  answerHref: string | null;
}) {
  return (
    <section
      aria-labelledby="your-answer-title"
      className={css(dottedTop, {
        display: "flex",
        flexDirection: "column",
        gap: { base: "1.5", lg: "2" },
        borderRadius: { lg: "lg" },
        borderWidth: { lg: "0" },
        bg: { lg: "ticket" },
        p: { lg: "18px" },
      })}
    >
      <div
        className={css({
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "3",
        })}
      >
        <h2 id="your-answer-title" className={css({ fontWeight: "bold" })}>
          あなたの回答
        </h2>
        {answerHref && (
          <Link
            href={answerHref}
            scroll={false}
            className={css(inviteLinkStyle)}
          >
            変更する
          </Link>
        )}
      </div>
      <p className={css({ fontSize: "13px", color: "ink2" })}>
        {answerSummary(invitation)}
      </p>
      {invitation.guestEmail && (
        <p
          className={css({
            display: { base: "none", lg: "block" },
            color: "ink2",
            fontSize: "xs",
          })}
        >
          確認メールを {invitation.guestEmail} に送りました。
        </p>
      )}
    </section>
  );
}

/** G1 出席（公開中 × 出席） */
export function AcceptedView({
  invitation,
  programs,
  qrPath,
  answerHref,
  payment,
  paymentFirst = false,
  installLink,
}: {
  invitation: InvitationForResponse;
  programs: ProgramWithPerformers[];
  qrPath: string;
  answerHref: string | null;
  /** お支払い欄（決済の操作を持つので外から渡す） */
  payment?: React.ReactNode;
  /** 決済から戻った直後はお支払い欄を先に出す（G3） */
  paymentFirst?: boolean;
  /** ホーム画面に追加の小さなリンク（モバイルだけ） */
  installLink?: React.ReactNode;
}) {
  const { event } = invitation;
  return (
    <>
      <DateBand invitation={invitation} />
      <InviteBody
        aside={
          <>
            {paymentFirst && payment}
            <AdmissionPass invitation={invitation} qrPath={qrPath} />
            {installLink}
            {!paymentFirst && payment}
            <AnswerSummary invitation={invitation} answerHref={answerHref} />
          </>
        }
        main={
          <>
            <EventDetailsWide event={event} showDate={false} showAfterParty />
            {event.showProgram && (
              <ProgramSection programs={programs} collapsible />
            )}
          </>
        }
      />
    </>
  );
}

export { DateBand };
