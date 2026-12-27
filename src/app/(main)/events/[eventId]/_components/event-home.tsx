"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Meter } from "@/components/lull/meter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  EVENT_STATUSES,
  type EventStatus,
  type MemberRole,
  VALID_TRANSITIONS,
} from "@/db/schema";
import {
  type NextAction,
  type RecentReply,
  selectDraftChecklist,
  selectNextAction,
} from "@/lib/event-home";
import { eventPath } from "@/lib/event-routes";
import { statusLabels } from "@/lib/event-status";
import {
  formatEpochMonthDay,
  formatEpochTime,
  formatYenNumber,
} from "@/lib/format";
import type { EventStats } from "@/lib/queries/events";
import { css } from "@/styled-system/css";
import type { SystemStyleObject } from "@/styled-system/types";
import { StageTransitionButton } from "./stage-transition";

export type HomeEvent = {
  id: string;
  name: string;
  status: EventStatus;
  startDatetime: string;
  venue: string;
  totalSeats: number | null;
  attendanceFee: number;
  afterPartyEnabled: boolean;
  afterPartyFee: number;
  showProgram: boolean;
};

/** PC の「最近の回答」1 行 */
type Props = {
  event: HomeEvent;
  role: MemberRole;
  stats: EventStats;
  recentReplies: RecentReply[];
  /** 集計した時刻（epoch ms）。開催中の「18:51 時点」 */
  fetchedAt: number;
};

const eyebrow = css.raw({
  textStyle: "cond",
  fontSize: { base: "15px" },
  color: "wine",
  letterSpacing: "0.04em",
});
/** 作業面（.la-surface）。PC は本文が券の地なので紙の地にする */
const surface = css.raw({
  display: { base: "flex" },
  flexDirection: "column",
  borderRadius: "10px",
  bg: { base: "ticket", md: "paper" },
  p: "4",
});
const num = css.raw({
  textStyle: "num",
  fontSize: "26px",
  fontWeight: "medium",
  lineHeight: "1.25",
});

/**
 * M3 ホーム。上に段階の帯と「次にやること」、下に段階ごとの中身を出す。
 * 段階を進めるボタンは主催者だけ。PC は帯の右、モバイルは「次にやること」の下（K9）。
 * 下書きの「公開する」はデザインどおりチェックリストの下に置く。
 */
export function EventHome({
  event,
  role,
  stats,
  recentReplies,
  fetchedAt,
}: Props) {
  const isOrganizer = role === "organizer";
  const transitions = isOrganizer ? VALID_TRANSITIONS[event.status] : [];
  const next = selectNextAction({
    eventId: event.id,
    status: event.status,
    role,
    stats,
  });

  return (
    <div
      className={css({
        display: "flex",
        flexDirection: "column",
        gap: { base: "3", md: "18px" },
        pb: "6",
        px: { md: "8" },
        py: { md: "6" },
      })}
    >
      <h1 className={css({ srOnly: true })}>{event.name}</h1>

      <div
        className={css({
          display: "flex",
          flexDirection: "column",
          gap: "3",
          px: { base: "18px", md: "0" },
        })}
      >
        <div
          className={css({
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "3",
          })}
        >
          <StageBand status={event.status} />
          {transitions.length > 0 && (
            <div
              className={css({
                display: { base: "none", md: "flex" },
                alignItems: "center",
                gap: "2.5",
              })}
            >
              {transitions.map((to) => (
                <StageTransitionButton
                  key={to}
                  eventId={event.id}
                  from={event.status}
                  to={to}
                />
              ))}
            </div>
          )}
        </div>

        {event.status === "ongoing" && next.link ? (
          <>
            {/* 当日はホームから受付へ 1 押しで入れることを最優先にする */}
            <div className={css({ display: { base: "flex", md: "none" } })}>
              <Button asChild size="lg" width="full">
                <Link href={next.link.href}>{next.link.label}</Link>
              </Button>
            </div>
            <NextActionCard
              next={next}
              css={css.raw({ display: { base: "none", md: "flex" } })}
            />
          </>
        ) : (
          <NextActionCard next={next} />
        )}

        {event.status !== "draft" && transitions.length > 0 && (
          <div
            className={css({
              display: { base: "flex", md: "none" },
              flexDirection: "column",
              gap: "2.5",
            })}
          >
            {transitions.map((to) => (
              <StageTransitionButton
                key={to}
                eventId={event.id}
                from={event.status}
                to={to}
                block
              />
            ))}
          </div>
        )}
      </div>

      <div
        className={css({
          display: "flex",
          flexDirection: "column",
          gap: { base: "2.5", md: "18px" },
          px: { base: "18px", md: "0" },
        })}
      >
        {event.status === "draft" && (
          <DraftBody
            event={event}
            stats={stats}
            canPublish={transitions.includes("published")}
          />
        )}
        {event.status === "published" && (
          <PublishedBody
            event={event}
            stats={stats}
            recentReplies={recentReplies}
          />
        )}
        {event.status === "ongoing" && (
          <OngoingBody stats={stats} fetchedAt={fetchedAt} />
        )}
        {event.status === "finished" && (
          <FinishedBody event={event} stats={stats} />
        )}
      </div>
    </div>
  );
}

