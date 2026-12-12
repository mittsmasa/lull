/*
 * この oracle は、画面が読む集計と行が、DB に置いた行のとおりに返ることを保証する。
 * test DB に会・メンバー・招待・同伴者・受領・演目・出演者招待を置き、
 * src/lib/queries の events.ts・members.ts・programs.ts・invitations.ts の読み取り
 * を呼んで、返り値を行から作ったモデルと比べる。
 *
 * ```ts
 * await getEventStats(eventId)        // → 出席は「出席で無効化されていない招待」の本人 + 同伴者
 * await getCheckInSummary(eventId)    // → 同じ定義の出席と来場
 * await getEventsByUserId(userId)     // → 終了以外を開始日時の昇順、そのあと終了を降順
 * await getInvitationByToken(token)   // → 発行者が外されていれば「発行時の名前（削除済み）」
 * await getInvitationForAdmin({ eventId, invitationId, userId })
 *   // → 主催者か発行者本人だけが開ける。URL の会と違う招待は null
 * ```
 *
 * 間違えやすいのは「出席」の数え方。出席のまま無効化された招待は、action では作れない
 * が DB には置ける。ホームの数（getEventStats）と受付の数（getCheckInSummary）と座席
 * （getSeatSummary）が別の定義で数えると、同じ会で出席の人数が画面ごとに食い違う。
 *
 * 動く部品は 3 つ。会ごとの出席（出席で無効化されていない招待と、その同伴者）。
 * 発行者（招待を発行したメンバー。外すと memberId が null になり、名前は発行時の
 * スナップショットに戻る）。見る人（ユーザーがその会のメンバーか、役割は何か）。
 *
 * 法則は 5 つ。
 * R1 集計：どの DB の状態でも、集計の数はその会の行を数えた値と一致する。出席は
 *    出席で無効化されていない招待の本人と同伴者。getEventStats の各項目、一覧カードの
 *    演目数・出席・来場、getCheckInSummary、getSeatSummary（残りは座席数 − 消費。負も
 *    ある。無制限なら null）、countInvitationsIssuedBy（無効化を含む）。getConsumedSeats
 *    に transaction を渡すと、その中で書いてまだ commit していない出席も数える。ほかの
 *    会の行は数えない。
 * R2 イベント一覧：getEventsByUserId は、ユーザーがメンバーの会だけを役割つきで返す。
 *    終了以外を開始日時の昇順、そのあと終了を降順に並べる。
 * R3 行の写し：id・token・会で引くクエリは、条件に合う行だけを保存した値のまま返し、
 *    無ければ undefined。演目は sortOrder、次に作成順。曲は sortOrder 順。担当演目数は
 *    その会の演目への割り当ての数。
 * R4 発行者名：発行したメンバーがいれば今の表示名、外されていれば発行時の名前に
 *    「（削除済み）」。発行時の名前が無い出演者招待は null。
 * R5 見られる範囲：getInvitationForAdmin は、URL の会のメンバーで、招待がその会のもの
 *    で、主催者か発行者本人のときだけ返す。getReceptionRoster の own は、出席の招待を
 *    全員分と、自分が発行したものだけ。all はその会の全件。
 * 法則が破れると、ホームと受付で出席の人数がずれる、ほかの出演者が発行した招待の
 * 中身（ゲストの名前とメール）が見える、外したメンバーの名前が招待状に出続ける、と
 * いったことが起きる。
 *
 * 履歴は、会 1〜3 件それぞれに、メンバー（ユーザー 3 人から、外すものもある）・招待
 * （状態・無効化・来場・懇親会・同伴者・受領）・演目（曲と出演者）・出演者招待を置いた
 * もの。モデル（queries.oracle.model.ts）は行に id と時刻を振り、法則の文から各クエリ
 * の返り値を出す。お金は支払いの oracle のモデルで出す。Driver は履歴ごとに DB を
 * 空にして行を置き、外すメンバーを最後に消してから、すべての会・ユーザー・招待・
 * メンバーについて、その法則が比べる種類のクエリだけを呼び、返り値をそのまま記録する。
 * R1 では最後に会ごとに、transaction の中で出席の招待（同伴者 1 人）を書いて
 * getConsumedSeats に tx を渡して数え、rollback で戻す。Check は法則ごとに、記録と
 * 期待値に同じ射影（数・行・名前・id）を当てて比べる。順を問わない一覧（メンバー・
 * 招待・出演者・同じ sortOrder の曲・同じ開始日時の会）は id で並べ直して比べ、並びを
 * 約束する一覧はその並びの規則も確かめる。
 *
 * 限界：同じ受領日時の受領の並び（支払いの oracle が見る）は扱わない。受領日時は
 * どれも違う値にしている。読み取りだけを見て、書き込みの action は呼ばない。tx の中で
 * 書くのは出席の招待 1 件（同伴者 1 人）だけで、並行する別の transaction は扱わない。
 */
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type {
  ConstructedHistory,
  Observation,
  Verdict,
} from "@tanstack/oracles";
import { eq, TransactionRollbackError } from "drizzle-orm";
import fc from "fast-check";
import { db } from "@/db";
import {
  companions,
  eventMembers,
  events,
  invitations,
  payments,
  performerInvitations,
  programPerformers,
  programPieces,
  programs,
} from "@/db/schema";
import {
  getEventDetail,
  getEventMembership,
  getEventStats,
  getEventsByUserId,
} from "@/lib/queries/events";
import {
  countInvitationsIssuedBy,
  getCheckInSummary,
  getConsumedSeats,
  getEventForInvitationManagement,
  getInvitationByToken,
  getInvitationForAdmin,
  getInvitationSummaryByToken,
  getInvitationsByEventId,
  getReceptionRoster,
  getSeatSummary,
} from "@/lib/queries/invitations";
import {
  getEventForMemberManagement,
  getEventMembers,
  getPerformerInvitationByToken,
  getPerformerInvitations,
} from "@/lib/queries/members";
import {
  getEventForProgramManagement,
  getEventMembersForSelect,
  getProgramsByEventId,
} from "@/lib/queries/programs";
import { createUser } from "../db/factories";
import { resetDb } from "../db/reset";
import {
  adminDetail,
  adminVisible,
  cardFigures,
  checkInSummary,
  eventDetail,
  eventForInvitations,
  eventForMembers,
  eventForPrograms,
  eventMembers as modelEventMembers,
  eventStats,
  eventsOfUser,
  invitationById,
  invitationByToken,
  invitationList,
  invitationSummaryByToken,
  issuedBy,
  listBefore,
  memberOptions,
  membership,
  MISSING,
  performerInvitationByToken,
  performerInvitationList,
  programList,
  type QueryPlan,
  resolveWorld,
  rosterIds,
  rosterItem,
  seatSummary,
  USER_IDS,
  type WEvent,
  type World,
} from "./queries.oracle.model";

