import "server-only";

import { and, asc, count, desc, eq, isNull, ne, sql } from "drizzle-orm";
import { cache } from "react";
import { db } from "@/db";
import type { EventStatus, MemberRole } from "@/db/schema";
import {
  companions,
  eventMembers,
  events,
  invitations,
  performerInvitations,
  programs,
} from "@/db/schema";
import { type MoneySummary, summarizeMoney } from "@/lib/payment";

export type EventWithRole = {
  id: string;
  name: string;
  venue: string;
  address: string | null;
  startDatetime: string;
  openDatetime: string | null;
  status: EventStatus;
  totalSeats: number;
  currentProgramId: string | null;
  createdAt: number;
  updatedAt: number;
  role: MemberRole;
  /** 演目の数（一覧カードの下書きの数字） */
  programCount: number;
  /** 出席の人数（本人 + 同伴者。無効化済みは除く） */
  attendeeCount: number;
  /** 来場済みの人数（本人 + 同伴者） */
  checkedInCount: number;
};

// 一覧カードに出す段階ごとの数字。イベントごとの相関サブクエリで 1 回の select に収める
const cardFigures = {
  programCount:
    sql<number>`(SELECT count(*) FROM programs p WHERE p.event_id = ${events.id})`.mapWith(
      Number,
    ),
  attendeeCount: sql<number>`(
    (SELECT count(*) FROM invitations i
      WHERE i.event_id = ${events.id} AND i.status = 'accepted' AND i.invalidated_at IS NULL)
    + (SELECT count(*) FROM companions c JOIN invitations i ON c.invitation_id = i.id
      WHERE i.event_id = ${events.id} AND i.status = 'accepted' AND i.invalidated_at IS NULL)
  )`.mapWith(Number),
  checkedInCount: sql<number>`(
    (SELECT count(*) FROM invitations i
      WHERE i.event_id = ${events.id} AND i.status = 'accepted' AND i.invalidated_at IS NULL AND i.checked_in = 1)
    + (SELECT count(*) FROM companions c JOIN invitations i ON c.invitation_id = i.id
      WHERE i.event_id = ${events.id} AND i.status = 'accepted' AND i.invalidated_at IS NULL AND c.checked_in = 1)
  )`.mapWith(Number),
};

/**
 * ユーザーが関わるイベント一覧を取得
 * - 未終了: startDatetime 昇順
 * - finished: startDatetime 降順（末尾にまとめる）
 *
 * 同一リクエスト内で layout とページから重複呼び出しされるため React cache で
 * メモ化している。
 */
export const getEventsByUserId = cache(
  async (userId: string): Promise<EventWithRole[]> => {
    // 未終了イベント（startDatetime 昇順）
    const activeRows = await db
      .select({
        id: events.id,
        name: events.name,
        venue: events.venue,
        address: events.address,
        startDatetime: events.startDatetime,
        openDatetime: events.openDatetime,
        status: events.status,
        totalSeats: events.totalSeats,
        currentProgramId: events.currentProgramId,
        createdAt: events.createdAt,
        updatedAt: events.updatedAt,
        role: eventMembers.role,
        ...cardFigures,
      })
      .from(eventMembers)
      .innerJoin(events, eq(eventMembers.eventId, events.id))
      .where(
        and(eq(eventMembers.userId, userId), ne(events.status, "finished")),
      )
      .orderBy(asc(events.startDatetime));

    // finished イベント（startDatetime 降順）
    const finishedRows = await db
      .select({
        id: events.id,
        name: events.name,
        venue: events.venue,
        address: events.address,
        startDatetime: events.startDatetime,
        openDatetime: events.openDatetime,
        status: events.status,
        totalSeats: events.totalSeats,
        currentProgramId: events.currentProgramId,
        createdAt: events.createdAt,
        updatedAt: events.updatedAt,
        role: eventMembers.role,
        ...cardFigures,
      })
      .from(eventMembers)
      .innerJoin(events, eq(eventMembers.eventId, events.id))
      .where(
        and(eq(eventMembers.userId, userId), eq(events.status, "finished")),
      )
      .orderBy(desc(events.startDatetime));

    return [...activeRows, ...finishedRows];
  },
);

