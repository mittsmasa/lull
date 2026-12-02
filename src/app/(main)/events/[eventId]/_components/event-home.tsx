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
  type InvitationStatus,
  type MemberRole,
  VALID_TRANSITIONS,
} from "@/db/schema";
import {
  buildDraftChecklist,
  type NextAction,
  selectNextAction,
} from "@/lib/event-home";
import { statusLabels } from "@/lib/event-status";
import {
  formatAmount,
  formatEpochMonthDay,
  formatEpochTime,
} from "@/lib/format";
import type { EventStats } from "@/lib/queries/events";
import { cn } from "@/lib/utils";
import { StageTransitionButton } from "./stage-transition";

export type HomeEvent = {
  id: string;
  name: string;
  status: EventStatus;
  startDatetime: string;
  venue: string;
  totalSeats: number;
  attendanceFee: number;
  afterPartyEnabled: boolean;
  afterPartyFee: number;
  showProgram: boolean;
};

/** PC の「最近の回答」1 行 */
export type RecentReply = {
  id: string;
  /** 回答者の名前（無ければ宛名なし） */
  name: string | null;
  companionCount: number;
  status: InvitationStatus;
  /** 懇親会の人数（本人を含む） */
  afterPartyCount: number;
  inviterDisplayName: string;
  respondedAt: number;
};

type Props = {
  event: HomeEvent;
  role: MemberRole;
  stats: EventStats;
  recentReplies: RecentReply[];
  /** 集計した時刻（epoch ms）。開催中の「18:51 時点」 */
  fetchedAt: number;
};

