import Link from "next/link";
import { Ticket, TicketCut } from "@/components/lull/ticket";
import { Button } from "@/components/ui/button";
import { formatMonthDayDot, formatTime } from "@/lib/format";
import type { GuestSummaryVerdict } from "@/lib/guest-summary";

/** 券に出す要約。forget の判定は券を出さないので含まない */
export type GuestInvitationSummary =
  | { state: "loading" }
  | Exclude<GuestSummaryVerdict, { state: "forget" }>;

/**
 * トップの「この端末で開いた招待状」の券（G5）。
 * 「外す」はこの端末のトップから外すだけで、招待状のリンクはそのまま使える
 */
export function GuestInvitationTicket({
  token,
  summary,
  onDismiss,
}: {
  token: string;
  summary: GuestInvitationSummary;
  onDismiss: () => void;
}) {
  return (
    <section
      aria-labelledby="guest-card-title"
      className="flex flex-col gap-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-[13px] text-ink2">この端末で開いた招待状</p>
        <div className="-my-2.5 -mr-3 flex">
          <Button
            variant="ghost"
            size="touch"
            aria-label="この招待状をトップから外す"
            onClick={onDismiss}
          >
            外す
          </Button>
        </div>
      </div>
      <Ticket tilt raised>
        <div
          className="flex flex-col gap-1 px-4 py-3.5"
          aria-busy={summary.state === "loading"}
        >
          <span className="self-start bg-wine px-2 font-num text-[10px] text-ticket uppercase leading-5 tracking-[0.08em]">
            Invitation
          </span>
          {summary.state === "loaded" ? (
            <>
              <h2 id="guest-card-title" className="font-bold text-base">
                {summary.eventName}
              </h2>
              {summary.startDatetime && (
                <p className="font-num text-ink2 text-xs">
                  {formatMonthDayDot(summary.startDatetime)} ・{" "}
                  {formatTime(summary.startDatetime)}
                </p>
              )}
            </>
          ) : summary.state === "loading" ? (
            <>
              {/* 見出しの読み上げは保ち、見た目は 2 行ぶんの帯にする */}
              <h2 id="guest-card-title" className="sr-only">
                受け取った招待状
              </h2>
              <span
                aria-hidden="true"
                className="my-0.5 block h-5 w-3/4 rounded bg-rule/60 motion-safe:animate-pulse"
              />
              <span
                aria-hidden="true"
                className="block h-3.5 w-28 rounded bg-rule/60 motion-safe:animate-pulse"
              />
            </>
          ) : (
            <h2 id="guest-card-title" className="font-bold text-base">
              受け取った招待状
            </h2>
          )}
        </div>
        <TicketCut />
        <div className="px-4 py-3.5">
          <Button asChild size="tall" width="full">
            <Link href={`/i/${token}`}>招待状を開く</Link>
          </Button>
        </div>
      </Ticket>
    </section>
  );
}