// ============================================================
// 履歴の文法
// ============================================================

const memberArb = fc.record({
  user: fc.nat({ max: 2 }),
  role: fc.constantFrom<"organizer" | "performer">("organizer", "performer"),
  name: fc.nat({ max: 2 }),
  removed: fc.oneof(
    { arbitrary: fc.constant(false), weight: 4 },
    { arbitrary: fc.constant(true), weight: 1 },
  ),
});

const invitationArb = fc.record({
  issuer: fc.nat({ max: 3 }),
  snapshot: fc.nat({ max: 1 }),
  status: fc.constantFrom<"pending" | "accepted" | "declined">(
    "pending",
    "accepted",
    "declined",
  ),
  invalidated: fc.oneof(
    { arbitrary: fc.constant(false), weight: 3 },
    { arbitrary: fc.constant(true), weight: 1 },
  ),
  responded: fc.boolean(),
  guestNamed: fc.boolean(),
  checkedIn: fc.boolean(),
  afterParty: fc.constantFrom<"attending" | "declined" | null>(
    "attending",
    "declined",
    null,
  ),
  paymentMethod: fc.constantFrom<"prepaid" | "onsite" | null>(
    "prepaid",
    "onsite",
    null,
  ),
  companions: fc.array(
    fc.record({ checkedIn: fc.boolean(), afterParty: fc.boolean() }),
    { maxLength: 2 },
  ),
  payments: fc.array(
    fc.record({
      amount: fc.constantFrom(500, 1000, 3000),
      voided: fc.boolean(),
    }),
    { maxLength: 2 },
  ),
});

const programArb = fc.record({
  sortOrder: fc.integer({ min: 1, max: 3 }),
  type: fc.constantFrom<"performance" | "intermission" | "greeting" | "other">(
    "performance",
    "intermission",
    "greeting",
    "other",
  ),
  scheduled: fc.boolean(),
  pieces: fc.array(
    fc.record({
      sortOrder: fc.integer({ min: 1, max: 2 }),
      composed: fc.boolean(),
    }),
    { maxLength: 3 },
  ),
  performers: fc.array(fc.nat({ max: 8 }), { maxLength: 2 }),
});

const performerInvitationArb = fc.record({
  status: fc.constantFrom<"pending" | "accepted" | "invalidated">(
    "pending",
    "accepted",
    "invalidated",
  ),
  issuer: fc.nat({ max: 3 }),
  snapshotted: fc.boolean(),
  acceptedBy: fc.nat({ max: 2 }),
});

const eventArb: fc.Arbitrary<WEvent> = fc.record({
  status: fc.constantFrom<"draft" | "published" | "ongoing" | "finished">(
    "draft",
    "published",
    "ongoing",
    "finished",
  ),
  day: fc.nat({ max: 2 }),
  totalSeats: fc.oneof(
    { arbitrary: fc.constant(null), weight: 1 },
    { arbitrary: fc.integer({ min: 0, max: 6 }), weight: 3 },
  ),
  attendanceFee: fc.constantFrom(0, 1000),
  afterPartyEnabled: fc.boolean(),
  afterPartyFee: fc.constantFrom(0, 3000),
  showProgram: fc.boolean(),
  members: fc.array(memberArb, { maxLength: 3 }),
  invitations: fc.array(invitationArb, { maxLength: 4 }),
  programs: fc.array(programArb, { maxLength: 3 }),
  performerInvitations: fc.array(performerInvitationArb, { maxLength: 2 }),
});

const worldArb: fc.Arbitrary<World> = fc.record({
  events: fc.array(eventArb, { minLength: 1, maxLength: 3 }),
});

// ============================================================
// Driver
// ============================================================

/** undefined は記録できないので、印に置き換える（モデルの側も同じ印を使う） */
const NONE = "<undefined>";
const none = (value: unknown) => (value === undefined ? NONE : value);

/** モデルの行を、本番と同じ表にそのまま置く */
async function seed(plan: QueryPlan): Promise<void> {
  for (const id of USER_IDS) await createUser({ id });
  for (const e of plan.events) await db.insert(events).values(e);
  for (const { removed: _removed, ...m } of plan.members)
    await db.insert(eventMembers).values(m);
  for (const inv of plan.invitations) {
    const {
      issuerId,
      companions: companionRows,
      payments: paymentRows,
      ...row
    } = inv;
    await db.insert(invitations).values({ ...row, memberId: issuerId });
    for (const c of companionRows)
      await db.insert(companions).values({ ...c, invitationId: inv.id });
    for (const p of paymentRows)
      await db.insert(payments).values({ ...p, invitationId: inv.id });
  }
  // 演目と曲は、並べ方の規則が効くように、作成順・sortOrder 順と逆に置く
  for (const p of [...plan.programs].reverse()) {
    const { pieces, performers, ...row } = p;
    await db.insert(programs).values(row);
    for (const pc of [...pieces].reverse())
      await db.insert(programPieces).values({ ...pc, programId: p.id });
    for (const a of performers)
      await db
        .insert(programPerformers)
        .values({ id: a.id, programId: p.id, memberId: a.memberId });
  }
  for (const { issuerId, ...pi } of plan.performerInvitations)
    await db
      .insert(performerInvitations)
      .values({ ...pi, inviterMemberId: issuerId });
  // メンバーを外す（招待の発行者は外部キーの set null で外れる）
  for (const m of plan.members.filter((x) => x.removed))
    await db.delete(eventMembers).where(eq(eventMembers.id, m.id));
}

