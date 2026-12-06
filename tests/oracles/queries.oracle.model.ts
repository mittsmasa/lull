// queries.oracle.db.test.ts のモデル。本番コード（src/）を import しない。
// DB に置く行の集まり（World）から、各クエリが返すべき値を法則の文どおりに出す。
// お金の集計は支払いの oracle のモデル（payment.oracle.model.ts）を使う。
import {
  expectedSummary,
  type ModelSummaryInvitation,
  type SummaryExpectation,
} from "./payment.oracle.model";

// ============================================================
// 履歴（DB に置く行の集まり）
// ============================================================

export type EventStatus = "draft" | "published" | "ongoing" | "finished";
export type Role = "organizer" | "performer";
export type InvitationStatus = "pending" | "accepted" | "declined";
export type PerformerInvitationStatus = "pending" | "accepted" | "invalidated";
export type ProgramType = "performance" | "intermission" | "greeting" | "other";

export type WMember = {
  /** 0〜2 のどのユーザーか。同じイベントに同じユーザーは 2 回入らない（resolve で後ろを捨てる） */
  user: number;
  role: Role;
  /** 表示名の選び（DISPLAY_NAMES の添字） */
  name: number;
  /** 行を置いたあとで、メンバーを外す（招待の発行者は set null になる） */
  removed: boolean;
};

export type WInvitation = {
  /** そのイベントのメンバーの添字。メンバーの数以上なら発行者なし（memberId null） */
  issuer: number;
  /** 発行時の名前（SNAPSHOT_NAMES の添字） */
  snapshot: number;
  status: InvitationStatus;
  invalidated: boolean;
  responded: boolean;
  guestNamed: boolean;
  checkedIn: boolean;
  afterParty: "attending" | "declined" | null;
  paymentMethod: "prepaid" | "onsite" | null;
  companions: ReadonlyArray<{ checkedIn: boolean; afterParty: boolean }>;
  payments: ReadonlyArray<{ amount: number; voided: boolean }>;
};

export type WProgram = {
  sortOrder: number;
  type: ProgramType;
  scheduled: boolean;
  pieces: ReadonlyArray<{ sortOrder: number; composed: boolean }>;
  /** 外されていないメンバーを全イベント分並べた一覧の添字（ほかのイベントのメンバーにも割り当たる） */
  performers: ReadonlyArray<number>;
};

export type WPerformerInvitation = {
  status: PerformerInvitationStatus;
  /** そのイベントのメンバーの添字。メンバーの数以上なら発行者なし */
  issuer: number;
  /** 発行時の名前を持つか（列を足す前の招待は持たない） */
  snapshotted: boolean;
  acceptedBy: number;
};

export type WEvent = {
  status: EventStatus;
  /** 開始日（0〜2）。同じ日のイベントは開始日時が同じ */
  day: number;
  totalSeats: number | null;
  attendanceFee: number;
  afterPartyEnabled: boolean;
  afterPartyFee: number;
  showProgram: boolean;
  members: ReadonlyArray<WMember>;
  invitations: ReadonlyArray<WInvitation>;
  programs: ReadonlyArray<WProgram>;
  performerInvitations: ReadonlyArray<WPerformerInvitation>;
};

export type World = { events: ReadonlyArray<WEvent> };

export const DISPLAY_NAMES = ["森 ゆき", "田中 ひろ", "佐藤 まい"] as const;
export const SNAPSHOT_NAMES = ["森 由紀", "発行時の名前"] as const;
export const USER_IDS = ["orc-u0", "orc-u1", "orc-u2"] as const;
export const MISSING = "orc-missing";

// ============================================================
// 計画（id と時刻を決めた行）
// ============================================================

export type PEvent = {
  id: string;
  name: string;
  venue: string;
  address: string | null;
  startDatetime: string;
  openDatetime: string | null;
  status: EventStatus;
  totalSeats: number | null;
  showProgram: boolean;
  attendanceFee: number;
  afterPartyEnabled: boolean;
  afterPartyVenue: string | null;
  afterPartyStartTime: string | null;
  afterPartyFee: number;
  paymentNote: string | null;
  currentProgramId: string | null;
  createdAt: number;
  updatedAt: number;
};

