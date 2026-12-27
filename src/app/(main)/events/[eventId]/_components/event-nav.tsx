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
import { css } from "@/styled-system/css";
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

const sideItem = css.raw({
  display: "flex",
  minH: "10",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "2",
  borderRadius: "md",
  px: "3",
  py: "2.5",
  color: "ink2",
  fontSize: "sm",
  transition: "colors",
  _hover: { color: "ink" },
});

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
      className={css({
        display: "flex",
        minH: "full",
        flexDirection: "column",
        gap: "0.5",
        px: "3",
        py: "5",
      })}
    >
      <div
        className={css({
          display: "flex",
          flexDirection: "column",
          gap: "1",
          px: "2.5",
          pt: "1",
          pb: "4",
        })}
      >
        <Link
          href="/events"
          transitionTypes={[NAV_BACK]}
          className={css({
            w: "fit-content",
            textStyle: "cond",
            fontSize: "22px",
            color: "wine",
            letterSpacing: "0.04em",
          })}
        >
          Lull
        </Link>
        <p
          className={css({
            fontWeight: "bold",
            lineHeight: "1.375",
            overflowWrap: "anywhere",
          })}
        >
          {nav.name}
        </p>
        <p className={css({ color: "ink2", fontSize: "xs" })}>
          <span className={css({ textStyle: "num" })}>
            {formatMonthDayDot(nav.startDatetime)}
          </span>
          {" ・ "}
          {nav.role === "organizer" ? "主催" : "出演"}
        </p>
        <div className={css({ mt: "1", display: "flex" })}>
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
              className={css(sideItem, {
                cursor: "default",
                color: "mute",
                _hover: { color: "mute" },
              })}
            >
              {label}
              <span className={css({ fontSize: "xs" })}>{state.hint}</span>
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
            className={css(
              sideItem,
              active === tab && {
                bg: "ticket",
                fontWeight: "bold",
                color: "wine",
                _hover: { color: "wine" },
              },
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
                <span
                  className={css({
                    textStyle: "num",
                    color: "ink2",
                    fontSize: "xs",
                  })}
                >
                  {count}
                </span>
              )
            )}
          </Link>
        );
      })}

      <div
        className={css({
          mt: "auto",
          display: "flex",
          flexDirection: "column",
          gap: "0.5",
          pt: "6",
        })}
      >
        {nav.role === "organizer" && (
          <Link
            href={eventPath(nav.eventId, "settings")}
            aria-current={segment === "settings" ? "page" : undefined}
            className={css(
              sideItem,
              segment === "settings" && {
                bg: "ticket",
                fontWeight: "bold",
                color: "wine",
                _hover: { color: "wine" },
              },
            )}
          >
            設定
          </Link>
        )}
        <Link
          href="/events"
          transitionTypes={[NAV_BACK]}
          className={css(sideItem)}
        >
          イベント一覧へ
        </Link>
        <button
          type="button"
          onClick={() => void signOutAndReload()}
          className={css(sideItem, { textAlign: "left" })}
        >
          ログアウト
        </button>
      </div>
    </nav>
  );
}

export function SideNavFallback() {
  return (
    <div
      className={css({
        display: "flex",
        flexDirection: "column",
        gap: "3",
        px: "5",
        py: "6",
      })}
      aria-hidden="true"
    >
      <span
        className={css({ textStyle: "cond", fontSize: "22px", color: "wine" })}
      >
        Lull
      </span>
      <span
        className={css({
          h: "4",
          w: "75%",
          animation: "pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite",
          borderRadius: "sm",
          bg: "rule",
          _motionReduce: { animation: "none" },
        })}
      />
      <span
        className={css({
          h: "3",
          w: "50%",
          animation: "pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite",
          borderRadius: "sm",
          bg: "rule",
          _motionReduce: { animation: "none" },
        })}
      />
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
      className={css({
        display: "flex",
        minH: "14",
        alignItems: "center",
        gap: "2.5",
        py: "2",
        pr: "2",
        pl: "18px",
      })}
    >
      <p
        className={css({
          lineClamp: "2",
          flex: "1",
          fontWeight: "bold",
          fontSize: "15px",
          lineHeight: "1.375",
          overflowWrap: "anywhere",
        })}
      >
        {nav.name}
      </p>
      {showSettings && (
        <Link
          href={settingsHref}
          className={css({
            flex: "none",
            fontSize: "13px",
            color: "ink",
            textDecorationLine: "underline",
            textUnderlineOffset: "3px",
          })}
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
    <div
      className={css({
        display: "flex",
        minH: "14",
        alignItems: "center",
        px: "18px",
      })}
      aria-hidden="true"
    >
      <span
        className={css({
          h: "4",
          w: "66.6667%",
          animation: "pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite",
          borderRadius: "sm",
          bg: "rule",
          _motionReduce: { animation: "none" },
        })}
      />
    </div>
  );
}

// ============================================================
// 下部タブ（モバイル）
// ============================================================

const tabItem = css.raw({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: "3px",
  fontSize: "11px",
  color: "ink2",
});

function TabMark({ on }: { on: boolean }) {
  return (
    <i
      aria-hidden="true"
      className={css(
        { display: "block", h: "1", w: "22px", borderRadius: "sm" },
        on && { bg: "wine" },
      )}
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
      className={css({
        position: "fixed",
        insetX: "0",
        bottom: "0",
        zIndex: "40",
        display: "grid",
        h: "calc(68px + env(safe-area-inset-bottom))",
        gridTemplateColumns: "repeat(5, minmax(0, 1fr))",
        borderColor: "rule",
        borderTopWidth: "1px",
        bg: "paper",
        pb: "env(safe-area-inset-bottom)",
      })}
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
              className={css(tabItem, { color: "mute" })}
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
            className={css(
              tabItem,
              on && { fontWeight: "bold", color: "wine" },
            )}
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
      className={css({
        position: "fixed",
        insetX: "0",
        bottom: "0",
        zIndex: "40",
        display: "grid",
        h: "calc(68px + env(safe-area-inset-bottom))",
        gridTemplateColumns: "repeat(5, minmax(0, 1fr))",
        borderColor: "rule",
        borderTopWidth: "1px",
        bg: "paper",
        pb: "env(safe-area-inset-bottom)",
      })}
    >
      {EVENT_TABS.map((tab) => (
        <span key={tab} className={css(tabItem, { color: "mute" })}>
          <TabMark on={false} />
          {eventTabLabels[tab]}
        </span>
      ))}
    </div>
  );
}
