import Link from "next/link";
import { Ticket, TicketCut } from "@/components/lull/ticket";
import { Button } from "@/components/ui/button";
import { formatMonthDayDot, formatTime } from "@/lib/format";
import type { GuestSummaryVerdict } from "@/lib/guest-summary";
import { css } from "@/styled-system/css";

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
      className={css({ display: "flex", flexDirection: "column", gap: "2.5" })}
    >
      <div
        className={css({
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "2",
        })}
      >
        <p className={css({ fontSize: "13px", color: "ink2" })}>
          この端末で開いた招待状
        </p>
        <div className={css({ my: "-2.5", mr: "-3", display: "flex" })}>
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
          className={css({
            display: "flex",
            flexDirection: "column",
            gap: "1",
            px: "4",
            py: "3.5",
          })}
          aria-busy={summary.state === "loading"}
        >
          <span
            className={css({
              alignSelf: "flex-start",
              bg: "wine",
              px: "2",
              textStyle: "num",
              fontSize: "10px",
              color: "ticket",
              textTransform: "uppercase",
              lineHeight: "1.25rem",
              letterSpacing: "0.08em",
            })}
          >
            Invitation
          </span>
          {summary.state === "loaded" ? (
            <>
              <h2
                id="guest-card-title"
                className={css({ fontWeight: "bold", fontSize: "base" })}
              >
                {summary.eventName}
              </h2>
              {summary.startDatetime && (
                <p
                  className={css({
                    textStyle: "num",
                    color: "ink2",
                    fontSize: "xs",
                  })}
                >
                  {formatMonthDayDot(summary.startDatetime)} ・{" "}
                  {formatTime(summary.startDatetime)}
                </p>
              )}
            </>
          ) : summary.state === "loading" ? (
            <>
              {/* 見出しの読み上げは保ち、見た目は 2 行ぶんの帯にする */}
              <h2 id="guest-card-title" className={css({ srOnly: true })}>
                受け取った招待状
              </h2>
              <span
                aria-hidden="true"
                className={css({
                  my: "0.5",
                  display: "block",
                  h: "5",
                  w: "75%",
                  borderRadius: "sm",
                  bg: "rule/60",
                  _motionSafe: {
                    animation: "pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite",
                  },
                })}
              />
              <span
                aria-hidden="true"
                className={css({
                  display: "block",
                  h: "3.5",
                  w: "28",
                  borderRadius: "sm",
                  bg: "rule/60",
                  _motionSafe: {
                    animation: "pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite",
                  },
                })}
              />
            </>
          ) : (
            <h2
              id="guest-card-title"
              className={css({ fontWeight: "bold", fontSize: "base" })}
            >
              受け取った招待状
            </h2>
          )}
        </div>
        <TicketCut />
        <div className={css({ px: "4", py: "3.5" })}>
          <Button asChild size="tall" width="full">
            <Link href={`/i/${token}`}>招待状を開く</Link>
          </Button>
        </div>
      </Ticket>
    </section>
  );
}