export type PMember = {
  id: string;
  eventId: string;
  userId: string;
  role: Role;
  displayName: string;
  createdAt: number;
  updatedAt: number;
  removed: boolean;
};

export type PCompanion = {
  id: string;
  name: string;
  checkedIn: boolean;
  checkedInAt: number | null;
  afterPartyAttending: boolean;
};

export type PPayment = {
  id: string;
  amount: number;
  method: "stripe" | "cash";
  receivedAt: number;
  checkoutSessionId: string | null;
  voidedAt: number | null;
};

export type PInvitation = {
  id: string;
  token: string;
  eventId: string;
  /** 置いたときの発行者。外されるメンバーなら、読むときには null */
  issuerId: string | null;
  inviterDisplayName: string;
  guestName: string | null;
  guestEmail: string | null;
  status: InvitationStatus;
  invalidatedAt: number | null;
  respondedAt: number | null;
  checkedIn: boolean;
  checkedInAt: number | null;
  afterPartyAttendance: "attending" | "declined" | null;
  paymentMethod: "prepaid" | "onsite" | null;
  stripeCheckoutSessionId: string | null;
  createdAt: number;
  companions: ReadonlyArray<PCompanion>;
  payments: ReadonlyArray<PPayment>;
};

export type PPiece = {
  id: string;
  sortOrder: number;
  title: string;
  composer: string | null;
};

export type PProgram = {
  id: string;
  eventId: string;
  sortOrder: number;
  type: ProgramType;
  scheduledTime: string | null;
  estimatedDuration: number | null;
  note: string | null;
  createdAt: number;
  pieces: ReadonlyArray<PPiece>;
  /** 割り当て（行の id とメンバーの id） */
  performers: ReadonlyArray<{ id: string; memberId: string }>;
};

export type PPerformerInvitation = {
  id: string;
  token: string;
  eventId: string;
  displayName: string;
  issuerId: string | null;
  inviterDisplayName: string | null;
  status: PerformerInvitationStatus;
  acceptedByUserId: string | null;
  createdAt: number;
};

export type QueryPlan = {
  events: ReadonlyArray<PEvent>;
  members: ReadonlyArray<PMember>;
  invitations: ReadonlyArray<PInvitation>;
  programs: ReadonlyArray<PProgram>;
  performerInvitations: ReadonlyArray<PPerformerInvitation>;
};