/** 会の id の一覧（無い会の id を 1 つ足す） */
const eventIds = (plan: QueryPlan) => [
  ...plan.events.map((e) => e.id),
  MISSING,
];

/** 招待を「別の会」で開くときの会（次の会、1 件だけなら無い会） */
function otherEventOf(plan: QueryPlan, eventId: string): string {
  const ids = plan.events.map((e) => e.id);
  return ids.length === 1
    ? MISSING
    : ids[(ids.indexOf(eventId) + 1) % ids.length];
}

/** transaction の中で書く、まだ commit しない出席の招待の id */
const UNCOMMITTED = "inv-uncommitted";

/**
 * transaction の中で出席の招待（同伴者 1 人）を書き、その tx を渡して座席の消費を数える。
 * 書いた行は rollback で戻すので、ほかの観測の DB の状態は変わらない
 */
async function consumedInTransaction(eventId: string): Promise<number> {
  let consumed: number | undefined;
  try {
    await db.transaction(async (tx) => {
      await tx.insert(invitations).values({
        id: UNCOMMITTED,
        token: UNCOMMITTED,
        eventId,
        status: "accepted",
        inviterDisplayName: "書きかけ",
      });
      await tx
        .insert(companions)
        .values({ invitationId: UNCOMMITTED, name: "書きかけの同伴者" });
      consumed = await getConsumedSeats(eventId, tx);
      tx.rollback();
    });
  } catch (error) {
    if (!(error instanceof TransactionRollbackError)) throw error;
  }
  if (consumed === undefined)
    throw new Error("transaction の中で数えられなかった");
  return consumed;
}

/** 法則が比べる種類（射影の表にある checkpoint）のクエリだけを流す */
const driverOf =
  (projections: Projections) =>
  async (
    plan: QueryPlan,
    observe: (checkpoint: string, value: unknown) => void,
  ): Promise<void> => {
    try {
      await resetDb();
      await seed(plan);
      const record = async (
        checkpoint: Checkpoint,
        read: () => Promise<unknown>,
      ) => {
        if (projections[kindOf(checkpoint)])
          observe(checkpoint, none(await read()));
      };

      for (const u of USER_IDS)
        await record(`events:${u}`, () => getEventsByUserId(u));
      for (const e of eventIds(plan)) {
        const totalSeats = plan.events.find((x) => x.id === e)?.totalSeats ?? 5;
        await record(`detail:${e}`, () => getEventDetail(e));
        await record(`forMembers:${e}`, () => getEventForMemberManagement(e));
        await record(`forPrograms:${e}`, () => getEventForProgramManagement(e));
        await record(`forInvitations:${e}`, () =>
          getEventForInvitationManagement(e),
        );
        await record(`stats:${e}`, () => getEventStats(e));
        await record(`checkin:${e}`, () => getCheckInSummary(e));
        await record(`seat:${e}`, () => getSeatSummary(e, totalSeats));
        await record(`members:${e}`, () => getEventMembers(e));
        await record(`options:${e}`, () => getEventMembersForSelect(e));
        await record(`perfInvs:${e}`, () => getPerformerInvitations(e));
        await record(`programs:${e}`, () => getProgramsByEventId(e));
        await record(`invitations:${e}`, () => getInvitationsByEventId(e));
        await record(`rosterAll:${e}`, () =>
          getReceptionRoster(e, { scope: "all" }),
        );
        for (const u of USER_IDS)
          await record(`membership:${e}:${u}`, () => getEventMembership(e, u));
        for (const m of plan.members) {
          await record(`issued:${e}:${m.id}`, () =>
            countInvitationsIssuedBy(e, m.id),
          );
          if (m.eventId === e)
            await record(`rosterOwn:${e}:${m.id}`, () =>
              getReceptionRoster(e, { scope: "own", memberId: m.id }),
            );
        }
      }
      for (const inv of [
        ...plan.invitations,
        { token: MISSING, id: MISSING },
      ]) {
        await record(`byToken:${inv.token}`, () =>
          getInvitationByToken(inv.token),
        );
        await record(`summary:${inv.token}`, () =>
          getInvitationSummaryByToken(inv.token),
        );
      }
      for (const inv of plan.invitations)
        for (const e of [inv.eventId, otherEventOf(plan, inv.eventId)])
          for (const u of USER_IDS)
            await record(`admin:${e}:${inv.id}:${u}`, () =>
              getInvitationForAdmin({
                eventId: e,
                invitationId: inv.id,
                userId: u,
              }),
            );
      for (const pi of [...plan.performerInvitations, { token: MISSING }])
        await record(`perfByToken:${pi.token}`, () =>
          getPerformerInvitationByToken(pi.token),
        );
      for (const e of plan.events)
        await record(`seatInTx:${e.id}`, () => consumedInTransaction(e.id));
    } catch (error) {
      observe(
        "error",
        error instanceof Error ? error.message : JSON.stringify(error),
      );
    }
  };

// ============================================================
// モデル：チェックポイントごとに、クエリが返すべき値
// ============================================================

type Expected = Readonly<Record<string, unknown>>;

