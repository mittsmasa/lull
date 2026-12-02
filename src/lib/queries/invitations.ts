import "server-only";

import { and, count, eq, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  type AfterPartyAttendance,
  companions,
  type EventStatus,
  eventMembers,
  events,
  type InvitationStatus,
  invitations,
  type PaidMethod,
  type PaymentMethod,
} from "@/db/schema";
import { canViewInvitation } from "@/lib/invitation-admin";

// ============================================================
// 型定義
// ============================================================

/**
 * 表示用の招待元名を解決する。
 * メンバーが存在すれば現在の表示名、削除済みならスナップショット名にサフィックスを付与。
 * 招待元名を表示する全画面で同じ結果になるよう、必ずこの関数を通す
 */
export function resolveInviterDisplayName(
  member: { displayName: string } | null | undefined,
  snapshot: string,
): string {
  return member?.displayName ?? `${snapshot}（削除済み）`;
}

export type EventForInvitationManagement = {
  id: string;
  name: string;
  status: EventStatus;
  totalSeats: number;
  attendanceFee: number;
  afterPartyEnabled: boolean;
  afterPartyFee: number;
};

export type InvitationItem = {
  id: string;
  token: string;
  inviterDisplayName: string;
  guestName: string | null;
  guestEmail: string | null;
  status: InvitationStatus;
  invalidatedAt: number | null;
  respondedAt: number | null;
  memberId: string | null;
  companionCount: number;
  companionNames: string[];
  afterPartyAttendance: AfterPartyAttendance | null;
  afterPartyCompanionCount: number;
  paymentMethod: PaymentMethod | null;
  paidAt: number | null;
  paidMethod: PaidMethod | null;
  paidAmount: number | null;
  createdAt: number;
};

export type InvitationForResponse = {
  id: string;
  token: string;
  inviterDisplayName: string;
  guestName: string | null;
  guestEmail: string | null;
  status: InvitationStatus;
  invalidatedAt: number | null;
  respondedAt: number | null;
  memberId: string | null;
  checkedIn: boolean;
  checkedInAt: number | null;
  afterPartyAttendance: AfterPartyAttendance | null;
  paymentMethod: PaymentMethod | null;
  paidAt: number | null;
  paidMethod: PaidMethod | null;
  paidAmount: number | null;
  stripeCheckoutSessionId: string | null;
  companions: {
    id: string;
    name: string;
    checkedIn: boolean;
    checkedInAt: number | null;
    afterPartyAttending: boolean;
  }[];
  event: {
    id: string;
    name: string;
    venue: string;
    address: string | null;
    startDatetime: string;
    openDatetime: string | null;
    status: EventStatus;
    totalSeats: number;
    showProgram: boolean;
    attendanceFee: number;
    afterPartyEnabled: boolean;
    afterPartyVenue: string | null;
    afterPartyStartTime: string | null;
    afterPartyFee: number;
    paymentNote: string | null;
  };
};

export type SeatSummary = {
  totalSeats: number;
  consumed: number;
  remaining: number | null;
};

export type CheckInSummary = {
  totalAccepted: number;
  totalCompanions: number;
  checkedInGuests: number;
  checkedInCompanions: number;
};

// ============================================================
// クエリ関数
// ============================================================

/** 招待管理画面用のイベント情報取得 */
export async function getEventForInvitationManagement(
  eventId: string,
): Promise<EventForInvitationManagement | undefined> {
  return db.query.events.findFirst({
    where: eq(events.id, eventId),
    columns: {
      id: true,
      name: true,
      status: true,
      totalSeats: true,
      attendanceFee: true,
      afterPartyEnabled: true,
      afterPartyFee: true,
    },
  });
}

/** イベントの招待一覧を取得 */
export async function getInvitationsByEventId(
  eventId: string,
): Promise<InvitationItem[]> {
  const rows = await db.query.invitations.findMany({
    where: eq(invitations.eventId, eventId),
    with: {
      companions: {
        columns: { id: true, name: true, afterPartyAttending: true },
      },
      member: { columns: { displayName: true } },
    },
  });

  return rows.map((r) => ({
    id: r.id,
    token: r.token,
    inviterDisplayName: resolveInviterDisplayName(
      r.member,
      r.inviterDisplayName,
    ),
    guestName: r.guestName,
    guestEmail: r.guestEmail,
    status: r.status,
    invalidatedAt: r.invalidatedAt,
    respondedAt: r.respondedAt,
    memberId: r.memberId,
    companionCount: r.companions.length,
    companionNames: r.companions.map((c) => c.name),
    afterPartyAttendance: r.afterPartyAttendance,
    afterPartyCompanionCount: r.companions.filter((c) => c.afterPartyAttending)
      .length,
    paymentMethod: r.paymentMethod,
    paidAt: r.paidAt,
    paidMethod: r.paidMethod,
    paidAmount: r.paidAmount,
    createdAt: r.createdAt,
  }));
}