/** 履歴に id と時刻を付ける。時刻は置く順の通し番号で、どれも違う値になる */
export function resolveWorld(world: World): QueryPlan {
  let clock = 1000;
  const tick = () => (clock += 10);
  const events: PEvent[] = [];
  const members: PMember[] = [];
  const invitations: PInvitation[] = [];
  const programs: PProgram[] = [];
  const performerInvitations: PPerformerInvitation[] = [];

  world.events.forEach((w, e) => {
    const created = tick();
    events.push({
      id: `ev${e}`,
      name: `発表会${e}`,
      venue: `会場${e}`,
      address: e % 2 === 0 ? null : `住所${e}`,
      startDatetime: `2030-01-0${w.day + 1}T19:00`,
      openDatetime: e % 2 === 0 ? `2030-01-0${w.day + 1}T18:30` : null,
      status: w.status,
      totalSeats: w.totalSeats,
      showProgram: w.showProgram,
      attendanceFee: w.attendanceFee,
      afterPartyEnabled: w.afterPartyEnabled,
      afterPartyVenue: w.afterPartyEnabled ? `二次会${e}` : null,
      afterPartyStartTime: w.afterPartyEnabled ? "21:00" : null,
      afterPartyFee: w.afterPartyFee,
      paymentNote: e === 1 ? "当日払い可" : null,
      currentProgramId: null,
      createdAt: created,
      updatedAt: created + 1,
    });
  });

  // メンバー：同じイベントに同じユーザーは 1 人まで（DB の一意制約）
  const eventMembers: PMember[][] = world.events.map((w, e) => {
    const seen = new Set<number>();
    const list: PMember[] = [];
    for (const m of w.members) {
      if (seen.has(m.user)) continue;
      seen.add(m.user);
      const created = tick();
      list.push({
        id: `ev${e}-m${list.length}`,
        eventId: `ev${e}`,
        userId: USER_IDS[m.user],
        role: m.role,
        displayName: DISPLAY_NAMES[m.name],
        createdAt: created,
        updatedAt: created + 1,
        removed: m.removed,
      });
    }
    members.push(...list);
    return list;
  });
  // 演目に割り当てたメンバーは外せない（外部キーの restrict）ので、割り当ては外さないメンバーだけ
  const assignable = members.filter((m) => !m.removed);

  world.events.forEach((w, e) => {
    const own = eventMembers[e];
    const issuerOf = (i: number) => (i < own.length ? own[i].id : null);

    w.invitations.forEach((inv, k) => {
      const id = `ev${e}-i${k}`;
      const created = tick();
      invitations.push({
        id,
        token: `tok-${id}`,
        eventId: `ev${e}`,
        issuerId: issuerOf(inv.issuer),
        inviterDisplayName: SNAPSHOT_NAMES[inv.snapshot],
        guestName: inv.guestNamed ? `ゲスト${e}-${k}` : null,
        guestEmail: inv.guestNamed ? `guest${e}-${k}@example.com` : null,
        status: inv.status,
        invalidatedAt: inv.invalidated ? created + 2 : null,
        respondedAt: inv.responded ? created + 3 : null,
        checkedIn: inv.checkedIn,
        checkedInAt: inv.checkedIn ? created + 4 : null,
        afterPartyAttendance: inv.afterParty,
        paymentMethod: inv.paymentMethod,
        stripeCheckoutSessionId: inv.payments.length > 0 ? `cs-${id}` : null,
        createdAt: created,
        companions: inv.companions.map((c, j) => ({
          id: `${id}-c${j}`,
          name: `同伴${e}-${k}-${j}`,
          checkedIn: c.checkedIn,
          checkedInAt: c.checkedIn ? created + 5 : null,
          afterPartyAttending: c.afterParty,
        })),
        // 受領日時はどれも違う値にする（同じ日時の並びは支払いの oracle が見る）。
        // 記録順と日時順が逆になるよう、後の行ほど日時を前にする
        payments: inv.payments.map((p, j) => ({
          id: `${id}-p${j}`,
          amount: p.amount,
          method: j % 2 === 0 ? "stripe" : "cash",
          receivedAt: created + 9 - j,
          checkoutSessionId: j % 2 === 0 ? `cs-${id}-${j}` : null,
          voidedAt: p.voided ? created + 20 : null,
        })),
      });
    });

    w.programs.forEach((p, k) => {
      const id = `ev${e}-g${k}`;
      const seen = new Set<string>();
      const performers: { id: string; memberId: string }[] = [];
      for (const choice of assignable.length > 0 ? p.performers : []) {
        const member = assignable[choice % assignable.length];
        if (seen.has(member.id)) continue;
        seen.add(member.id);
        performers.push({
          id: `${id}-a${performers.length}`,
          memberId: member.id,
        });
      }
      programs.push({
        id,
        eventId: `ev${e}`,
        sortOrder: p.sortOrder,
        type: p.type,
        scheduledTime: p.scheduled ? `19:${10 + k}` : null,
        estimatedDuration: p.scheduled ? 5 + k : null,
        note: k === 0 ? "メモ" : null,
        createdAt: tick(),
        pieces: p.pieces.map((pc, j) => ({
          id: `${id}-x${j}`,
          sortOrder: pc.sortOrder,
          title: `曲${e}-${k}-${j}`,
          composer: pc.composed ? `作曲${j}` : null,
        })),
        performers,
      });
    });

    w.performerInvitations.forEach((pi, k) => {
      const id = `ev${e}-pi${k}`;
      const issuer = pi.issuer < own.length ? own[pi.issuer] : null;
      performerInvitations.push({
        id,
        token: `ptok-${id}`,
        eventId: `ev${e}`,
        displayName: `出演予定${e}-${k}`,
        issuerId: pi.snapshotted ? (issuer?.id ?? null) : null,
        // 発行時の名前は、発行した主催者のそのときの表示名（発行者なしなら固定の名前）
        inviterDisplayName: pi.snapshotted
          ? (issuer?.displayName ?? SNAPSHOT_NAMES[0])
          : null,
        status: pi.status,
        acceptedByUserId:
          pi.status === "accepted" ? USER_IDS[pi.acceptedBy % 3] : null,
        createdAt: tick(),
      });
    });
  });

  return { events, members, invitations, programs, performerInvitations };
}