/**
 * イベント詳細を取得
 */
export async function getEventDetail(eventId: string) {
  return db.query.events.findFirst({
    where: eq(events.id, eventId),
  });
}

export type EventStats = {
  programCount: number;
  performerCount: number;
  invitationTotal: number;
  invitationAccepted: number;
  invitationPending: number;
  invitationDeclined: number;
  /** accepted 招待に紐づく同伴者数（無効化済み招待は除外） */
  acceptedCompanions: number;
  /** 出席予定の総人数（accepted 本人 + その同伴者） */
  expectedAttendees: number;
  checkedInGuests: number;
  checkedInCompanions: number;
  totalAttendees: number;
  /** 主催者を含むメンバー数（サイドバーの「出演者」）。performerCount は performer ロールだけ */
  memberCount: number;
  /** 無効化を含む招待の全件（サイドバーの「招待」）。invitationTotal は無効化を除く */
  invitationIssuedCount: number;
  /** 未参加（pending）の出演者招待の数 */
  performerInvitationPendingCount: number;
  /** 予定時刻が未定の演目の数 */
  untimedProgramCount: number;
  /** 懇親会に参加する人数（出席の本人 + 参加する同伴者） */
  afterPartyAttendees: number;
  /** 本人か同伴者のだれかがまだ来場していない出席の組数 */
  notArrivedGroupCount: number;
  /** 請求・受領・未払い・返金待ち（summarizeMoney） */
  money: MoneySummary;
};

/**
 * イベントのホーム（M3）とサイドバーの件数に使う集計。
 * 同一リクエスト内で layout とページから呼ばれるため React cache でメモ化している。
 */