const eyebrow = "font-cond text-[15px] text-wine tracking-[0.04em]";
/** 作業面（.la-surface）。PC は本文が券の地なので紙の地にする */
const surface = "flex flex-col rounded-[10px] bg-ticket p-4 md:bg-paper";
const num = "font-num text-[26px] font-medium leading-tight";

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
    stats,
  });

  return (
    <div className="flex flex-col gap-3 pb-6 md:gap-[18px] md:px-8 md:py-6">
      <h1 className="sr-only">{event.name}</h1>

      <div className="flex flex-col gap-3 px-[18px] md:px-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <StageBand status={event.status} />
          {transitions.length > 0 && (
            <div className="hidden items-center gap-2.5 md:flex">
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
            <Button asChild size="lg" className="w-full md:hidden">
              <Link href={next.link.href}>{next.link.label}</Link>
            </Button>
            <NextActionCard next={next} className="hidden md:flex" />
          </>
        ) : (
          <NextActionCard next={next} />
        )}

        {event.status !== "draft" && transitions.length > 0 && (
          <div className="flex flex-col gap-2.5 md:hidden">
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

      <div className="flex flex-col gap-2.5 px-[18px] md:gap-[18px] md:px-0">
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
      className="flex flex-wrap items-center gap-1 text-xs md:text-[13px]"
    >
      {EVENT_STATUSES.map((stage, index) => (
        <li key={stage} className="flex items-center gap-1">
          {index > 0 && (
            <i aria-hidden="true" className="block h-px w-2.5 bg-line" />
          )}
          <span
            aria-current={index === current ? "step" : undefined}
            className={cn(
              "rounded-full px-2.5 py-[3px] text-ink2",
              index > current && "shadow-[inset_0_0_0_1px_var(--l-rule)]",
              index === current && "bg-wine font-bold text-ticket",
            )}
          >
            {index < current && (
              <>
                <span aria-hidden="true" className="text-wine">
                  ✓{" "}
                </span>
                <span className="sr-only">済み: </span>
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
  className,
}: {
  next: NextAction;
  className?: string;
}) {
  return (
    <section
      aria-label={next.heading}
      className={cn(
        "flex items-center justify-between gap-3 rounded-[10px] bg-ticket px-3.5 py-3 md:bg-paper md:px-5 md:py-4",
        className,
      )}
    >
      <div className="flex min-w-0 flex-col text-[13px] text-ink2">
        <span>{next.heading}</span>
        <span className="font-bold text-[15px] text-ink md:text-lg">
          {next.title}
        </span>
        {next.detail && <span className="hidden md:block">{next.detail}</span>}
      </div>
      {next.link && (
        <Button
          asChild
          variant={next.link.tone === "primary" ? "default" : "outline"}
          className="h-9 flex-none px-3 text-[13px] md:h-11 md:px-[18px] md:text-sm"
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
  const items = buildDraftChecklist({ eventId: event.id, event, stats });
  const doneCount = items.filter((i) => i.done).length;

  return (
    <>
      <div className="flex items-center justify-between pt-1">
        <h2 className={cn(eyebrow, "md:text-lg")}>Before publishing</h2>
        <span className="font-num text-ink2 text-xs">
          {doneCount} / {items.length}
          <span className="sr-only"> 済み</span>
        </span>
      </div>

      {/* モバイル: 行ごとにリンク */}
      <ul className="flex flex-col rounded-[10px] bg-ticket px-3.5 py-1 md:hidden">
        {items.map((item) => (
          <li key={item.key} className="border-rule border-b last:border-b-0">
            <Link
              href={item.link.href}
              className="flex min-h-12 items-center justify-between gap-2.5 py-2.5"
            >
              <span className="flex items-center gap-2.5">
                <CheckMark done={item.done} />
                {item.label}
              </span>
              {item.flag ? (
                <Badge variant="wait">{item.flag}</Badge>
              ) : (
                <span className="truncate text-ink2 text-xs">
                  {item.shortSummary}
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>

      {/* PC: 表 */}
      <table className="hidden w-full border-collapse text-[13px] md:table">
        <caption className="sr-only">公開までに整えること</caption>
        <tbody>
          {items.map((item) => (
            <tr key={item.key} className="border-rule border-b">
              <td className="w-11 py-[11px] pr-2">
                <CheckMark done={item.done} />
              </td>
              <td className="whitespace-nowrap px-2 py-[11px]">{item.label}</td>
              <td className="px-2 py-[11px] text-ink2">
                {item.summary}
                {item.flag && (
                  <Badge variant="wait" className="ml-2 align-middle">
                    {item.flag}
                  </Badge>
                )}
              </td>
              <td className="px-2 py-[11px] text-right">
                <Link
                  href={item.link.href}
                  className="whitespace-nowrap text-ink underline underline-offset-[3px]"
                >
                  {item.link.label}
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {canPublish && (
        <div className="flex flex-col gap-2.5 md:hidden">
          <StageTransitionButton
            eventId={event.id}
            from="draft"
            to="published"
            block
          />
          <p className="text-ink2 text-xs">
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
      className={cn(
        "inline-flex size-7 flex-none items-center justify-center rounded-md text-[15px] text-ticket",
        done ? "bg-wine" : "bg-ticket shadow-[inset_0_0_0_1.5px_var(--l-line)]",
      )}
    >
      {done ? (
        <>
          <span aria-hidden="true">✓</span>
          <span className="sr-only">済み</span>
        </>
      ) : (
        <span className="sr-only">まだ</span>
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
  const invitations = `/events/${event.id}/invitations`;
  const unlimited = event.totalSeats === 0;
  return (
    <>
      <div className="grid gap-2.5 md:grid-cols-3 md:gap-3">
        <Link
          href={invitations}
          className={cn(
            surface,
            "gap-1 hover:shadow-[inset_0_0_0_1.5px_var(--l-line)]",
          )}
        >
          <h2 className={eyebrow}>Guests</h2>
          <span className={num}>
            {stats.expectedAttendees}
            <span className="ml-1 font-sans text-ink2 text-xs">
              名
              <span className="md:hidden">
                {" "}
                ・ {stats.invitationAccepted} 組
              </span>
            </span>
          </span>
          <span className="text-ink2 text-xs">
            <span className="hidden md:inline">
              {stats.invitationAccepted} 組 ・{" "}
            </span>
            未回答 {stats.invitationPending} 組 ・ 欠席{" "}
            {stats.invitationDeclined} 組
          </span>
        </Link>

        <section className={cn(surface, "gap-1.5")}>
          <div className="flex items-center justify-between">
            <h2 className={eyebrow}>Seats</h2>
            {!unlimited && (
              <span className="text-ink2 text-xs md:hidden">
                残り{" "}
                <span className="font-num">
                  {Math.max(0, event.totalSeats - stats.expectedAttendees)}
                </span>
              </span>
            )}
          </div>
          <span className={cn(num, "text-[22px] md:text-[26px]")}>
            {unlimited
              ? `${stats.expectedAttendees}`
              : `${stats.expectedAttendees} / ${event.totalSeats}`}
            {unlimited && (
              <span className="font-sans text-ink2 text-xs"> 名</span>
            )}
          </span>
          {!unlimited && (
            <Meter
              value={stats.expectedAttendees}
              max={event.totalSeats}
              label="座席の埋まり"
            />
          )}
          <span className="text-ink2 text-xs">
            {unlimited ? (
              "座席は無制限"
            ) : (
              <span className="hidden md:inline">
                残り {Math.max(0, event.totalSeats - stats.expectedAttendees)}{" "}
                席
              </span>
            )}
            {event.afterPartyEnabled && (
              <>
                {unlimited ? (
                  " ・ "
                ) : (
                  <span className="hidden md:inline"> ・ </span>
                )}
                懇親会 {stats.afterPartyAttendees} 名
              </>
            )}
          </span>
        </section>

        <MoneyCard event={event} stats={stats} href={invitations} />
      </div>

      <section className="hidden flex-col gap-2 md:flex">
        <h2 className={cn(eyebrow, "text-lg")}>Recent replies</h2>
        {recentReplies.length === 0 ? (
          <p className="text-[13px] text-ink2">
            まだ回答はありません。招待を作ってリンクを送ると、ここに届いた順に並びます。
          </p>
        ) : (
          <table className="w-full border-collapse text-[13px]">
            <caption className="sr-only">最近の回答</caption>
            <tbody>
              {recentReplies.map((reply) => (
                <tr key={reply.id} className="border-rule border-b">
                  <td className="px-2 py-[11px] [overflow-wrap:anywhere]">
                    {reply.name ?? "（宛名なし）"}
                    {reply.companionCount > 0 &&
                      ` ほか ${reply.companionCount} 名`}
                  </td>
                  <td className="px-2 py-[11px]">
                    <Badge variant={reply.status === "accepted" ? "yes" : "no"}>
                      {reply.status === "accepted" ? "出席" : "欠席"}
                    </Badge>
                  </td>
                  <td className="px-2 py-[11px] text-ink2">
                    {reply.afterPartyCount > 0 &&
                      `懇親会 ${reply.afterPartyCount}`}
                  </td>
                  <td className="px-2 py-[11px] text-ink2">
                    招待: {reply.inviterDisplayName}
                  </td>
                  <td className="px-2 py-[11px] text-right font-num text-ink2 text-xs">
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
      className={cn(
        surface,
        "gap-1 hover:shadow-[inset_0_0_0_1.5px_var(--l-line)]",
      )}
    >
      <h2 className={eyebrow}>Money</h2>
      {free && money.refundPendingCount === 0 ? (
        <span className="text-[13px] text-ink2">料金は設定されていません</span>
      ) : (
        <>
          <span className="font-num text-lg md:hidden">
            {formatAmount(money.paidTotal)} / {formatAmount(money.billingTotal)}{" "}
            円
          </span>
          <span className={cn(num, "hidden md:block")}>
            {formatAmount(money.paidTotal)}
            <span className="ml-1 font-sans text-ink2 text-xs">円</span>
          </span>
          <span className="hidden text-ink2 text-xs md:block">
            請求 {formatAmount(money.billingTotal)} 円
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
    return <span className="text-ink2 text-xs">未払いはありません</span>;
  }
  return (
    <span className="flex flex-wrap gap-1.5">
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
    <div className="grid gap-2.5 md:grid-cols-3 md:gap-3">
      <section className={cn(surface, "gap-1.5")}>
        <div className="flex items-center justify-between gap-2">
          <h2 className={eyebrow}>Arrived</h2>
          <RefreshNow fetchedAt={fetchedAt} className="md:hidden" />
        </div>
        <span className={num}>
          {stats.totalAttendees} / {stats.expectedAttendees}
          <span className="font-sans text-ink2 text-xs md:hidden"> 名</span>
        </span>
        <Meter
          value={stats.totalAttendees}
          max={stats.expectedAttendees}
          label="来場の進み具合"
        />
        <RefreshNow fetchedAt={fetchedAt} className="hidden md:flex" />
      </section>

      <section className={cn(surface, "hidden gap-1 md:flex")}>
        <h2 className={eyebrow}>Not yet</h2>
        <span className={num}>
          {notYet} <span className="font-sans text-ink2 text-xs">名</span>
        </span>
        <span className="text-ink2 text-xs">
          {stats.notArrivedGroupCount} 組
        </span>
      </section>

      <section className={cn(surface, "gap-1")}>
        <h2 className={eyebrow}>Collect at desk</h2>
        <span className="flex flex-wrap items-center justify-between gap-2 md:flex-col md:items-start md:gap-1">
          <span className={cn(num, "text-lg md:text-[26px]")}>
            {formatAmount(stats.money.dueTotal)}
            <span className="ml-1 font-sans text-ink2 text-xs md:text-xs">
              円
            </span>
          </span>
          {stats.money.unpaidCount > 0 && (
            <Badge variant="wait">未払い {stats.money.unpaidCount} 組</Badge>
          )}
        </span>
        <span className="text-ink2 text-xs md:hidden">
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
  className,
}: {
  fetchedAt: number;
  className?: string;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  return (
    <span
      className={cn("flex items-center gap-1.5 text-ink2 text-xs", className)}
    >
      <span>
        <span className="font-num">{formatEpochTime(fetchedAt)}</span> 時点
      </span>
      <button
        type="button"
        onClick={() => startTransition(() => router.refresh())}
        disabled={isPending}
        aria-busy={isPending}
        className="text-ink underline underline-offset-[3px] disabled:opacity-60"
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
  const reception = `/events/${event.id}/reception`;
  return (
    <div className="grid gap-2.5 md:grid-cols-3 md:gap-3">
      <section className={cn(surface, "gap-1")}>
        <h2 className={eyebrow}>Arrived</h2>
        <span className={num}>
          {stats.totalAttendees} / {stats.expectedAttendees}
          <span className="font-sans text-ink2 text-xs md:hidden"> 名</span>
        </span>
        <Link
          href={reception}
          className="self-start text-[13px] text-ink underline underline-offset-[3px]"
        >
          来場を後から記録
        </Link>
      </section>

      {/* モバイル: 受領と返金待ちを 1 枚に */}
      <section className={cn(surface, "gap-1 md:hidden")}>
        <h2 className={eyebrow}>Money</h2>
        <span className="font-num text-lg">
          {formatAmount(money.paidTotal)} / {formatAmount(money.billingTotal)}{" "}
          円
        </span>
        {money.unpaidCount > 0 && (
          <Badge variant="wait">未払い {money.unpaidCount} 組</Badge>
        )}
        {money.refundPendingCount > 0 && (
          <>
            <Badge variant="alert">
              返金待ち {money.refundPendingCount} 組{" "}
              {formatAmount(money.refundPendingAmount)}円
            </Badge>
            <span className="text-ink2 text-xs">
              欠席者に残った入金。集計には含めない
            </span>
          </>
        )}
      </section>

      <section className={cn(surface, "hidden gap-1 md:flex")}>
        <h2 className={eyebrow}>Received</h2>
        <span className={num}>
          {formatAmount(money.paidTotal)}
          <span className="ml-1 font-sans text-ink2 text-xs">円</span>
        </span>
        <span className="text-ink2 text-xs">
          請求 {formatAmount(money.billingTotal)} 円
        </span>
        {money.unpaidCount > 0 && (
          <Badge variant="wait">未払い {money.unpaidCount} 組</Badge>
        )}
      </section>

      <section className={cn(surface, "hidden gap-1 md:flex")}>
        <h2 className={eyebrow}>Refund pending</h2>
        <span className={num}>
          {money.refundPendingCount}
          <span className="ml-1 font-sans text-ink2 text-xs">組</span>
        </span>
        {money.refundPendingCount > 0 ? (
          <Badge variant="alert">
            {formatAmount(money.refundPendingAmount)}円 ・ 欠席者
          </Badge>
        ) : (
          <span className="text-ink2 text-xs">返金待ちはありません</span>
        )}
      </section>
    </div>
  );
}