function expectedQueries(plan: QueryPlan): Expected {
  const owed: Record<string, unknown> = {};
  const put = (checkpoint: Checkpoint, value: unknown) => {
    owed[checkpoint] = none(value);
  };
  for (const u of USER_IDS)
    put(
      `events:${u}`,
      eventsOfUser(plan, u).map((row) => ({
        ...row,
        ...cardFigures(plan, row.id),
      })),
    );
  for (const e of eventIds(plan)) {
    const totalSeats = plan.events.find((x) => x.id === e)?.totalSeats ?? 5;
    put(`detail:${e}`, eventDetail(plan, e));
    put(`forMembers:${e}`, eventForMembers(plan, e));
    put(`forPrograms:${e}`, eventForPrograms(plan, e));
    put(`forInvitations:${e}`, eventForInvitations(plan, e));
    put(`stats:${e}`, eventStats(plan, e));
    put(`checkin:${e}`, checkInSummary(plan, e));
    put(`seat:${e}`, seatSummary(plan, e, totalSeats));
    // transaction の中で書いた出席（本人と同伴者 1 人）も、その tx で数えれば消費に入る
    if (e !== MISSING)
      put(`seatInTx:${e}`, seatSummary(plan, e, null).consumed + 2);
    put(`members:${e}`, modelEventMembers(plan, e));
    put(`options:${e}`, memberOptions(plan, e));
    put(`perfInvs:${e}`, performerInvitationList(plan, e));
    put(`programs:${e}`, programList(plan, e));
    put(`invitations:${e}`, invitationList(plan, e));
    put(
      `rosterAll:${e}`,
      rosterIds(plan, e, null).map((id) =>
        rosterItem(plan, invitationById(plan, id)),
      ),
    );
    for (const u of USER_IDS)
      put(`membership:${e}:${u}`, membership(plan, e, u));
    for (const m of plan.members) {
      put(`issued:${e}:${m.id}`, issuedBy(plan, e, m.id));
      if (m.eventId === e)
        put(
          `rosterOwn:${e}:${m.id}`,
          rosterIds(plan, e, m.id).map((id) =>
            rosterItem(plan, invitationById(plan, id)),
          ),
        );
    }
  }
  for (const token of [...plan.invitations.map((i) => i.token), MISSING]) {
    put(`byToken:${token}`, invitationByToken(plan, token));
    put(`summary:${token}`, invitationSummaryByToken(plan, token));
  }
  for (const inv of plan.invitations)
    for (const e of [inv.eventId, otherEventOf(plan, inv.eventId)])
      for (const u of USER_IDS) {
        const id = adminVisible(plan, e, inv.id, u);
        put(
          `admin:${e}:${inv.id}:${u}`,
          id === null ? null : adminDetail(plan, inv),
        );
      }
  for (const token of [
    ...plan.performerInvitations.map((p) => p.token),
    MISSING,
  ])
    put(`perfByToken:${token}`, performerInvitationByToken(plan, token));
  return owed;
}

// ============================================================
// Check
// ============================================================

type Row = Record<string, unknown>;
/** checkpoint の種類。1 つのクエリに 1 つ */
type Kind =
  | "events"
  | "detail"
  | "forMembers"
  | "forPrograms"
  | "forInvitations"
  | "stats"
  | "checkin"
  | "seat"
  | "seatInTx"
  | "members"
  | "options"
  | "perfInvs"
  | "programs"
  | "invitations"
  | "rosterAll"
  | "rosterOwn"
  | "membership"
  | "issued"
  | "byToken"
  | "summary"
  | "admin"
  | "perfByToken";
const kindOf = (checkpoint: string) => checkpoint.split(":")[0] as Kind;
const asRows = (value: unknown): Row[] =>
  Array.isArray(value) ? (value as Row[]) : [];
const byId = (rows: Row[]) =>
  [...rows].sort((a, b) => String(a.id).localeCompare(String(b.id)));
const omit = (row: unknown, keys: string[]): unknown =>
  row !== null && typeof row === "object" && !Array.isArray(row)
    ? Object.fromEntries(
        Object.entries(row as Row).filter(([k]) => !keys.includes(k)),
      )
    : row;

type Projection = (value: unknown) => unknown;
/**
 * 法則ごとの射影の表。記録と期待値の両方に同じものを当てる。
 * driver（流すクエリ）と check（比べる値）はどちらもこの表から作る。表に無い種類は、
 * 流しも比べもしない
 */
type Projections = Readonly<Partial<Record<Kind, Projection>>>;

const asIs: Projection = (value) => value;
const rowsById: Projection = (value) => byId(asRows(value));

const FIGURES = ["programCount", "attendeeCount", "checkedInCount"];

const projectR1 = {
  stats: asIs,
  checkin: asIs,
  seat: asIs,
  seatInTx: asIs,
  issued: asIs,
  events: (value) =>
    byId(asRows(value)).map((r) => ({
      id: r.id,
      programCount: r.programCount,
      attendeeCount: r.attendeeCount,
      checkedInCount: r.checkedInCount,
    })),
} satisfies Projections;

const projectR2 = {
  events: (value) => byId(asRows(value)).map((r) => omit(r, FIGURES)),
} satisfies Projections;

const NAME = ["inviterDisplayName"];
/** 曲は sortOrder と id、出演者は id で並べ直す（同じ値どうしの順は約束しない） */
const canonicalProgram = (p: Row) => ({
  ...p,
  performers: byId(asRows(p.performers)),
  pieces: [...asRows(p.pieces)].sort(
    (a, b) =>
      Number(a.sortOrder) - Number(b.sortOrder) ||
      String(a.id).localeCompare(String(b.id)),
  ),
});

/** 発行者名（R4 が見る）を除いた招待 */
const invitationRow = (row: Row) => ({
  ...(omit(row, NAME) as Row),
  companions: byId(asRows(row.companions)),
});
const invitationRows: Projection = (value) =>
  byId(asRows(value)).map(invitationRow);
const oneInvitation: Projection = (value) =>
  value === null || value === NONE ? value : invitationRow(value as Row);

const projectR3 = {
  detail: asIs,
  forMembers: asIs,
  forPrograms: asIs,
  forInvitations: asIs,
  membership: asIs,
  summary: asIs,
  members: rowsById,
  options: rowsById,
  perfInvs: rowsById,
  programs: (value) => asRows(value).map(canonicalProgram),
  invitations: invitationRows,
  rosterAll: invitationRows,
  rosterOwn: invitationRows,
  byToken: oneInvitation,
  admin: oneInvitation,
  perfByToken: (value) => omit(value, NAME),
} satisfies Projections;

/** 行があればその列、無ければ（null・NONE）値のまま */
const fieldOf =
  (key: string): Projection =>
  (value) =>
    value !== null && typeof value === "object" ? (value as Row)[key] : value;
const inviterNames: Projection = (value) =>
  byId(asRows(value)).map((r) => [r.id, r.inviterDisplayName]);

const projectR4 = {
  invitations: inviterNames,
  rosterAll: inviterNames,
  rosterOwn: inviterNames,
  byToken: fieldOf("inviterDisplayName"),
  admin: fieldOf("inviterDisplayName"),
  perfByToken: fieldOf("inviterDisplayName"),
} satisfies Projections;

const sortedIds: Projection = (value) =>
  asRows(value)
    .map((r) => String(r.id))
    .sort();