/** トークンから招待情報を取得（/i/[token] ページ用） */
export async function getInvitationByToken(
  token: string,
): Promise<InvitationForResponse | undefined> {
  const invitation = await db.query.invitations.findFirst({
    where: eq(invitations.token, token),
    with: {
      event: {
        columns: {
          id: true,
          name: true,
          venue: true,
          address: true,
          startDatetime: true,
          openDatetime: true,
          status: true,
          totalSeats: true,
          showProgram: true,
          attendanceFee: true,
          afterPartyEnabled: true,
          afterPartyVenue: true,
          afterPartyStartTime: true,
          afterPartyFee: true,
          paymentNote: true,
        },
      },
      member: { columns: { displayName: true } },
      companions: {
        columns: {
          id: true,
          name: true,
          checkedIn: true,
          checkedInAt: true,
          afterPartyAttending: true,
        },
      },
    },
  });

  if (!invitation) return undefined;

  return {
    id: invitation.id,
    token: invitation.token,
    inviterDisplayName: resolveInviterDisplayName(
      invitation.member,
      invitation.inviterDisplayName,
    ),
    guestName: invitation.guestName,
    guestEmail: invitation.guestEmail,
    status: invitation.status,
    checkedIn: invitation.checkedIn,
    checkedInAt: invitation.checkedInAt,
    invalidatedAt: invitation.invalidatedAt,
    respondedAt: invitation.respondedAt,
    memberId: invitation.memberId,
    afterPartyAttendance: invitation.afterPartyAttendance,
    paymentMethod: invitation.paymentMethod,
    paidAt: invitation.paidAt,
    paidMethod: invitation.paidMethod,
    paidAmount: invitation.paidAmount,
    stripeCheckoutSessionId: invitation.stripeCheckoutSessionId,
    companions: invitation.companions,
    event: invitation.event,
  };
}

/** 座席消費数を計算 */
export async function getConsumedSeats(eventId: string): Promise<number> {
  const acceptedGuests = await db
    .select({ count: count() })
    .from(invitations)
    .where(
      and(eq(invitations.eventId, eventId), eq(invitations.status, "accepted")),
    )
    .get();

  const acceptedCompanions = await db
    .select({ count: count() })
    .from(companions)
    .innerJoin(invitations, eq(companions.invitationId, invitations.id))
    .where(
      and(eq(invitations.eventId, eventId), eq(invitations.status, "accepted")),
    )
    .get();

  return (acceptedGuests?.count ?? 0) + (acceptedCompanions?.count ?? 0);
}

/** 座席サマリー */
export async function getSeatSummary(
  eventId: string,
  totalSeats: number,
): Promise<SeatSummary> {
  const consumed = await getConsumedSeats(eventId);
  return {
    totalSeats,
    consumed,
    remaining: totalSeats === 0 ? null : totalSeats - consumed,
  };
}

export type CheckInListItem = {
  id: string;
  guestName: string | null;
  /** 招待した出演者の表示名（発行時点のスナップショット） */
  inviterDisplayName: string;
  checkedIn: boolean;
  checkedInAt: number | null;
  afterPartyAttendance: AfterPartyAttendance | null;
  paymentMethod: PaymentMethod | null;
  paidAt: number | null;
  paidMethod: PaidMethod | null;
  paidAmount: number | null;
  companions: {
    id: string;
    name: string;
    checkedIn: boolean;
    checkedInAt: number | null;
    afterPartyAttending: boolean;
  }[];
};

/** チェックイン来場者一覧取得 */
export async function getCheckInList(
  eventId: string,
): Promise<CheckInListItem[]> {
  const rows = await db.query.invitations.findMany({
    where: and(
      eq(invitations.eventId, eventId),
      eq(invitations.status, "accepted"),
    ),
    columns: {
      id: true,
      guestName: true,
      inviterDisplayName: true,
      checkedIn: true,
      checkedInAt: true,
      afterPartyAttendance: true,
      paymentMethod: true,
      paidAt: true,
      paidMethod: true,
      paidAmount: true,
    },
    with: {
      member: { columns: { displayName: true } },
      companions: {
        columns: {
          id: true,
          name: true,
          checkedIn: true,
          checkedInAt: true,
          afterPartyAttending: true,
        },
      },
    },
  });

  return rows.map(({ member, ...r }) => ({
    ...r,
    inviterDisplayName: resolveInviterDisplayName(member, r.inviterDisplayName),
  }));
}

