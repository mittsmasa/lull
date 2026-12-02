import Link from "next/link";
import { QrCode } from "@/app/_components/qr-code";
import { Ticket, TicketCut, TicketField } from "@/components/lull/ticket";
import { formatDateDotPadded, formatMonthDayDot } from "@/lib/format";
import type { InvitationForResponse } from "@/lib/queries/invitations";
import type { ProgramWithPerformers } from "@/lib/queries/programs";
import { cn } from "@/lib/utils";
import { EventDetailsWide, openStartLabel } from "./event-details";
import { admitCount, answerSummary, partyLabel } from "./guest-party";
import {
  dottedTop,
  InviteBand,
  InviteBody,
  inviteLinkClass,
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
      <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 px-4 py-3.5">
        <TicketField variant="pass" label="Guest" className="col-span-2">
          <span className="font-bold text-[15px] lg:text-base">
            {partyLabel(invitation)}
          </span>
        </TicketField>
        <TicketField variant="pass" label="Date">
          <span className="font-num text-sm">
            {formatMonthDayDot(event.startDatetime)}
          </span>
        </TicketField>
        <TicketField variant="pass" label="Open / Start">
          <span className="font-num text-sm">{openStartLabel(event)}</span>
        </TicketField>
        <TicketField variant="pass" label="Place" className="col-span-2">
          <span className="text-[13px]">{event.venue}</span>
        </TicketField>
      </div>
      <TicketCut />
      <div className="flex items-center gap-3.5 px-4 py-3.5">
        <QrCode path={qrPath} size={92} alt="入場用の QR コード" />
        <span className="flex flex-col gap-1">
          <span className="font-cond text-[26px] text-wine lg:text-[28px]">
            Admit {admitCount(invitation)}
          </span>
          <span className="text-xs leading-[1.6]">
            当日、受付でお見せください。
            <span className="hidden lg:inline">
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
      className={cn(
        dottedTop,
        "flex flex-col gap-1.5 lg:gap-2 lg:rounded-lg lg:border-0 lg:bg-ticket lg:p-[18px]",
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="your-answer-title" className="font-bold">
          あなたの回答
        </h2>
        {answerHref && (
          <Link href={answerHref} scroll={false} className={inviteLinkClass}>
            変更する
          </Link>
        )}
      </div>
      <p className="text-[13px] text-ink2">{answerSummary(invitation)}</p>
      {invitation.guestEmail && (
        <p className="hidden text-ink2 text-xs lg:block">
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