// ============================================================
// 法則の部品
// ============================================================

/** R1：出席は、status が出席で無効化されていない招待（本人と同伴者を数える） */
export function isAttending(inv: PInvitation): boolean {
  return inv.status === "accepted" && inv.invalidatedAt === null;
}

/** 読むときのメンバー（外されたメンバーはもういない） */
function liveMember(plan: QueryPlan, id: string | null): PMember | undefined {
  if (id === null) return undefined;
  return plan.members.find((m) => m.id === id && !m.removed);
}

/** 読むときの memberId。発行者が外されていれば null（外部キーの set null） */
export function memberIdOf(plan: QueryPlan, inv: PInvitation): string | null {
  return liveMember(plan, inv.issuerId)?.id ?? null;
}

/** R4：発行者がいれば今の表示名、いなければ発行時の名前に「（削除済み）」 */
export function inviterName(
  plan: QueryPlan,
  issuerId: string | null,
  snapshot: string,
): string {
  return liveMember(plan, issuerId)?.displayName ?? `${snapshot}（削除済み）`;
}

/** 取消されていない受領を、受領日時の古い順に */
function receiptsOf(inv: PInvitation) {
  const receipts = inv.payments
    .filter((p) => p.voidedAt === null)
    .map((p) => ({
      id: p.id,
      amount: p.amount,
      method: p.method,
      receivedAt: p.receivedAt,
      checkoutSessionId: p.checkoutSessionId,
    }))
    .sort((a, b) => a.receivedAt - b.receivedAt);
  return {
    paidAmount: receipts.reduce((sum, r) => sum + r.amount, 0),
    receipts,
  };
}

const companionsOf = (inv: PInvitation) =>
  inv.companions.map((c) => ({ ...c }));

const invitationsOf = (plan: QueryPlan, eventId: string) =>
  plan.invitations.filter((i) => i.eventId === eventId);

const liveMembersOf = (plan: QueryPlan, eventId: string) =>
  plan.members.filter((m) => m.eventId === eventId && !m.removed);

const heads = (inv: PInvitation) => 1 + inv.companions.length;
const arrived = (inv: PInvitation) =>
  (inv.checkedIn ? 1 : 0) + inv.companions.filter((c) => c.checkedIn).length;
const sum = <T>(list: ReadonlyArray<T>, f: (x: T) => number) =>
  list.reduce((n, x) => n + f(x), 0);

// ============================================================
// R1 集計
// ============================================================

export type CardFigures = {
  programCount: number;
  attendeeCount: number;
  checkedInCount: number;
};

/** 一覧カードの数字。そのイベントの演目と、出席の本人と同伴者 */
export function cardFigures(plan: QueryPlan, eventId: string): CardFigures {
  const attending = invitationsOf(plan, eventId).filter(isAttending);
  return {
    programCount: plan.programs.filter((p) => p.eventId === eventId).length,
    attendeeCount: sum(attending, heads),
    checkedInCount: sum(attending, arrived),
  };
}

export type EventStatsExpectation = {
  programCount: number;
  performerCount: number;
  invitationTotal: number;
  invitationAccepted: number;
  invitationPending: number;
  invitationDeclined: number;
  acceptedCompanions: number;
  expectedAttendees: number;
  checkedInGuests: number;
  checkedInCompanions: number;
  totalAttendees: number;
  memberCount: number;
  invitationIssuedCount: number;
  performerInvitationPendingCount: number;
  untimedProgramCount: number;
  afterPartyAttendees: number;
  notArrivedGroupCount: number;
  money: SummaryExpectation;
};

