import "server-only";

import { notFound } from "next/navigation";
import { cache } from "react";
import type { EventStatus, MemberRole } from "@/db/schema";
import {
  getEventDetail,
  getEventMembership,
  getEventStats,
} from "@/lib/queries/events";
import { countInvitationsIssuedBy } from "@/lib/queries/invitations";
import { requireSessionForRender } from "@/lib/session";

/** イベントの layout（上部バー・下部タブ・サイドバー）が描くもの */
export type EventNavData = {
  eventId: string;
  name: string;
  status: EventStatus;
  startDatetime: string;
  role: MemberRole;
  /**
   * サイドバーの件数。出演者は主催者を含む。招待は無効化を含み、
   * 主催者は全件、出演者は自分が発行した分（M7 で見える範囲と同じ）
   */
  counts: { program: number; performers: number; invitations: number };
};

/**
 * layout の 3 か所（サイドバー・上部バー・下部タブ）から呼ばれるため React cache でまとめる。
 * メンバーでなければ 404（ページ側の検査と同じ）。
 */
export const loadEventNav = cache(
  async (eventId: string): Promise<EventNavData> => {
    const session = await requireSessionForRender();
    const member = await getEventMembership(eventId, session.user.id);
    if (!member) notFound();
    const [event, stats, ownInvitations] = await Promise.all([
      getEventDetail(eventId),
      getEventStats(eventId),
      member.role === "organizer"
        ? Promise.resolve(null)
        : countInvitationsIssuedBy(eventId, member.id),
    ]);
    if (!event) notFound();
    return {
      eventId,
      name: event.name,
      status: event.status,
      startDatetime: event.startDatetime,
      role: member.role,
      counts: {
        program: stats.programCount,
        performers: stats.memberCount,
        invitations: ownInvitations ?? stats.invitationIssuedCount,
      },
    };
  },
);