const projectR5 = {
  admin: fieldOf("id"),
  rosterAll: sortedIds,
  rosterOwn: sortedIds,
} satisfies Projections;

/** どれかの法則が比べる種類だけを checkpoint に使える。表に入れ忘れた種類は型検査で落ちる */
type ComparedKind =
  | keyof typeof projectR1
  | keyof typeof projectR2
  | keyof typeof projectR3
  | keyof typeof projectR4
  | keyof typeof projectR5;
type Checkpoint = `${ComparedKind}:${string}`;

function valueAt(
  observations: ReadonlyArray<Observation>,
  checkpoint: string,
): unknown {
  return observations.find((o) => o.checkpoint === checkpoint)?.value;
}

/** 並びを約束する一覧の並びの規則。破れていれば違反、守られていれば undefined */
function orderViolation(
  law: string,
  checkpoint: string,
  value: unknown,
): Verdict | undefined {
  const rows = asRows(value);
  const kind = kindOf(checkpoint);
  for (let i = 1; i < rows.length; i++) {
    const [a, b] = [rows[i - 1], rows[i]];
    if (
      kind === "events" &&
      !listBefore(
        a as { status: string; startDatetime: string },
        b as { status: string; startDatetime: string },
      )
    )
      return violation(
        checkpoint,
        `${String(a.id)} が ${String(b.id)} より前にある`,
        law,
      );
  }
  if (kind === "programs")
    for (const p of rows) {
      const pieces = asRows(p.pieces);
      for (let j = 1; j < pieces.length; j++)
        if (Number(pieces[j - 1].sortOrder) > Number(pieces[j].sortOrder))
          return violation(
            checkpoint,
            `演目 ${String(p.id)} の曲が sortOrder 順でない`,
            law,
          );
    }
  return undefined;
}

/** 法則が流すクエリのどれかが例外を投げた履歴は違反。そのあと射影の表にある checkpoint を全部比べる */
function checkLaw(
  law: string,
  projections: Projections,
  ordered: ReadonlyArray<Kind>,
): (
  plan: QueryPlan,
  observations: ReadonlyArray<Observation>,
  expected: Expected,
) => Verdict {
  return (_plan, observations, expected) => {
    const error = valueAt(observations, "error");
    if (error !== undefined)
      return violation(
        "error",
        `本番が例外を投げた: ${JSON.stringify(error)}`,
        law,
      );
    for (const [checkpoint, owed] of Object.entries(expected)) {
      const kind = kindOf(checkpoint);
      const project = projections[kind];
      if (!project) continue;
      const seen = valueAt(observations, checkpoint);
      const verdict =
        differs(checkpoint, law, project(seen), project(owed)) ??
        (ordered.includes(kind)
          ? orderViolation(law, checkpoint, seen)
          : undefined);
      if (verdict) return verdict;
    }
    return pass;
  };
}

/** driver と check を同じ射影の表から作り、流すクエリと比べる値がずれないようにする */
const driveAndCheck = (
  law: string,
  projections: Projections,
  ordered: ReadonlyArray<Kind>,
) => ({
  driver: driverOf(projections),
  check: checkLaw(law, projections, ordered),
});

// ============================================================
// Reach
// ============================================================

const STATES = {
  invalidatedAttending:
    "出席のまま無効化された招待（同伴者・来場・懇親会つき）がある",
  refundPending: "欠席の招待に受領が残り、取り消した受領もある",
  overbooked: "消費が座席数を超えている",
  startTie: "同じ開始日時の会が、同じユーザーの一覧に並ぶ",
  finishedMixed:
    "終了した会（開始日の違う 2 件）と終了していない会が、同じユーザーの一覧に並ぶ",
  programTie: "同じ sortOrder の演目と、同じ sortOrder の曲がある",
  crossEventPerformer: "ほかの会の演目に割り当てられたメンバーがいる",
  removedIssuer: "発行者が外された招待がある",
  liveIssuer: "発行者がいる招待（今の名前と発行時の名前が違う）がある",
  performerNoSnapshot: "発行時の名前の無い出演者招待がある",
  performerRemovedIssuer: "発行者が外された出演者招待がある",
  otherPerformer: "同じ会のほかの出演者が招待を開こうとする",
  wrongEvent: "ほかの会の主催者が、自分の会の URL で招待を開こうとする",
  stranger: "その会のメンバーでない人が招待を開こうとする",
  ownHidesOthers: "own の受付一覧から、ほかの人の欠席・未回答が外れる",
} as const;
type StateName = (typeof STATES)[keyof typeof STATES];
const ALL_STATES = Object.values(STATES) as StateName[];