/** 受付の名前検索・後追い用の招待。出席以外（未回答・欠席・無効化）も含む */
export type ReceptionRosterItem = CheckInListItem & {
  status: InvitationStatus;
  /** 無効化された招待か（無効化すると status は declined になる） */
  invalidated: boolean;
};

/**
 * 受付の一覧を見る人。scope は lib/reception の receptionRosterScope で役割から決める。
 * own は出席以外の招待を、memberId が発行したものに絞る
 */
export type ReceptionRosterViewer =
  | { scope: "all" }
  | { scope: "own"; memberId: string };

/**
 * 受付の一覧。getCheckInList と違い、出席以外の招待も status 付きで返す（K7: 欠席・未回答も
 * 薄く出し、押すと理由を見せる）。来場の記録は出席の招待にしかできない。
 * 出席の招待（無効化されていない）は誰の発行でも返し、それ以外は viewer の範囲だけ返す。
 * own の「発行者が自分」は canViewInvitation と同じ規則。ほかの人の欠席・未回答を DB から
 * 取り出さないよう、関数を呼ばず SQL の条件（memberId の一致）で書く
 */
export async function getReceptionRoster(
  eventId: string,
  viewer: ReceptionRosterViewer,
): Promise<ReceptionRosterItem[]> {
  const rows = await db.query.invitations.findMany({
    where: and(
      eq(invitations.eventId, eventId),
      viewer.scope === "all"
        ? undefined
        : or(
            and(
              eq(invitations.status, "accepted"),
              isNull(invitations.invalidatedAt),
            ),
            eq(invitations.memberId, viewer.memberId),
          ),
    ),
    columns: {
      id: true,
      guestName: true,
      inviterDisplayName: true,
      status: true,
      invalidatedAt: true,
      checkedIn: true,
      checkedInAt: true,
      afterPartyAttendance: true,
      paymentMethod: true,
      paidAt: true,
      paidMethod: true,
      paidAmount: true,
    },
    with: {
      member: { columns: { displayName: true } },
      companions: {
        columns: {
          id: true,
          name: true,
          checkedIn: true,
          checkedInAt: true,
          afterPartyAttending: true,
        },
      },
    },
  });

  return rows.map(({ member, invalidatedAt, ...r }) => ({
    ...r,
    invalidated: invalidatedAt !== null,
    inviterDisplayName: resolveInviterDisplayName(member, r.inviterDisplayName),
  }));
}

/** チェックインサマリー取得 */
export async function getCheckInSummary(
  eventId: string,
): Promise<CheckInSummary> {
  const guestStats = await db
    .select({
      total: count(),
      checkedIn: count(sql`CASE WHEN ${invitations.checkedIn} = 1 THEN 1 END`),
    })
    .from(invitations)
    .where(
      and(eq(invitations.eventId, eventId), eq(invitations.status, "accepted")),
    )
    .get();

  const companionStats = await db
    .select({
      total: count(),
      checkedIn: count(sql`CASE WHEN ${companions.checkedIn} = 1 THEN 1 END`),
    })
    .from(companions)
    .innerJoin(invitations, eq(companions.invitationId, invitations.id))
    .where(
      and(eq(invitations.eventId, eventId), eq(invitations.status, "accepted")),
    )
    .get();

  return {
    totalAccepted: guestStats?.total ?? 0,
    totalCompanions: companionStats?.total ?? 0,
    checkedInGuests: guestStats?.checkedIn ?? 0,
    checkedInCompanions: companionStats?.checkedIn ?? 0,
  };
}

export type PaymentSummary = {
  /** 懇親会参加者数（accepted の本人） */
  afterPartyGuestCount: number;
  /** 懇親会参加の同伴者数（本人が参加のときのみ数える） */
  afterPartyCompanionCount: number;
  afterPartyTotalCount: number;
};

/**
 * 懇親会参加人数のサマリー取得。
 * 請求・受領の集計は請求額の動的計算が必要なため summarizeBilling（payment.ts）が担う
 */