// ============================================================
// 段階の帯と次にやること
// ============================================================

/** 段階の帯（.la-stage）。済んだ段階は ✓、いまはワインの塗り */
export function StageBand({ status }: { status: EventStatus }) {
  const current = EVENT_STATUSES.indexOf(status);
  return (
    <ol
      aria-label="発表会の段階"
      className={css({
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: "1",
        fontSize: { base: "xs", md: "13px" },
      })}
    >
      {EVENT_STATUSES.map((stage, index) => (
        <li
          key={stage}
          className={css({ display: "flex", alignItems: "center", gap: "1" })}
        >
          {index > 0 && (
            <i
              aria-hidden="true"
              className={css({
                display: "block",
                h: "1px",
                w: "2.5",
                bg: "line",
              })}
            />
          )}
          <span
            aria-current={index === current ? "step" : undefined}
            className={css(
              { borderRadius: "full", px: "2.5", py: "3px", color: "ink2" },
              index > current && { shadow: "inset 0 0 0 1px var(--l-rule)" },
              index === current && {
                bg: "wine",
                fontWeight: "bold",
                color: "ticket",
              },
            )}
          >
            {index < current && (
              <>
                <span aria-hidden="true" className={css({ color: "wine" })}>
                  ✓{" "}
                </span>
                <span className={css({ srOnly: true })}>済み: </span>
              </>
            )}
            {statusLabels[stage]}
          </span>
        </li>
      ))}
    </ol>
  );
}

function NextActionCard({
  next,
  css: cssProp,
}: {
  next: NextAction;
  css?: SystemStyleObject;
}) {
  return (
    <section
      aria-label={next.heading}
      className={css(
        {
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "3",
          borderRadius: "10px",
          bg: { base: "ticket", md: "paper" },
          px: { base: "3.5", md: "5" },
          py: { base: "3", md: "4" },
        },
        cssProp,
      )}
    >
      <div
        className={css({
          display: "flex",
          minW: "0",
          flexDirection: "column",
          fontSize: "13px",
          color: "ink2",
        })}
      >
        <span>{next.heading}</span>
        <span
          className={css({
            fontWeight: "bold",
            fontSize: { base: "15px", md: "lg" },
            color: "ink",
          })}
        >
          {next.title}
        </span>
        {next.detail && (
          <span className={css({ display: { base: "none", md: "block" } })}>
            {next.detail}
          </span>
        )}
      </div>
      {next.link && (
        <Button
          asChild
          variant={next.link.tone === "primary" ? "default" : "outline"}
          size="pageAction"
        >
          <Link href={next.link.href}>{next.link.label}</Link>
        </Button>
      )}
    </section>
  );
}