function reached(plan: QueryPlan): Iterable<string> {
  const states = new Set<StateName>();
  const live = plan.members.filter((m) => !m.removed);
  const add = (state: StateName, when: boolean) => {
    if (when) states.add(state);
  };
  add(
    STATES.invalidatedAttending,
    plan.invitations.some(
      (i) =>
        i.status === "accepted" &&
        i.invalidatedAt !== null &&
        i.companions.length > 0,
    ),
  );
  add(
    STATES.refundPending,
    plan.events.some(
      (e) => eventStats(plan, e.id).money.refundPendingCount > 0,
    ) &&
      plan.invitations.some((i) => i.payments.some((p) => p.voidedAt !== null)),
  );
  add(
    STATES.overbooked,
    plan.events.some(
      (e) =>
        e.totalSeats !== null &&
        cardFigures(plan, e.id).attendeeCount > e.totalSeats,
    ),
  );
  for (const u of USER_IDS) {
    const rows = eventsOfUser(plan, u);
    add(
      STATES.startTie,
      rows.some((a, i) =>
        rows.some(
          (b, j) =>
            i < j &&
            a.startDatetime === b.startDatetime &&
            (a.status === "finished") === (b.status === "finished"),
        ),
      ),
    );
    const finished = rows.filter((r) => r.status === "finished");
    add(
      STATES.finishedMixed,
      finished.length < rows.length &&
        new Set(finished.map((r) => r.startDatetime)).size >= 2,
    );
  }
  for (const e of plan.events) {
    const ps = plan.programs.filter((p) => p.eventId === e.id);
    add(
      STATES.programTie,
      new Set(ps.map((p) => p.sortOrder)).size < ps.length &&
        ps.some(
          (p) =>
            new Set(p.pieces.map((x) => x.sortOrder)).size < p.pieces.length,
        ),
    );
  }
  add(
    STATES.crossEventPerformer,
    plan.programs.some((p) =>
      p.performers.some(
        (a) =>
          plan.members.find((m) => m.id === a.memberId)?.eventId !== p.eventId,
      ),
    ),
  );
  const removed = (id: string | null) =>
    plan.members.some((m) => m.id === id && m.removed);
  add(
    STATES.removedIssuer,
    plan.invitations.some((i) => removed(i.issuerId)),
  );
  add(
    STATES.liveIssuer,
    plan.invitations.some((i) =>
      live.some(
        (m) => m.id === i.issuerId && m.displayName !== i.inviterDisplayName,
      ),
    ),
  );
  add(
    STATES.performerNoSnapshot,
    plan.performerInvitations.some((p) => p.inviterDisplayName === null),
  );
  add(
    STATES.performerRemovedIssuer,
    plan.performerInvitations.some((p) => removed(p.issuerId)),
  );
  for (const inv of plan.invitations) {
    const issuer = live.find((m) => m.id === inv.issuerId);
    add(
      STATES.otherPerformer,
      live.some(
        (m) =>
          m.eventId === inv.eventId &&
          m.role === "performer" &&
          m.id !== issuer?.id,
      ),
    );
    add(
      STATES.wrongEvent,
      live.some(
        (m) =>
          m.eventId !== inv.eventId &&
          m.role === "organizer" &&
          m.eventId === otherEventOf(plan, inv.eventId),
      ),
    );
    add(
      STATES.stranger,
      USER_IDS.some(
        (u) => !live.some((m) => m.eventId === inv.eventId && m.userId === u),
      ),
    );
  }
  add(
    STATES.ownHidesOthers,
    live.some((m) =>
      plan.invitations.some(
        (i) =>
          i.eventId === m.eventId &&
          !(i.status === "accepted" && i.invalidatedAt === null) &&
          live.find((x) => x.id === i.issuerId)?.id !== m.id,
      ),
    ),
  );
  return states;
}

// ============================================================
// 状態に入る構成済み履歴
// ============================================================

const baseEvent: WEvent = {
  status: "published",
  day: 0,
  totalSeats: 6,
  attendanceFee: 1000,
  afterPartyEnabled: true,
  afterPartyFee: 3000,
  showProgram: true,
  members: [],
  invitations: [],
  programs: [],
  performerInvitations: [],
};

const invitation = (
  overrides: Partial<WEvent["invitations"][number]>,
): WEvent["invitations"][number] => ({
  issuer: 0,
  snapshot: 0,
  status: "accepted",
  invalidated: false,
  responded: true,
  guestNamed: true,
  checkedIn: false,
  afterParty: null,
  paymentMethod: null,
  companions: [],
  payments: [],
  ...overrides,
});

/** 集計の端：出席のまま無効化、返金待ち、座席超過、同伴者まで来場した組 */
const COUNTING: World = {
  events: [
    {
      ...baseEvent,
      totalSeats: 1,
      members: [{ user: 0, role: "organizer", name: 0, removed: false }],
      invitations: [
        invitation({
          invalidated: true,
          checkedIn: true,
          afterParty: "attending",
          companions: [{ checkedIn: true, afterParty: true }],
        }),
        invitation({
          checkedIn: true,
          afterParty: "attending",
          companions: [{ checkedIn: false, afterParty: true }],
          payments: [{ amount: 3000, voided: false }],
        }),
        invitation({
          status: "declined",
          payments: [
            { amount: 1000, voided: false },
            { amount: 500, voided: true },
          ],
        }),
        invitation({
          checkedIn: true,
          companions: [{ checkedIn: true, afterParty: false }],
        }),
      ],
    },
  ],
};

/** 一覧の並び：同じ開始日時の 2 件、開始日の違う終了 2 件 */
const LISTING: World = {
  events: [
    {
      ...baseEvent,
      day: 1,
      members: [{ user: 0, role: "organizer", name: 0, removed: false }],
    },
    {
      ...baseEvent,
      day: 1,
      status: "draft",
      members: [{ user: 0, role: "performer", name: 1, removed: false }],
    },
    {
      ...baseEvent,
      day: 0,
      status: "finished",
      members: [{ user: 0, role: "performer", name: 2, removed: false }],
    },
  ],
};

/** 行の写しと発行者名：演目と曲の同順位、ほかの会のメンバーの割り当て、外された発行者 */
const ROWS: World = {
  events: [
    {
      ...baseEvent,
      members: [
        { user: 0, role: "organizer", name: 0, removed: false },
        { user: 1, role: "performer", name: 1, removed: true },
      ],
      invitations: [
        invitation({ issuer: 0, snapshot: 1 }),
        invitation({ issuer: 1, status: "pending" }),
      ],
      programs: [
        {
          sortOrder: 2,
          type: "performance",
          scheduled: true,
          pieces: [
            { sortOrder: 2, composed: true },
            { sortOrder: 1, composed: false },
            { sortOrder: 1, composed: true },
          ],
          performers: [1],
        },
        {
          sortOrder: 2,
          type: "intermission",
          scheduled: false,
          pieces: [],
          performers: [0],
        },
      ],
      performerInvitations: [
        { status: "pending", issuer: 1, snapshotted: true, acceptedBy: 0 },
        { status: "accepted", issuer: 0, snapshotted: false, acceptedBy: 2 },
      ],
    },
    {
      ...baseEvent,
      day: 2,
      members: [{ user: 2, role: "performer", name: 2, removed: false }],
    },
  ],
};

/** 見られる範囲：ほかの出演者、ほかの会の主催者、メンバーでない人、own の一覧 */
const VIEWING: World = {
  events: [
    {
      ...baseEvent,
      members: [
        { user: 0, role: "performer", name: 0, removed: false },
        { user: 1, role: "performer", name: 1, removed: false },
      ],
      invitations: [
        invitation({ issuer: 0, status: "declined" }),
        invitation({ issuer: 1, status: "pending" }),
        invitation({ issuer: 1 }),
      ],
    },
    {
      ...baseEvent,
      members: [{ user: 0, role: "organizer", name: 0, removed: false }],
      invitations: [invitation({ issuer: 0 })],
    },
  ],
};