export async function getPaymentSummary(
  eventId: string,
): Promise<PaymentSummary> {
  const guestStats = await db
    .select({
      afterParty: count(
        sql`CASE WHEN ${invitations.status} = 'accepted' AND ${invitations.afterPartyAttendance} = 'attending' THEN 1 END`,
      ),
    })
    .from(invitations)
    .where(eq(invitations.eventId, eventId))
    .get();

  const companionStats = await db
    .select({
      afterParty: count(
        sql`CASE WHEN ${companions.afterPartyAttending} = 1 AND ${invitations.status} = 'accepted' AND ${invitations.afterPartyAttendance} = 'attending' THEN 1 END`,
      ),
    })
    .from(companions)
    .innerJoin(invitations, eq(companions.invitationId, invitations.id))
    .where(eq(invitations.eventId, eventId))
    .get();

  const afterPartyGuestCount = guestStats?.afterParty ?? 0;
  const afterPartyCompanionCount = companionStats?.afterParty ?? 0;
  return {
    afterPartyGuestCount,
    afterPartyCompanionCount,
    afterPartyTotalCount: afterPartyGuestCount + afterPartyCompanionCount,
  };
}

// ============================================================
// 管理画面の招待 1 件（M8）
// ============================================================

export type AdminInvitationDetail = {
  id: string;
  token: string;
  guestName: string | null;
  guestEmail: string | null;
  status: InvitationStatus;
  invalidatedAt: number | null;
  respondedAt: number | null;
  memberId: string | null;
  inviterDisplayName: string;
  createdAt: number;
  checkedIn: boolean;
  checkedInAt: number | null;
  afterPartyAttendance: AfterPartyAttendance | null;
  paymentMethod: PaymentMethod | null;
  paidAt: number | null;
  paidMethod: PaidMethod | null;
  paidAmount: number | null;
  companions: {
    id: string;
    name: string;
    checkedIn: boolean;
    checkedInAt: number | null;
    afterPartyAttending: boolean;
  }[];
  /** 同伴者の数（一覧の InvitationItem と同じ値） */
  companionCount: number;
  /** 懇親会に参加する同伴者の数（一覧の InvitationItem と同じ値） */
  afterPartyCompanionCount: number;
};

/**
 * 管理画面で招待 1 件を開く。見られるのは canViewInvitation（M7 の一覧と同じ規則）が許すものだけで、
 * それ以外は null（画面は 404）。
 * - そのイベントの主催者
 * - その招待を発行した出演者（memberId が自分）
 * 別イベントの招待、メンバーでない人、同じイベントのほかの出演者が発行した招待は null
 */
export async function getInvitationForAdmin({
  eventId,
  invitationId,
  userId,
}: {
  eventId: string;
  invitationId: string;
  userId: string;
}): Promise<AdminInvitationDetail | null> {
  const viewer = await db.query.eventMembers.findFirst({
    where: and(
      eq(eventMembers.eventId, eventId),
      eq(eventMembers.userId, userId),
    ),
    columns: { id: true, role: true },
  });
  if (!viewer) return null;

  const invitation = await db.query.invitations.findFirst({
    where: and(
      eq(invitations.id, invitationId),
      eq(invitations.eventId, eventId),
    ),
    with: {
      member: { columns: { displayName: true } },
      companions: {
        columns: {
          id: true,
          name: true,
          checkedIn: true,
          checkedInAt: true,
          afterPartyAttending: true,
        },
      },
    },
  });
  if (!invitation) return null;
  if (!canViewInvitation(viewer, invitation)) return null;

  return {
    id: invitation.id,
    token: invitation.token,
    guestName: invitation.guestName,
    guestEmail: invitation.guestEmail,
    status: invitation.status,
    invalidatedAt: invitation.invalidatedAt,
    respondedAt: invitation.respondedAt,
    memberId: invitation.memberId,
    inviterDisplayName: resolveInviterDisplayName(
      invitation.member,
      invitation.inviterDisplayName,
    ),
    createdAt: invitation.createdAt,
    checkedIn: invitation.checkedIn,
    checkedInAt: invitation.checkedInAt,
    afterPartyAttendance: invitation.afterPartyAttendance,
    paymentMethod: invitation.paymentMethod,
    paidAt: invitation.paidAt,
    paidMethod: invitation.paidMethod,
    paidAmount: invitation.paidAmount,
    companions: invitation.companions,
    companionCount: invitation.companions.length,
    afterPartyCompanionCount: invitation.companions.filter(
      (c) => c.afterPartyAttending,
    ).length,
  };
}

/**
 * 出演者が発行した招待の数（無効化を含む）。出演者のサイドバーの「招待」の件数。
 * canViewInvitation の出演者の範囲（memberId が自分）を SQL で数える
 */
export async function countInvitationsIssuedBy(
  eventId: string,
  memberId: string,
): Promise<number> {
  const row = await db
    .select({ count: count() })
    .from(invitations)
    .where(
      and(eq(invitations.eventId, eventId), eq(invitations.memberId, memberId)),
    )
    .get();
  return row?.count ?? 0;
}