export const getEventStats = cache(async function getEventStats(
  eventId: string,
): Promise<EventStats> {
  const [
    programStats,
    performerStats,
    invitationStats,
    companionStats,
    memberStats,
    issuedStats,
    performerInvitationStats,
    fees,
    guestRows,
  ] = await Promise.all([
    db
      .select({
        total: count(),
        untimed: count(
          sql`CASE WHEN ${programs.scheduledTime} IS NULL THEN 1 END`,
        ),
      })
      .from(programs)
      .where(eq(programs.eventId, eventId))
      .get(),
    db
      .select({ total: count() })
      .from(eventMembers)
      .where(
        and(
          eq(eventMembers.eventId, eventId),
          eq(eventMembers.role, "performer"),
        ),
      )
      .get(),
    db
      .select({
        total: count(),
        accepted: count(
          sql`CASE WHEN ${invitations.status} = 'accepted' THEN 1 END`,
        ),
        pending: count(
          sql`CASE WHEN ${invitations.status} = 'pending' THEN 1 END`,
        ),
        declined: count(
          sql`CASE WHEN ${invitations.status} = 'declined' THEN 1 END`,
        ),
        // チェックインは accepted のみ対象（getCheckInSummary と整合）
        checkedInGuests: count(
          sql`CASE WHEN ${invitations.status} = 'accepted' AND ${invitations.checkedIn} = 1 THEN 1 END`,
        ),
      })
      .from(invitations)
      // 無効化済み招待は管理ハブの分母・回答状況集計から除外（SeatSummaryCard と整合）
      .where(
        and(
          eq(invitations.eventId, eventId),
          isNull(invitations.invalidatedAt),
        ),
      )
      .get(),
    db
      .select({
        total: count(),
        checkedIn: count(sql`CASE WHEN ${companions.checkedIn} = 1 THEN 1 END`),
      })
      .from(companions)
      .innerJoin(invitations, eq(companions.invitationId, invitations.id))
      .where(
        and(
          eq(invitations.eventId, eventId),
          eq(invitations.status, "accepted"),
          isNull(invitations.invalidatedAt),
        ),
      )
      .get(),
    db
      .select({ total: count() })
      .from(eventMembers)
      .where(eq(eventMembers.eventId, eventId))
      .get(),
    db
      .select({ total: count() })
      .from(invitations)
      .where(eq(invitations.eventId, eventId))
      .get(),
    db
      .select({ total: count() })
      .from(performerInvitations)
      .where(
        and(
          eq(performerInvitations.eventId, eventId),
          eq(performerInvitations.status, "pending"),
        ),
      )
      .get(),
    db.query.events.findFirst({
      where: eq(events.id, eventId),
      columns: {
        attendanceFee: true,
        afterPartyEnabled: true,
        afterPartyFee: true,
      },
    }),
    db.query.invitations.findMany({
      where: eq(invitations.eventId, eventId),
      columns: {
        status: true,
        invalidatedAt: true,
        checkedIn: true,
        afterPartyAttendance: true,
        paidAt: true,
        paidMethod: true,
        paidAmount: true,
      },
      with: {
        companions: {
          columns: { checkedIn: true, afterPartyAttending: true },
        },
      },
    }),
  ]);

  // 出席の集計は無効化済みを除く（ほかの件数と同じ）。欠席・無効化で受領が残るものは返金待ちに数える
  const billingRows = guestRows
    .filter((r) => !(r.status === "accepted" && r.invalidatedAt !== null))
    .map((r) => ({
      status: r.status,
      companionCount: r.companions.length,
      afterPartyAttendance: r.afterPartyAttendance,
      afterPartyCompanionCount: r.companions.filter(
        (c) => c.afterPartyAttending,
      ).length,
      paidAt: r.paidAt,
      paidMethod: r.paidMethod,
      paidAmount: r.paidAmount,
    }));
  const attending = billingRows.filter((r) => r.status === "accepted");
  const afterPartyAttendees = fees?.afterPartyEnabled
    ? attending
        .filter((r) => r.afterPartyAttendance === "attending")
        .reduce((sum, r) => sum + 1 + r.afterPartyCompanionCount, 0)
    : 0;
  const notArrivedGroupCount = guestRows.filter(
    (r) =>
      r.status === "accepted" &&
      r.invalidatedAt === null &&
      (!r.checkedIn || r.companions.some((c) => !c.checkedIn)),
  ).length;
  const money = summarizeMoney(
    billingRows,
    fees ?? { attendanceFee: 0, afterPartyEnabled: false, afterPartyFee: 0 },
  );

  const invitationAccepted = invitationStats?.accepted ?? 0;
  const acceptedCompanions = companionStats?.total ?? 0;
  const checkedInGuests = invitationStats?.checkedInGuests ?? 0;
  const checkedInCompanions = companionStats?.checkedIn ?? 0;

  return {
    programCount: programStats?.total ?? 0,
    performerCount: performerStats?.total ?? 0,
    invitationTotal: invitationStats?.total ?? 0,
    invitationAccepted,
    invitationPending: invitationStats?.pending ?? 0,
    invitationDeclined: invitationStats?.declined ?? 0,
    acceptedCompanions,
    expectedAttendees: invitationAccepted + acceptedCompanions,
    checkedInGuests,
    checkedInCompanions,
    totalAttendees: checkedInGuests + checkedInCompanions,
    memberCount: memberStats?.total ?? 0,
    invitationIssuedCount: issuedStats?.total ?? 0,
    performerInvitationPendingCount: performerInvitationStats?.total ?? 0,
    untimedProgramCount: programStats?.untimed ?? 0,
    afterPartyAttendees,
    notArrivedGroupCount,
    money,
  };
});

/**
 * ユーザーのイベントメンバーシップを取得
 */
export async function getEventMembership(eventId: string, userId: string) {
  return db.query.eventMembers.findFirst({
    where: and(
      eq(eventMembers.eventId, eventId),
      eq(eventMembers.userId, userId),
    ),
  });
}