const built =
  (world: World) =>
  (_g: World): World =>
    world;

const CONSTRUCTED = {
  counting: {
    name: "1 席の会に、無効化した出席・懇親会の出席・受領の残る欠席・同伴者まで来場した組を置く",
    enters: [
      STATES.invalidatedAttending,
      STATES.refundPending,
      STATES.overbooked,
    ],
    build: built(COUNTING),
  },
  listing: {
    name: "同じ日の会 2 件と、前の日に終わった会 1 件のメンバー",
    enters: [STATES.startTie],
    build: built(LISTING),
  },
  rows: {
    name: "同じ順位の演目と曲、外された出演者が発行した招待",
    enters: [
      STATES.programTie,
      STATES.crossEventPerformer,
      STATES.removedIssuer,
      STATES.liveIssuer,
      STATES.performerNoSnapshot,
      STATES.performerRemovedIssuer,
    ],
    build: built(ROWS),
  },
  viewing: {
    name: "出演者 2 人が発行した招待と、ほかの会の主催者",
    enters: [
      STATES.otherPerformer,
      STATES.wrongEvent,
      STATES.stranger,
      STATES.ownHidesOthers,
    ],
    build: built(VIEWING),
  },
} satisfies Record<string, ConstructedHistory<World>>;

/** 終了が 2 件要る状態は、一覧の履歴の下書きを、日の違う終了に置き換えて入る */
const LISTING_FINISHED: ConstructedHistory<World> = {
  name: "開催前の会 1 件と、日の違う終了 2 件のメンバー",
  enters: [STATES.finishedMixed],
  build: built({
    events: [
      LISTING.events[0],
      LISTING.events[2],
      {
        ...baseEvent,
        day: 2,
        status: "finished",
        members: [{ user: 0, role: "organizer", name: 0, removed: false }],
      },
    ],
  }),
};

/** 構成済み履歴の enters は、その法則が宣言した状態だけに絞る（ほかは measured で数える） */
function histories(
  states: ReadonlyArray<StateName>,
  constructed: ReadonlyArray<ConstructedHistory<World>>,
) {
  return {
    arbitrary: worldArb,
    states,
    measured: ALL_STATES.filter((state) => !states.includes(state)),
    runs: 15,
    fixedSeeds: [20261205],
    constructed: constructed.map((c) => ({
      ...c,
      enters: c.enters.filter((state) =>
        (states as ReadonlyArray<string>).includes(state),
      ),
    })),
  };
}

/** checkpoint の値を書き換えた trace を返す */
function corrupt(
  trace: ReadonlyArray<Observation>,
  checkpoint: string,
  change: (value: unknown) => unknown,
): ReadonlyArray<Observation> {
  return trace.map((o) =>
    o.checkpoint === checkpoint ? { ...o, value: change(o.value) } : o,
  );
}

const AUTHORITY_DECISION =
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: 法則 R1〜R5 を採用し、出席のまま無効化された招待はどの集計でも出席に数えない";
const LIMITS =
  "同じ受領日時の受領の並びは扱わない（受領日時はどれも違う値）。会は 3 件まで、会ごとにメンバー 3 人・招待 4 件・演目 3 件・出演者招待 2 件まで。読み取りだけを見る";

const shared = {
  resolve: resolveWorld,
  model: (plan: QueryPlan) => expectedQueries(plan),
  reached,
};

// ============================================================
// 法則
// ============================================================