/** getEventStats。無いイベントなら、どれも 0 */
export function eventStats(
  plan: QueryPlan,
  eventId: string,
): EventStatsExpectation {
  const event = plan.events.find((e) => e.id === eventId);
  const all = invitationsOf(plan, eventId);
  const valid = all.filter((i) => i.invalidatedAt === null);
  const attending = all.filter(isAttending);
  const programs = plan.programs.filter((p) => p.eventId === eventId);
  const members = liveMembersOf(plan, eventId);
  const settings = {
    attendanceFee: event?.attendanceFee ?? 0,
    afterPartyEnabled: event?.afterPartyEnabled ?? false,
    afterPartyFee: event?.afterPartyFee ?? 0,
  };
  const checkedInGuests = attending.filter((i) => i.checkedIn).length;
  const companions = sum(attending, (i) => i.companions.length);
  // お金は、出席で無効化された招待だけを外して数える。欠席・未回答に残る受領は
  // 無効化されていても返金待ち（event-stats.ts toBillingRows のコメント）
  const billed: ModelSummaryInvitation[] = all
    .filter((i) => !(i.status === "accepted" && i.invalidatedAt !== null))
    .map((i) => ({
      status: i.status,
      companionCount: i.companions.length,
      afterPartyAttendance: i.afterPartyAttendance,
      afterPartyCompanionCount: i.companions.filter(
        (c) => c.afterPartyAttending,
      ).length,
      paidAmount: receiptsOf(i).paidAmount,
    }));
  // 懇親会は、懇親会が有効な会で、出席の本人が参加するときの本人 + 参加する同伴者
  const afterPartyGroups = settings.afterPartyEnabled
    ? attending.filter((i) => i.afterPartyAttendance === "attending")
    : [];
  return {
    programCount: programs.length,
    performerCount: members.filter((m) => m.role === "performer").length,
    invitationTotal: valid.length,
    invitationAccepted: attending.length,
    invitationPending: valid.filter((i) => i.status === "pending").length,
    invitationDeclined: valid.filter((i) => i.status === "declined").length,
    acceptedCompanions: companions,
    expectedAttendees: attending.length + companions,
    checkedInGuests,
    checkedInCompanions: sum(attending, arrived) - checkedInGuests,
    totalAttendees: sum(attending, arrived),
    memberCount: members.length,
    invitationIssuedCount: all.length,
    performerInvitationPendingCount: plan.performerInvitations.filter(
      (p) => p.eventId === eventId && p.status === "pending",
    ).length,
    untimedProgramCount: programs.filter((p) => p.scheduledTime === null)
      .length,
    afterPartyAttendees: sum(
      afterPartyGroups,
      (i) => 1 + i.companions.filter((c) => c.afterPartyAttending).length,
    ),
    notArrivedGroupCount: attending.filter((i) => arrived(i) < heads(i)).length,
    money: expectedSummary({ settings, invitations: billed }),
  };
}

/** getCheckInSummary */
export function checkInSummary(plan: QueryPlan, eventId: string) {
  const attending = invitationsOf(plan, eventId).filter(isAttending);
  const companions = attending.flatMap((i) => i.companions);
  return {
    totalAccepted: attending.length,
    totalCompanions: companions.length,
    checkedInGuests: attending.filter((i) => i.checkedIn).length,
    checkedInCompanions: companions.filter((c) => c.checkedIn).length,
  };
}

/** getSeatSummary。消費は出席の本人と同伴者、残りは座席数 − 消費（無制限なら null） */
export function seatSummary(
  plan: QueryPlan,
  eventId: string,
  totalSeats: number | null,
) {
  const consumed = cardFigures(plan, eventId).attendeeCount;
  return {
    totalSeats,
    consumed,
    remaining: totalSeats === null ? null : totalSeats - consumed,
  };
}

