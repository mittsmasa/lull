"use client";

import Link from "next/link";
import { useSelectedLayoutSegments } from "next/navigation";
import { toast } from "sonner";
import { AccountMenu } from "@/app/(main)/_components/account-menu";
import { signOutAndReload } from "@/app/(main)/_components/sign-out";
import { ANCHOR, NAV_BACK, SWAP } from "@/components/lull/transitions";
import { Badge } from "@/components/ui/badge";
import { eventPath, eventTabOfSegment } from "@/lib/event-routes";
import {
  EVENT_TABS,
  type EventTab,
  eventTabLabels,
  selectEventTabState,
  statusLabels,
  statusVariants,
} from "@/lib/event-status";
import { formatMonthDayDot } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { EventNavData } from "./event-nav-data";

/**
 * いま開いている画面（/events/:id 直下のセグメント）。ホームは null。
 * 部品は (app) 以下の layout に置くため、route group（"(tabbed)"）を飛ばして最初のセグメントを取る
 */
function useEventSegment(): string | null {
  const segments = (useSelectedLayoutSegments() ?? []).filter(
    (s) => !s.startsWith("(") && !s.startsWith("__"),
  );
  return segments[0] ?? null;
}

// ============================================================
// サイドバー（PC）
// ============================================================

const sideItem =
  "flex min-h-10 items-center justify-between gap-2 rounded-md px-3 py-2.5 text-ink2 text-sm transition-colors hover:text-ink";

export function SideNav({ nav }: { nav: EventNavData }) {
  const segment = useEventSegment();
  const active = eventTabOfSegment(segment);
  const showCounts = nav.status === "draft" || nav.status === "published";
  const countOf: Partial<Record<EventTab, number>> = {
    program: nav.counts.program,
    performers: nav.counts.performers,
    invitations: nav.counts.invitations,
  };

  return (
    <nav
      aria-label="発表会のメニュー"
      style={{ viewTransitionName: ANCHOR.sideNav }}
      className="flex min-h-full flex-col gap-0.5 px-3 py-5"
    >
      <div className="flex flex-col gap-1 px-2.5 pt-1 pb-4">
        <Link
          href="/events"
          transitionTypes={[NAV_BACK]}
          className="w-fit font-cond text-[22px] text-wine tracking-[0.04em]"
        >
          Lull
        </Link>
        <p className="font-bold leading-snug [overflow-wrap:anywhere]">
          {nav.name}
        </p>
        <p className="text-ink2 text-xs">
          <span className="font-num">
            {formatMonthDayDot(nav.startDatetime)}
          </span>
          {" ・ "}
          {nav.role === "organizer" ? "主催" : "出演"}
        </p>
        <div className="mt-1 flex">
          <Badge variant={statusVariants[nav.status]}>
            {statusLabels[nav.status]}
          </Badge>
        </div>
      </div>

      {EVENT_TABS.map((tab) => {
        const state = selectEventTabState(tab, nav.status);
        const label = eventTabLabels[tab];
        if (state.kind === "locked") {
          return (
            <button
              key={tab}
              type="button"
              aria-disabled="true"
              title={state.reason}
              onClick={() => toast(state.reason)}
              className={cn(
                sideItem,
                "cursor-default text-mute hover:text-mute",
              )}
            >
              {label}
              <span className="text-xs">{state.hint}</span>
            </button>
          );
        }
        const count = countOf[tab];
        return (
          <Link
            key={tab}
            href={eventPath(nav.eventId, tab)}
            // 受付は 1 日 100 回以上使う全画面なので動かさない
            transitionTypes={tab === "reception" ? undefined : [SWAP]}
            aria-current={active === tab ? "page" : undefined}
            className={cn(
              sideItem,
              active === tab && "bg-ticket font-bold text-wine hover:text-wine",
            )}
          >
            {label}
            {state.note ? (
              <Badge variant={nav.status === "ongoing" ? "yes" : "ghost"}>
                {state.note}
              </Badge>
            ) : (
              showCounts &&
              count !== undefined && (
                <span className="font-num text-ink2 text-xs">{count}</span>
              )
            )}
          </Link>
        );
      })}

      <div className="mt-auto flex flex-col gap-0.5 pt-6">
        {nav.role === "organizer" && (
          <Link
            href={eventPath(nav.eventId, "settings")}
            aria-current={segment === "settings" ? "page" : undefined}
            className={cn(
              sideItem,
              segment === "settings" &&
                "bg-ticket font-bold text-wine hover:text-wine",
            )}
          >
            設定
          </Link>
        )}
        <Link href="/events" transitionTypes={[NAV_BACK]} className={sideItem}>
          イベント一覧へ
        </Link>
        <button
          type="button"
          onClick={() => void signOutAndReload()}
          className={cn(sideItem, "text-left")}
        >
          ログアウト
        </button>
      </div>
    </nav>
  );
}