oracleProperty({
  ...shared,
  id: "queries-R1-counts",
  law: {
    statement:
      "どの DB の状態でも、集計の数はその会の行を数えた値と一致する。出席は出席で無効化されていない招待の本人と同伴者。getEventStats の各項目、一覧カードの演目数・出席・来場、getCheckInSummary、getSeatSummary（残りは座席数 − 消費、無制限なら null）、countInvitationsIssuedBy（無効化を含む）。getConsumedSeats に transaction を渡すと、その中で書いてまだ commit していない出席も数える。ほかの会の行は数えない",
    authority: `src/lib/queries/events.ts の EventWithRole・EventStats の JSDoc と cardFigures のコメント（「無効化済みは除く」「getEventStats と同じ定義」）、src/lib/event-stats.ts の isActiveAttendance と toBillingRows のコメント、getSeatSummary・countInvitationsIssuedBy の JSDoc、getConsumedSeats の executor 引数（respondToInvitation と proxyChangeStatus が tx を渡して残席を判定する）。${AUTHORITY_DECISION}。Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-11: 演目の予定時刻は任意なので、getEventStats は予定時刻が未定の演目の数を返さない`,
    limits: LIMITS,
  },
  owns: [
    "src/lib/queries/events.ts#getEventStats",
    "src/lib/queries/events.ts#getEventsByUserId",
    "src/lib/queries/events.ts#cardFigures",
    "src/lib/queries/invitations.ts#getCheckInSummary",
    "src/lib/queries/invitations.ts#getSeatSummary",
    "src/lib/queries/invitations.ts#getConsumedSeats",
    "src/lib/queries/invitations.ts#countInvitationsIssuedBy",
  ],
  histories: histories(
    [STATES.invalidatedAttending, STATES.refundPending, STATES.overbooked],
    [CONSTRUCTED.counting],
  ),
  ...driveAndCheck("R1", projectR1, []),
  calibrations: [
    {
      name: "無効化した出席の同伴者を、出席予定の人数に数える",
      law: "R1",
      history: { constructed: CONSTRUCTED.counting.name },
      corrupt: (trace) =>
        corrupt(trace, "stats:ev0", (v) => ({
          ...(v as Row),
          expectedAttendees: Number((v as Row).expectedAttendees) + 2,
        })),
    },
    {
      name: "transaction の中で書いた出席を数えない",
      law: "R1",
      history: { constructed: CONSTRUCTED.counting.name },
      corrupt: (trace) => corrupt(trace, "seatInTx:ev0", (v) => Number(v) - 2),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "queries-R2-event-list",
  law: {
    statement:
      "getEventsByUserId は、ユーザーがメンバーの会だけを役割つきで返す。終了以外を開始日時の昇順、そのあと終了を降順に並べる。開始日時が同じ会どうしの順は問わない",
    authority: `src/lib/queries/events.ts getEventsByUserId の JSDoc「未終了: startDatetime 昇順 / finished: startDatetime 降順（末尾にまとめる）」と「ユーザーが関わるイベント一覧」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/queries/events.ts#getEventsByUserId"],
  histories: histories(
    [STATES.startTie, STATES.finishedMixed],
    [CONSTRUCTED.listing, LISTING_FINISHED],
  ),
  ...driveAndCheck("R2", projectR2, ["events"]),
  calibrations: [
    {
      name: "終了した会を、終了していない会より前に並べる",
      law: "R2",
      history: { constructed: LISTING_FINISHED.name },
      corrupt: (trace) =>
        corrupt(trace, "events:orc-u0", (v) => [...asRows(v)].reverse()),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "queries-R3-rows",
  law: {
    statement:
      "id・token・会で引くクエリは、条件に合う行だけを保存した値のまま返し、無ければ undefined。演目は sortOrder、次に作成順。曲は sortOrder 順（同じ値どうしは問わない）。メンバーの担当演目数はその会の演目への割り当ての数。メンバー・招待・出演者招待・出演者の一覧の順は問わない",
    authority: `src/lib/queries/{events,members,programs,invitations}.ts の各関数の JSDoc と戻り値の型のコメント（MemberWithUser.programCount「出演者として割り当てられた演目の数」など）、getProgramsByEventId の並べ方（sortOrder → createdAt、曲は sortOrder）。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/lib/queries/events.ts#getEventDetail",
    "src/lib/queries/events.ts#getEventMembership",
    "src/lib/queries/members.ts#getEventForMemberManagement",
    "src/lib/queries/members.ts#getEventMembers",
    "src/lib/queries/members.ts#getPerformerInvitations",
    "src/lib/queries/members.ts#getPerformerInvitationByToken",
    "src/lib/queries/programs.ts#getEventForProgramManagement",
    "src/lib/queries/programs.ts#getProgramsByEventId",
    "src/lib/queries/programs.ts#getEventMembersForSelect",
    "src/lib/queries/invitations.ts#getEventForInvitationManagement",
    "src/lib/queries/invitations.ts#getInvitationsByEventId",
    "src/lib/queries/invitations.ts#getInvitationByToken",
    "src/lib/queries/invitations.ts#getInvitationSummaryByToken",
    "src/lib/queries/invitations.ts#getReceptionRoster",
    "src/lib/queries/invitations.ts#getInvitationForAdmin",
  ],
  histories: histories(
    [STATES.programTie, STATES.crossEventPerformer],
    [CONSTRUCTED.rows],
  ),
  ...driveAndCheck("R3", projectR3, ["programs"]),
  calibrations: [
    {
      name: "招待一覧のゲストの名前を、ほかの招待のものと取り違える",
      law: "R3",
      history: { constructed: CONSTRUCTED.rows.name },
      corrupt: (trace) =>
        corrupt(trace, "invitations:ev0", (v) =>
          asRows(v).map((r) => ({ ...r, guestName: "取り違え" })),
        ),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "queries-R4-inviter-name",
  law: {
    statement:
      "招待と出演者招待の発行者名は、発行したメンバーがいれば今の表示名、外されていれば発行時の名前に「（削除済み）」を付けたもの。発行時の名前が無い出演者招待は null",
    authority: `src/lib/queries/invitations.ts resolveInviterDisplayName の JSDoc「メンバーが存在すれば現在の表示名、削除済みならスナップショット名にサフィックスを付与。招待元名を表示する全画面で同じ結果になるよう、必ずこの関数を通す」、PerformerInvitationForJoin.inviterDisplayName の JSDoc「列を足す前に発行した招待は null」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/lib/queries/invitations.ts#resolveInviterDisplayName",
    "src/lib/queries/invitations.ts#getInvitationsByEventId",
    "src/lib/queries/invitations.ts#getInvitationByToken",
    "src/lib/queries/invitations.ts#getReceptionRoster",
    "src/lib/queries/invitations.ts#getInvitationForAdmin",
    "src/lib/queries/members.ts#getPerformerInvitationByToken",
  ],
  histories: histories(
    [
      STATES.removedIssuer,
      STATES.liveIssuer,
      STATES.performerNoSnapshot,
      STATES.performerRemovedIssuer,
    ],
    [CONSTRUCTED.rows],
  ),
  ...driveAndCheck("R4", projectR4, []),
  calibrations: [
    {
      name: "外された発行者の招待に、発行時の名前だけを出す",
      law: "R4",
      history: { constructed: CONSTRUCTED.rows.name },
      corrupt: (trace) =>
        corrupt(trace, "byToken:tok-ev0-i1", (v) => ({
          ...(v as Row),
          inviterDisplayName: "森 由紀",
        })),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "queries-R5-visibility",
  law: {
    statement:
      "getInvitationForAdmin は、URL の会のメンバーで、招待がその会のもので、主催者か発行者本人のときだけ招待を返し、ほかは null。getReceptionRoster の own は、出席で無効化されていない招待を全員分と、自分が発行した招待だけを返す。all はその会の全件",
    authority: `src/lib/queries/invitations.ts getInvitationForAdmin の JSDoc（「別イベントの招待、メンバーでない人、同じイベントのほかの出演者が発行した招待は null」）、getReceptionRoster と ReceptionRosterViewer の JSDoc。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/lib/queries/invitations.ts#getInvitationForAdmin",
    "src/lib/queries/invitations.ts#getReceptionRoster",
  ],
  histories: histories(
    [
      STATES.otherPerformer,
      STATES.wrongEvent,
      STATES.stranger,
      STATES.ownHidesOthers,
    ],
    [CONSTRUCTED.viewing],
  ),
  ...driveAndCheck("R5", projectR5, []),
  calibrations: [
    {
      name: "ほかの出演者が発行した招待を開けてしまう",
      law: "R5",
      history: { constructed: CONSTRUCTED.viewing.name },
      corrupt: (trace) =>
        corrupt(trace, "admin:ev0:ev0-i1:orc-u0", () => ({ id: "ev0-i1" })),
    },
  ],
});