/** countInvitationsIssuedBy。そのメンバーが発行した招待（無効化を含む） */
export function issuedBy(
  plan: QueryPlan,
  eventId: string,
  memberId: string,
): number {
  return invitationsOf(plan, eventId).filter(
    (i) => memberIdOf(plan, i) === memberId,
  ).length;
}

// ============================================================
// R2 イベント一覧
// ============================================================

export type EventListRow = {
  id: string;
  name: string;
  venue: string;
  address: string | null;
  startDatetime: string;
  openDatetime: string | null;
  status: EventStatus;
  totalSeats: number | null;
  currentProgramId: string | null;
  createdAt: number;
  updatedAt: number;
  role: Role;
};

/** ユーザーがメンバーのイベント（役割つき）。並びは check が listBefore で判定する */
export function eventsOfUser(plan: QueryPlan, userId: string): EventListRow[] {
  return plan.members
    .filter((m) => m.userId === userId && !m.removed)
    .map((m) => {
      const e = eventOf(plan, m.eventId);
      return {
        id: e.id,
        name: e.name,
        venue: e.venue,
        address: e.address,
        startDatetime: e.startDatetime,
        openDatetime: e.openDatetime,
        status: e.status,
        totalSeats: e.totalSeats,
        currentProgramId: e.currentProgramId,
        createdAt: e.createdAt,
        updatedAt: e.updatedAt,
        role: m.role,
      };
    });
}

/**
 * a を b より前に置いてよいか。終了以外が先で開始日時の昇順、終了は後で降順。
 * 開始日時が同じものどうしはどちらが先でもよい
 */
export function listBefore(
  a: { status: string; startDatetime: string },
  b: { status: string; startDatetime: string },
): boolean {
  const fa = a.status === "finished";
  const fb = b.status === "finished";
  if (fa !== fb) return !fa;
  return fa
    ? a.startDatetime >= b.startDatetime
    : a.startDatetime <= b.startDatetime;
}

// ============================================================
// R3 行の写し（発行者名は R4 が見るので、ここでも同じ値を入れておく）
// ============================================================

function eventOf(plan: QueryPlan, id: string): PEvent {
  const e = plan.events.find((x) => x.id === id);
  if (!e) throw new Error(`model: no event ${id}`);
  return e;
}

export function eventDetail(plan: QueryPlan, eventId: string) {
  const e = plan.events.find((x) => x.id === eventId);
  return e === undefined ? undefined : { ...e };
}

export function eventForMembers(plan: QueryPlan, eventId: string) {
  const e = plan.events.find((x) => x.id === eventId);
  return e && { id: e.id, name: e.name, status: e.status };
}

export function eventForPrograms(plan: QueryPlan, eventId: string) {
  const e = plan.events.find((x) => x.id === eventId);
  return (
    e && {
      id: e.id,
      name: e.name,
      status: e.status,
      showProgram: e.showProgram,
    }
  );
}

export function eventForInvitations(plan: QueryPlan, eventId: string) {
  const e = plan.events.find((x) => x.id === eventId);
  return (
    e && {
      id: e.id,
      name: e.name,
      status: e.status,
      totalSeats: e.totalSeats,
      attendanceFee: e.attendanceFee,
      afterPartyEnabled: e.afterPartyEnabled,
      afterPartyFee: e.afterPartyFee,
    }
  );
}

export function membership(plan: QueryPlan, eventId: string, userId: string) {
  const m = plan.members.find(
    (x) => x.eventId === eventId && x.userId === userId && !x.removed,
  );
  return (
    m && {
      id: m.id,
      eventId: m.eventId,
      userId: m.userId,
      role: m.role,
      displayName: m.displayName,
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
    }
  );
}

/** メンバーの一覧。担当演目数は、そのイベントの演目への割り当ての数 */
export function eventMembers(plan: QueryPlan, eventId: string) {
  const programs = plan.programs.filter((p) => p.eventId === eventId);
  return liveMembersOf(plan, eventId).map((m) => ({
    id: m.id,
    role: m.role,
    displayName: m.displayName,
    user: { id: m.userId },
    createdAt: m.createdAt,
    programCount: programs.filter((p) =>
      p.performers.some((a) => a.memberId === m.id),
    ).length,
  }));
}