export function SideNavFallback() {
  return (
    <div className="flex flex-col gap-3 px-5 py-6" aria-hidden="true">
      <span className="font-cond text-[22px] text-wine">Lull</span>
      <span className="h-4 w-3/4 animate-pulse rounded bg-rule motion-reduce:animate-none" />
      <span className="h-3 w-1/2 animate-pulse rounded bg-rule motion-reduce:animate-none" />
    </div>
  );
}

// ============================================================
// 上部バー（モバイル）
// ============================================================

export function TopBar({ nav }: { nav: EventNavData }) {
  const segment = useEventSegment();
  const isOrganizer = nav.role === "organizer";
  const settingsHref = eventPath(nav.eventId, "settings");
  // ホームの右上に「設定」（M3）。開催中は編集できないため出さない（M3-ongoing）
  const showSettings =
    isOrganizer && segment === null && nav.status !== "ongoing";

  return (
    <header
      style={{ viewTransitionName: ANCHOR.topBar }}
      className="flex min-h-14 items-center gap-2.5 py-2 pr-2 pl-[18px]"
    >
      <p className="line-clamp-2 flex-1 font-bold text-[15px] leading-snug [overflow-wrap:anywhere]">
        {nav.name}
      </p>
      {showSettings && (
        <Link
          href={settingsHref}
          className="flex-none text-[13px] text-ink underline underline-offset-[3px]"
        >
          設定
        </Link>
      )}
      <AccountMenu
        links={[
          {
            href: "/events",
            label: "イベント一覧へ",
            transitionTypes: [NAV_BACK],
          },
          ...(isOrganizer ? [{ href: settingsHref, label: "設定" }] : []),
        ]}
      />
    </header>
  );
}

export function TopBarFallback() {
  return (
    <div className="flex min-h-14 items-center px-[18px]" aria-hidden="true">
      <span className="h-4 w-2/3 animate-pulse rounded bg-rule motion-reduce:animate-none" />
    </div>
  );
}

// ============================================================
// 下部タブ（モバイル）
// ============================================================

const tabItem =
  "flex flex-col items-center justify-center gap-[3px] text-[11px] text-ink2";

function TabMark({ on }: { on: boolean }) {
  return (
    <i
      aria-hidden="true"
      className={cn("block h-1 w-[22px] rounded-sm", on && "bg-wine")}
    />
  );
}

export function TabBar({ nav }: { nav: EventNavData }) {
  const active = eventTabOfSegment(useEventSegment());
  return (
    <nav
      aria-label="発表会のタブ"
      data-event-tabbar=""
      style={{ viewTransitionName: ANCHOR.tabBar }}
      className="fixed inset-x-0 bottom-0 z-40 grid h-[calc(68px+env(safe-area-inset-bottom))] grid-cols-5 border-rule border-t bg-paper pb-[env(safe-area-inset-bottom)]"
    >
      {EVENT_TABS.map((tab) => {
        const state = selectEventTabState(tab, nav.status);
        const label = eventTabLabels[tab];
        if (state.kind === "locked") {
          return (
            <button
              key={tab}
              type="button"
              aria-disabled="true"
              aria-label={`${label}（${state.reason}）`}
              onClick={() => toast(state.reason)}
              className={cn(tabItem, "text-mute")}
            >
              <TabMark on={false} />
              {label}
            </button>
          );
        }
        const on = active === tab;
        return (
          <Link
            key={tab}
            href={eventPath(nav.eventId, tab)}
            // 受付は 1 日 100 回以上使う全画面なので動かさない
            transitionTypes={tab === "reception" ? undefined : [SWAP]}
            aria-current={on ? "page" : undefined}
            className={cn(tabItem, on && "font-bold text-wine")}
          >
            <TabMark on={on} />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

export function TabBarFallback() {
  return (
    <div
      aria-hidden="true"
      data-event-tabbar=""
      className="fixed inset-x-0 bottom-0 z-40 grid h-[calc(68px+env(safe-area-inset-bottom))] grid-cols-5 border-rule border-t bg-paper pb-[env(safe-area-inset-bottom)]"
    >
      {EVENT_TABS.map((tab) => (
        <span key={tab} className={cn(tabItem, "text-mute")}>
          <TabMark on={false} />
          {eventTabLabels[tab]}
        </span>
      ))}
    </div>
  );
}