// ============================================================
// 下書き: 公開までに整えること
// ============================================================

function DraftBody({
  event,
  stats,
  canPublish,
}: {
  event: HomeEvent;
  stats: EventStats;
  canPublish: boolean;
}) {
  const items = selectDraftChecklist({ eventId: event.id, event, stats });
  const doneCount = items.filter((i) => i.done).length;

  return (
    <>
      <div
        className={css({
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          pt: "1",
        })}
      >
        <h2 className={css(eyebrow, { fontSize: { md: "lg" } })}>
          Before publishing
        </h2>
        <span
          className={css({ textStyle: "num", color: "ink2", fontSize: "xs" })}
        >
          {doneCount} / {items.length}
          <span className={css({ srOnly: true })}> 済み</span>
        </span>
      </div>

      {/* モバイル: 行ごとにリンク */}
      <ul
        className={css({
          display: { base: "flex", md: "none" },
          flexDirection: "column",
          borderRadius: "10px",
          bg: "ticket",
          px: "3.5",
          py: "1",
        })}
      >
        {items.map((item) => (
          <li
            key={item.key}
            className={css({
              borderColor: "rule",
              borderBottomWidth: "1px",
              _last: { borderBottomWidth: "0" },
            })}
          >
            <Link
              href={item.link.href}
              className={css({
                display: "flex",
                minH: "12",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "2.5",
                py: "2.5",
              })}
            >
              <span
                className={css({
                  display: "flex",
                  alignItems: "center",
                  gap: "2.5",
                })}
              >
                <CheckMark done={item.done} />
                {item.label}
              </span>
              <span
                className={css({
                  truncate: true,
                  color: "ink2",
                  fontSize: "xs",
                })}
              >
                {item.shortSummary}
              </span>
            </Link>
          </li>
        ))}
      </ul>

      {/* PC: 表 */}
      <table
        className={css({
          display: { base: "none", md: "table" },
          w: "full",
          borderCollapse: "collapse",
          fontSize: "13px",
        })}
      >
        <caption className={css({ srOnly: true })}>
          公開までに整えること
        </caption>
        <tbody>
          {items.map((item) => (
            <tr
              key={item.key}
              className={css({ borderColor: "rule", borderBottomWidth: "1px" })}
            >
              <td className={css({ w: "11", py: "11px", pr: "2" })}>
                <CheckMark done={item.done} />
              </td>
              <td
                className={css({ whiteSpace: "nowrap", px: "2", py: "11px" })}
              >
                {item.label}
              </td>
              <td className={css({ px: "2", py: "11px", color: "ink2" })}>
                {item.summary}
              </td>
              <td className={css({ px: "2", py: "11px", textAlign: "right" })}>
                <Link
                  href={item.link.href}
                  className={css({
                    whiteSpace: "nowrap",
                    color: "ink",
                    textDecorationLine: "underline",
                    textUnderlineOffset: "3px",
                  })}
                >
                  {item.link.label}
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {canPublish && (
        <div
          className={css({
            display: { base: "flex", md: "none" },
            flexDirection: "column",
            gap: "2.5",
          })}
        >
          <StageTransitionButton
            eventId={event.id}
            from="draft"
            to="published"
            block
          />
          <p className={css({ color: "ink2", fontSize: "xs" })}>
            公開すると、メンバーがゲストの招待を作れるようになります。
          </p>
        </div>
      )}
    </>
  );
}

function CheckMark({ done }: { done: boolean }) {
  return (
    <span
      className={css(
        {
          display: "inline-flex",
          size: "7",
          flex: "none",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: "md",
          fontSize: "15px",
          color: "ticket",
        },
        done
          ? { bg: "wine" }
          : { bg: "ticket", shadow: "inset 0 0 0 1.5px var(--l-line)" },
      )}
    >
      {done ? (
        <>
          <span aria-hidden="true">✓</span>
          <span className={css({ srOnly: true })}>済み</span>
        </>
      ) : (
        <span className={css({ srOnly: true })}>まだ</span>
      )}
    </span>
  );
}

// ============================================================
// 公開中: 何人来るか・席は足りるか・お金は揃っているか
// ============================================================

function PublishedBody({
  event,
  stats,
  recentReplies,
}: {
  event: HomeEvent;
  stats: EventStats;
  recentReplies: RecentReply[];
}) {
  const invitations = eventPath(event.id, "invitations");
  const { totalSeats } = event;
  const unlimited = totalSeats === null;
  return (
    <>
      <div
        className={css({
          display: "grid",
          gap: { base: "2.5", md: "3" },
          gridTemplateColumns: { md: "repeat(3, minmax(0, 1fr))" },
        })}
      >
        <Link
          href={invitations}
          className={css(surface, {
            gap: "1",
            _hover: { shadow: "inset 0 0 0 1.5px var(--l-line)" },
          })}
        >
          <h2 className={css(eyebrow)}>Guests</h2>
          <span className={css(num)}>
            {stats.expectedAttendees}
            <span
              className={css({
                ml: "1",
                fontFamily: "sans",
                color: "ink2",
                fontSize: "xs",
              })}
            >
              名
              <span className={css({ display: { md: "none" } })}>
                {" "}
                ・ {stats.invitationAccepted} 組
              </span>
            </span>
          </span>
          <span className={css({ color: "ink2", fontSize: "xs" })}>
            <span className={css({ display: { base: "none", md: "inline" } })}>
              {stats.invitationAccepted} 組 ・{" "}
            </span>
            未回答 {stats.invitationPending} 組 ・ 欠席{" "}
            {stats.invitationDeclined} 組
          </span>
        </Link>

        <section className={css(surface, { gap: "1.5" })}>
          <div
            className={css({
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
            })}
          >
            <h2 className={css(eyebrow)}>Seats</h2>
            {!unlimited && (
              <span
                className={css({
                  color: "ink2",
                  fontSize: "xs",
                  display: { md: "none" },
                })}
              >
                残り{" "}
                <span className={css({ textStyle: "num" })}>
                  {Math.max(0, totalSeats - stats.expectedAttendees)}
                </span>
              </span>
            )}
          </div>
          <span
            className={css(num, {
              fontSize: { base: "22px", md: "26px" },
              lineHeight: "1.5",
            })}
          >
            {unlimited
              ? `${stats.expectedAttendees}`
              : `${stats.expectedAttendees} / ${totalSeats}`}
            {unlimited && (
              <span
                className={css({
                  fontFamily: "sans",
                  color: "ink2",
                  fontSize: "xs",
                })}
              >
                {" "}
                名
              </span>
            )}
          </span>
          {!unlimited && (
            <Meter
              value={stats.expectedAttendees}
              max={totalSeats}
              label="座席の埋まり"
            />
          )}
          <span className={css({ color: "ink2", fontSize: "xs" })}>
            {unlimited ? (
              "座席は無制限"
            ) : (
              <span
                className={css({ display: { base: "none", md: "inline" } })}
              >
                残り {Math.max(0, totalSeats - stats.expectedAttendees)} 席
              </span>
            )}
            {event.afterPartyEnabled && (
              <>
                {unlimited ? (
                  " ・ "
                ) : (
                  <span
                    className={css({ display: { base: "none", md: "inline" } })}
                  >
                    {" "}
                    ・{" "}
                  </span>
                )}
                懇親会 {stats.afterPartyAttendees} 名
              </>
            )}
          </span>
        </section>

        <MoneyCard event={event} stats={stats} href={invitations} />
      </div>

      <section
        className={css({
          display: { base: "none", md: "flex" },
          flexDirection: "column",
          gap: "2",
        })}
      >
        <h2 className={css(eyebrow, { fontSize: "lg" })}>Recent replies</h2>
        {recentReplies.length === 0 ? (
          <p className={css({ fontSize: "13px", color: "ink2" })}>
            まだ回答はありません。招待を作ってリンクを送ると、ここに届いた順に並びます。
          </p>
        ) : (
          <table
            className={css({
              w: "full",
              borderCollapse: "collapse",
              fontSize: "13px",
            })}
          >
            <caption className={css({ srOnly: true })}>最近の回答</caption>
            <tbody>
              {recentReplies.map((reply) => (
                <tr
                  key={reply.id}
                  className={css({
                    borderColor: "rule",
                    borderBottomWidth: "1px",
                  })}
                >
                  <td
                    className={css({
                      px: "2",
                      py: "11px",
                      overflowWrap: "anywhere",
                    })}
                  >
                    {reply.name ?? "（宛名なし）"}
                    {reply.companionCount > 0 &&
                      ` ほか ${reply.companionCount} 名`}
                  </td>
                  <td className={css({ px: "2", py: "11px" })}>
                    <Badge variant={reply.status === "accepted" ? "yes" : "no"}>
                      {reply.status === "accepted" ? "出席" : "欠席"}
                    </Badge>
                  </td>
                  <td className={css({ px: "2", py: "11px", color: "ink2" })}>
                    {reply.afterPartyCount > 0 &&
                      `懇親会 ${reply.afterPartyCount}`}
                  </td>
                  <td className={css({ px: "2", py: "11px", color: "ink2" })}>
                    招待: {reply.inviterDisplayName}
                  </td>
                  <td
                    className={css({
                      px: "2",
                      py: "11px",
                      textAlign: "right",
                      textStyle: "num",
                      color: "ink2",
                      fontSize: "xs",
                    })}
                  >
                    {formatEpochMonthDay(reply.respondedAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}

function MoneyCard({
  event,
  stats,
  href,
}: {
  event: HomeEvent;
  stats: EventStats;
  href: string;
}) {
  const { money } = stats;
  const free = event.attendanceFee === 0 && !event.afterPartyEnabled;
  return (
    <Link
      href={href}
      className={css(surface, {
        gap: "1",
        _hover: { shadow: "inset 0 0 0 1.5px var(--l-line)" },
      })}
    >
      <h2 className={css(eyebrow)}>Money</h2>
      {free && money.refundPendingCount === 0 ? (
        <span className={css({ fontSize: "13px", color: "ink2" })}>
          料金は設定されていません
        </span>
      ) : (
        <>
          <span
            className={css({
              textStyle: "num",
              fontSize: "lg",
              display: { md: "none" },
            })}
          >
            {formatYenNumber(money.paidTotal)} /{" "}
            {formatYenNumber(money.billingTotal)} 円
          </span>
          <span
            className={css(num, { display: { base: "none", md: "block" } })}
          >
            {formatYenNumber(money.paidTotal)}
            <span
              className={css({
                ml: "1",
                fontFamily: "sans",
                color: "ink2",
                fontSize: "xs",
              })}
            >
              円
            </span>
          </span>
          <span
            className={css({
              display: { base: "none", md: "block" },
              color: "ink2",
              fontSize: "xs",
            })}
          >
            請求 {formatYenNumber(money.billingTotal)} 円
          </span>
          <MoneyFlags
            unpaid={money.unpaidCount}
            refund={money.refundPendingCount}
          />
        </>
      )}
    </Link>
  );
}

function MoneyFlags({ unpaid, refund }: { unpaid: number; refund: number }) {
  if (unpaid === 0 && refund === 0) {
    return (
      <span className={css({ color: "ink2", fontSize: "xs" })}>
        未払いはありません
      </span>
    );
  }
  return (
    <span className={css({ display: "flex", flexWrap: "wrap", gap: "1.5" })}>
      {unpaid > 0 && <Badge variant="wait">未払い {unpaid} 組</Badge>}
      {refund > 0 && <Badge variant="alert">返金待ち {refund}</Badge>}
    </span>
  );
}

// ============================================================
// 開催中: 来場の進み具合と受付で受け取るお金
// ============================================================

function OngoingBody({
  stats,
  fetchedAt,
}: {
  stats: EventStats;
  fetchedAt: number;
}) {
  const notYet = Math.max(0, stats.expectedAttendees - stats.totalAttendees);
  return (
    <div
      className={css({
        display: "grid",
        gap: { base: "2.5", md: "3" },
        gridTemplateColumns: { md: "repeat(3, minmax(0, 1fr))" },
      })}
    >
      <section className={css(surface, { gap: "1.5" })}>
        <div
          className={css({
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "2",
          })}
        >
          <h2 className={css(eyebrow)}>Arrived</h2>
          <RefreshNow
            fetchedAt={fetchedAt}
            css={css.raw({ display: { md: "none" } })}
          />
        </div>
        <span className={css(num)}>
          {stats.totalAttendees} / {stats.expectedAttendees}
          <span
            className={css({
              fontFamily: "sans",
              color: "ink2",
              fontSize: "xs",
              display: { md: "none" },
            })}
          >
            {" "}
            名
          </span>
        </span>
        <Meter
          value={stats.totalAttendees}
          max={stats.expectedAttendees}
          label="来場の進み具合"
        />
        <RefreshNow
          fetchedAt={fetchedAt}
          css={css.raw({ display: { base: "none", md: "flex" } })}
        />
      </section>

      <section
        className={css(surface, {
          display: { base: "none", md: "flex" },
          gap: "1",
        })}
      >
        <h2 className={css(eyebrow)}>Not yet</h2>
        <span className={css(num)}>
          {notYet}{" "}
          <span
            className={css({
              fontFamily: "sans",
              color: "ink2",
              fontSize: "xs",
            })}
          >
            名
          </span>
        </span>
        <span className={css({ color: "ink2", fontSize: "xs" })}>
          {stats.notArrivedGroupCount} 組
        </span>
      </section>

      <section className={css(surface, { gap: "1" })}>
        <h2 className={css(eyebrow)}>Collect at desk</h2>
        <span
          className={css({
            display: "flex",
            flexWrap: "wrap",
            alignItems: { base: "center", md: "flex-start" },
            justifyContent: "space-between",
            gap: { base: "2", md: "1" },
            flexDirection: { md: "column" },
          })}
        >
          <span
            className={css(num, {
              fontSize: { base: "lg", md: "26px" },
              lineHeight: "var(--leading-lg)",
            })}
          >
            {formatYenNumber(stats.money.dueTotal)}
            <span
              className={css({
                ml: "1",
                fontFamily: "sans",
                color: "ink2",
                fontSize: { base: "xs", md: "xs" },
              })}
            >
              円
            </span>
          </span>
          {stats.money.unpaidCount > 0 && (
            <Badge variant="wait">未払い {stats.money.unpaidCount} 組</Badge>
          )}
        </span>
        <span
          className={css({
            color: "ink2",
            fontSize: "xs",
            display: { md: "none" },
          })}
        >
          {stats.money.dueTotal > 0
            ? "決済 QR か電子決済で受領を記録します"
            : "受付で受け取るお金はありません"}
        </span>
      </section>
    </div>
  );
}

/**
 * 「18:51 時点 最新にする」。ほかの端末の記録は自動で反映されないため、
 * 集計した時刻と再取得の操作を出す
 */
function RefreshNow({
  fetchedAt,
  css: cssProp,
}: {
  fetchedAt: number;
  css?: SystemStyleObject;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  return (
    <span
      className={css(
        {
          display: { base: "flex" },
          alignItems: "center",
          gap: "1.5",
          color: "ink2",
          fontSize: "xs",
        },
        cssProp,
      )}
    >
      <span>
        <span className={css({ textStyle: "num" })}>
          {formatEpochTime(fetchedAt)}
        </span>{" "}
        時点
      </span>
      <button
        type="button"
        onClick={() => startTransition(() => router.refresh())}
        disabled={isPending}
        aria-busy={isPending}
        className={css({
          color: "ink",
          textDecorationLine: "underline",
          textUnderlineOffset: "3px",
          _disabled: { opacity: "0.6" },
        })}
      >
        {isPending ? "更新しています…" : "最新にする"}
      </button>
    </span>
  );
}

// ============================================================
// 終了: 来場漏れとお金の後始末
// ============================================================

function FinishedBody({
  event,
  stats,
}: {
  event: HomeEvent;
  stats: EventStats;
}) {
  const { money } = stats;
  const reception = eventPath(event.id, "reception");
  return (
    <div
      className={css({
        display: "grid",
        gap: { base: "2.5", md: "3" },
        gridTemplateColumns: { md: "repeat(3, minmax(0, 1fr))" },
      })}
    >
      <section className={css(surface, { gap: "1" })}>
        <h2 className={css(eyebrow)}>Arrived</h2>
        <span className={css(num)}>
          {stats.totalAttendees} / {stats.expectedAttendees}
          <span
            className={css({
              fontFamily: "sans",
              color: "ink2",
              fontSize: "xs",
              display: { md: "none" },
            })}
          >
            {" "}
            名
          </span>
        </span>
        <Link
          href={reception}
          className={css({
            alignSelf: "flex-start",
            fontSize: "13px",
            color: "ink",
            textDecorationLine: "underline",
            textUnderlineOffset: "3px",
          })}
        >
          来場を後から記録
        </Link>
      </section>

      {/* モバイル: 受領と返金待ちを 1 枚に */}
      <section className={css(surface, { gap: "1", display: { md: "none" } })}>
        <h2 className={css(eyebrow)}>Money</h2>
        <span className={css({ textStyle: "num", fontSize: "lg" })}>
          {formatYenNumber(money.paidTotal)} /{" "}
          {formatYenNumber(money.billingTotal)} 円
        </span>
        {money.unpaidCount > 0 && (
          <Badge variant="wait">未払い {money.unpaidCount} 組</Badge>
        )}
        {money.refundPendingCount > 0 && (
          <>
            <Badge variant="alert">
              返金待ち {money.refundPendingCount} 組{" "}
              {formatYenNumber(money.refundPendingAmount)}円
            </Badge>
            <span className={css({ color: "ink2", fontSize: "xs" })}>
              出席していない招待に残った入金。集計には含めない
            </span>
          </>
        )}
      </section>

      <section
        className={css(surface, {
          display: { base: "none", md: "flex" },
          gap: "1",
        })}
      >
        <h2 className={css(eyebrow)}>Received</h2>
        <span className={css(num)}>
          {formatYenNumber(money.paidTotal)}
          <span
            className={css({
              ml: "1",
              fontFamily: "sans",
              color: "ink2",
              fontSize: "xs",
            })}
          >
            円
          </span>
        </span>
        <span className={css({ color: "ink2", fontSize: "xs" })}>
          請求 {formatYenNumber(money.billingTotal)} 円
        </span>
        {money.unpaidCount > 0 && (
          <Badge variant="wait">未払い {money.unpaidCount} 組</Badge>
        )}
      </section>

      <section
        className={css(surface, {
          display: { base: "none", md: "flex" },
          gap: "1",
        })}
      >
        <h2 className={css(eyebrow)}>Refund pending</h2>
        <span className={css(num)}>
          {money.refundPendingCount}
          <span
            className={css({
              ml: "1",
              fontFamily: "sans",
              color: "ink2",
              fontSize: "xs",
            })}
          >
            組
          </span>
        </span>
        {money.refundPendingCount > 0 ? (
          <Badge variant="alert">
            {formatYenNumber(money.refundPendingAmount)}円 ・ 出席していない招待
          </Badge>
        ) : (
          <span className={css({ color: "ink2", fontSize: "xs" })}>
            返金待ちはありません
          </span>
        )}
      </section>
    </div>
  );
}
