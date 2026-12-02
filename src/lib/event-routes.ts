import { EVENT_TABS, type EventTab } from "@/lib/event-status";

/** イベントの中の画面。タブ（ホーム・プログラム・出演者・招待・受付）と設定 */
export type EventPage = EventTab | "settings";

/** 画面ごとの /events/:id 直下のセグメント。ホームはセグメントが無い */
const SEGMENTS: Record<EventPage, string | null> = {
  home: null,
  program: "program",
  performers: "performers",
  invitations: "invitations",
  reception: "reception",
  settings: "settings",
};

/**
 * イベントの中の画面の URL。page を省くとホーム。
 * query は絞り込みなど（"filter=unpaid"）。先頭の "?" は付けない
 */
export function eventPath(
  eventId: string,
  page: EventPage = "home",
  query?: string,
): string {
  const segment = SEGMENTS[page];
  const path =
    segment === null ? `/events/${eventId}` : `/events/${eventId}/${segment}`;
  return query ? `${path}?${query}` : path;
}

/**
 * /events/:id 直下のセグメントから、開いているタブを引く（eventPath の逆）。
 * セグメントが無ければホーム。設定やタブでない画面なら null
 */
export function eventTabOfSegment(segment: string | null): EventTab | null {
  return EVENT_TABS.find((tab) => SEGMENTS[tab] === segment) ?? null;
}