export function memberOptions(plan: QueryPlan, eventId: string) {
  return liveMembersOf(plan, eventId).map((m) => ({
    id: m.id,
    displayName: m.displayName,
    role: m.role,
  }));
}

export function performerInvitationList(plan: QueryPlan, eventId: string) {
  return plan.performerInvitations
    .filter((p) => p.eventId === eventId)
    .map((p) => ({
      id: p.id,
      token: p.token,
      displayName: p.displayName,
      status: p.status,
      acceptedByUserId: p.acceptedByUserId,
      createdAt: p.createdAt,
    }));
}

/**
 * 演目は sortOrder、次に作成順。曲は sortOrder 順（同じ値どうしの順は問わないので、
 * check は曲を sortOrder と id で並べ直して比べる）。出演者の順も問わない
 */
export function programList(plan: QueryPlan, eventId: string) {
  return plan.programs
    .filter((p) => p.eventId === eventId)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt)
    .map((p) => ({
      id: p.id,
      sortOrder: p.sortOrder,
      type: p.type,
      scheduledTime: p.scheduledTime,
      estimatedDuration: p.estimatedDuration,
      note: p.note,
      performers: p.performers.map((a) => {
        const m = plan.members.find((x) => x.id === a.memberId);
        return {
          id: a.id,
          memberId: a.memberId,
          displayName: m?.displayName ?? "",
        };
      }),
      pieces: p.pieces.map((pc) => ({ ...pc })),
    }));
}

export function invitationItem(plan: QueryPlan, inv: PInvitation) {
  return {
    id: inv.id,
    token: inv.token,
    inviterDisplayName: inviterName(plan, inv.issuerId, inv.inviterDisplayName),
    guestName: inv.guestName,
    guestEmail: inv.guestEmail,
    status: inv.status,
    invalidatedAt: inv.invalidatedAt,
    respondedAt: inv.respondedAt,
    memberId: memberIdOf(plan, inv),
    companionCount: inv.companions.length,
    companionNames: inv.companions.map((c) => c.name),
    afterPartyAttendance: inv.afterPartyAttendance,
    afterPartyCompanionCount: inv.companions.filter(
      (c) => c.afterPartyAttending,
    ).length,
    paymentMethod: inv.paymentMethod,
    ...receiptsOf(inv),
    createdAt: inv.createdAt,
  };
}

export function invitationList(plan: QueryPlan, eventId: string) {
  return invitationsOf(plan, eventId).map((i) => invitationItem(plan, i));
}

export function invitationByToken(plan: QueryPlan, token: string) {
  const inv = plan.invitations.find((i) => i.token === token);
  if (!inv) return undefined;
  const e = eventOf(plan, inv.eventId);
  return {
    id: inv.id,
    token: inv.token,
    inviterDisplayName: inviterName(plan, inv.issuerId, inv.inviterDisplayName),
    guestName: inv.guestName,
    guestEmail: inv.guestEmail,
    status: inv.status,
    checkedIn: inv.checkedIn,
    checkedInAt: inv.checkedInAt,
    invalidatedAt: inv.invalidatedAt,
    respondedAt: inv.respondedAt,
    memberId: memberIdOf(plan, inv),
    afterPartyAttendance: inv.afterPartyAttendance,
    paymentMethod: inv.paymentMethod,
    ...receiptsOf(inv),
    stripeCheckoutSessionId: inv.stripeCheckoutSessionId,
    companions: companionsOf(inv),
    event: {
      id: e.id,
      name: e.name,
      venue: e.venue,
      address: e.address,
      startDatetime: e.startDatetime,
      openDatetime: e.openDatetime,
      status: e.status,
      totalSeats: e.totalSeats,
      showProgram: e.showProgram,
      attendanceFee: e.attendanceFee,
      afterPartyEnabled: e.afterPartyEnabled,
      afterPartyVenue: e.afterPartyVenue,
      afterPartyStartTime: e.afterPartyStartTime,
      afterPartyFee: e.afterPartyFee,
      paymentNote: e.paymentNote,
    },
  };
}

