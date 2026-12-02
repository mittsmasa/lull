import "server-only";

import { notFound } from "next/navigation";
import type { EventStatus, MemberRole } from "@/db/schema";
import { formatEventWideSummary } from "@/lib/invitation-admin";
import type { FeeSettings } from "@/lib/payment";
import { getEventMembership, getEventStats } from "@/lib/queries/events";
import {
  getEventForInvitationManagement,
  getInvitationsByEventId,
  type InvitationItem,
} from "@/lib/queries/invitations";
import { requireSessionForRender } from "@/lib/session";

export type InvitationsScreen = {
  eventId: string;
  status: EventStatus;
  role: MemberRole;
  fees: FeeSettings;
  /** 主催者は全員の招待、出演者は自分が発行した招待だけ */
  rows: InvitationItem[];
  /** 発表会全体の 1 行の集計（全員に見せる） */
  summary: string;
  userId: string;
};

/**
 * M7 と M8 が共有する読み込み。見られる範囲（主催者は全件、出演者は自分の発行分）は
 * ここで絞り、ほかの出演者の招待はクライアントへ渡さない（K5）
 */
export async function loadInvitationsScreen(
  eventId: string,
): Promise<InvitationsScreen> {
  const session = await requireSessionForRender();
  const membership = await getEventMembership(eventId, session.user.id);
  if (!membership) notFound();

  const event = await getEventForInvitationManagement(eventId);
  if (!event) notFound();

  const [all, stats] = await Promise.all([
    getInvitationsByEventId(eventId),
    getEventStats(eventId),
  ]);
  const rows =
    membership.role === "organizer"
      ? all
      : all.filter((invitation) => invitation.memberId === membership.id);

  return {
    eventId,
    status: event.status,
    role: membership.role,
    fees: {
      attendanceFee: event.attendanceFee,
      afterPartyEnabled: event.afterPartyEnabled,
      afterPartyFee: event.afterPartyFee,
    },
    rows,
    summary: formatEventWideSummary({
      attendees: stats.expectedAttendees,
      totalSeats: event.totalSeats,
      pendingGroups: stats.invitationPending,
      declinedGroups: stats.invitationDeclined,
    }),
    userId: session.user.id,
  };
}