export function invitationSummaryByToken(plan: QueryPlan, token: string) {
  const inv = plan.invitations.find((i) => i.token === token);
  if (!inv) return undefined;
  const e = eventOf(plan, inv.eventId);
  return {
    status: inv.status,
    invalidatedAt: inv.invalidatedAt,
    event: { name: e.name, startDatetime: e.startDatetime, status: e.status },
  };
}

export function performerInvitationByToken(plan: QueryPlan, token: string) {
  const pi = plan.performerInvitations.find((p) => p.token === token);
  if (!pi) return undefined;
  const e = eventOf(plan, pi.eventId);
  return {
    id: pi.id,
    token: pi.token,
    displayName: pi.displayName,
    inviterDisplayName:
      pi.inviterDisplayName === null
        ? null
        : inviterName(plan, pi.issuerId, pi.inviterDisplayName),
    status: pi.status,
    acceptedByUserId: pi.acceptedByUserId,
    event: {
      id: e.id,
      name: e.name,
      venue: e.venue,
      address: e.address,
      startDatetime: e.startDatetime,
      openDatetime: e.openDatetime,
      status: e.status,
    },
  };
}

export function rosterItem(plan: QueryPlan, inv: PInvitation) {
  return {
    id: inv.id,
    guestName: inv.guestName,
    inviterDisplayName: inviterName(plan, inv.issuerId, inv.inviterDisplayName),
    status: inv.status,
    checkedIn: inv.checkedIn,
    checkedInAt: inv.checkedInAt,
    afterPartyAttendance: inv.afterPartyAttendance,
    paymentMethod: inv.paymentMethod,
    ...receiptsOf(inv),
    companions: companionsOf(inv),
    invalidated: inv.invalidatedAt !== null,
  };
}

export function adminDetail(plan: QueryPlan, inv: PInvitation) {
  return {
    id: inv.id,
    token: inv.token,
    guestName: inv.guestName,
    guestEmail: inv.guestEmail,
    status: inv.status,
    invalidatedAt: inv.invalidatedAt,
    respondedAt: inv.respondedAt,
    memberId: memberIdOf(plan, inv),
    inviterDisplayName: inviterName(plan, inv.issuerId, inv.inviterDisplayName),
    createdAt: inv.createdAt,
    checkedIn: inv.checkedIn,
    checkedInAt: inv.checkedInAt,
    afterPartyAttendance: inv.afterPartyAttendance,
    paymentMethod: inv.paymentMethod,
    ...receiptsOf(inv),
    companions: companionsOf(inv),
    companionCount: inv.companions.length,
    afterPartyCompanionCount: inv.companions.filter(
      (c) => c.afterPartyAttending,
    ).length,
  };
}

export function invitationById(plan: QueryPlan, id: string) {
  const inv = plan.invitations.find((i) => i.id === id);
  if (!inv) throw new Error(`model: no invitation ${id}`);
  return inv;
}

// ============================================================
// R5 見られる範囲
// ============================================================

/** getInvitationForAdmin が開ける招待か（開けるなら招待の id、開けないなら null） */
export function adminVisible(
  plan: QueryPlan,
  eventId: string,
  invitationId: string,
  userId: string,
): string | null {
  const viewer = plan.members.find(
    (m) => m.eventId === eventId && m.userId === userId && !m.removed,
  );
  const inv = plan.invitations.find(
    (i) => i.id === invitationId && i.eventId === eventId,
  );
  if (!viewer || !inv) return null;
  if (viewer.role === "organizer" || memberIdOf(plan, inv) === viewer.id)
    return inv.id;
  return null;
}

/** 受付の一覧の範囲。all（memberId null）は全件、own は出席の招待を全員分と、自分が発行したもの */
export function rosterIds(
  plan: QueryPlan,
  eventId: string,
  memberId: string | null,
): string[] {
  return invitationsOf(plan, eventId)
    .filter(
      (i) =>
        memberId === null || isAttending(i) || memberIdOf(plan, i) === memberId,
    )
    .map((i) => i.id);
}
