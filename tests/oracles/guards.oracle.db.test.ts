/*
 * この oracle は、会を変える Server Action が、段階と役割の表のとおりに通るか断るかを
 * 決め、断ったときは DB を何も変えないことを保証する。主催者・出演者・ゲスト招待を
 * 発行した出演者・メンバーでない人・未ログインの人が、段階を変えながら操作を重ね、
 * 各操作の結果（通った・断った・ログインへ戻した）と、会の世界（段階・メンバー・
 * 出演者招待・演目・ゲスト招待とその来場記録・同伴者・受領、親を失った子の行）を
 * DB から読んで比べる。対象は events・performers・
 * program・invitations の action と、出演者招待の受諾（acceptPerformerInvitation）。
 *
 * ```ts
 * await updateEventStatus(eventId, "ongoing") // → published からだけ通る（主催者）
 * await removeMember(eventId, memberId)        // → draft / published で主催者だけ。演目に紐づく人は断る
 * await createProgram(eventId, input)          // → finished 以外でメンバーなら通る
 * await invalidateInvitation(eventId, id)      // → 主催者か、その招待を発行した出演者だけ
 * await acceptPerformerInvitation(token, name) // → 本人の受諾済みとメンバーは何も変えずに通る
 * await acceptPerformerInvitation(token, "\u3000") // → { error }: 空白だけの表示名
 * await acceptPerformerInvitation(token, name) // → /?returnTo=/join/<token> へ（未ログインのとき）
 * await proxyChangeStatus(eventId, id, "declined") // → 来場記録と同伴者が消え、受領は残る
 * await deleteInvitation(eventId, id)          // → { error }: 返金待ちの受領が残るとき
 * // 断ったとき → { error }。DB は呼ぶ前と同じ
 * ```
 *
 * 間違えやすいのは、役割と段階が同時に効く操作。出演者は演目を変えられるが、出演者を
 * 消せない。ゲスト招待の無効化は、出演者でも自分が発行した招待なら通る。終了した会の
 * 受諾済みの出演者招待は、期限切れにならず本人を会へ通す。無効化済みの欠席でも、
 * 受領が残っていれば（返金待ち）消せない。出席を欠席にするのは代理変更だけでなく
 * 出席の無効化もで、どちらでも来場記録と同伴者が消える。
 *
 * 動く部品は、ガード表（操作ごとの通る段階と通る人）と、会の世界。ガード表は
 * requirements.md の段階の節と §4 の権限表から引く。会の世界は、通った操作の効果
 * だけで変わる。
 *
 * 法則は 4 つ。
 * G1：どの操作・段階・人・対象でも、ガード表の行と対象の状態をすべて満たし、表示名が
 *     空でも空白だけでもないときだけ通る。返金待ちの招待は消せない。未ログインは
 *     ログインページへ戻し、出演者招待の受諾ではログイン後にその招待へ戻るようにする。
 *     会を消したあとは、どの操作も断る。
 * G2：断った呼び出しは DB を何も変えない（Better Auth の session / verification を
 *     除く全テーブルが、呼ぶ前と同じ）。
 * G3：段階の変更は draft→published、published→draft / ongoing、ongoing→finished
 *     だけ通り、通ったら段階はその値になる。
 * G4：通った操作は、その操作の効果だけを会の世界に起こす。欠席にすると来場記録と
 *     同伴者が消える。消した演目や招待の子の行（曲・出演者・同伴者・受領）は残らない。
 *     ほかの会は変わらない。
 * 法則が破れると、出演者が他人の招待を消す、終了した会の演目が書き換わる、断られた
 * のに半分だけ保存される、といったことが起きる。
 *
 * 履歴は、開始の段階（4 つ）と、5 人のうち誰かの操作を 8 件まで並べたもの。段階の
 * 変更と会の削除も操作に混ぜる。招待や演目を指す操作は、5 回に 1 回ほかの会の行を
 * 指す（この会には無いので、断るか何も変えない）。ほかの会はこの会より先に、終了して
 * いるかどうかを逆にして作る。この会のメンバーでない人がその主催者で、この会の 3 人は
 * その出演者。会・人・役割のどれかで絞らない検索は、ほかの会の行を先に拾い、結果が
 * 変わる。表示名の欄は 4 回に 1 回、空か空白だけ（全角を含む）の名前を送る。
 * ゲスト招待には、来場済みで同伴者と受領のある出席と、返金待ちの欠席を置く。会は
 * 座席無制限・会費 0 円にして、座席と請求で断られないようにする（座席は seats oracle が
 * 見る）。子の行は会で絞らず DB 全体で数える。モデル（guards.oracle.model.ts）は
 * 法則の文から各操作の結果と、そのあとの会の世界を出す。Driver は履歴ごとに test DB
 * を空にし、factories で会を作り、操作する人でログインして action を呼ぶ。新しく
 * できた行は、作られた順に追う。
 *
 * 限界：段階で断らない出演者招待の削除と演目の表示切り替え（文書に段階の決まりがない）
 * は、全段階で通るものとして見る。演目の並びは関係（どれが前か）だけを見て、番号の
 * 詰め方は programs.oracle.db.test.ts に任せる。フォームの検証は event-form oracle、
 * 座席は seats oracle、受領の記録と解除は receipts oracle に任せる。表示名は 50 文字を
 * 超える名前と前後の空白の削り方を見ない。直列の履歴だけを見る。
 */
import { createHash } from "node:crypto";
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type {
  ConstructedHistory,
  Observation,
  Verdict,
} from "@tanstack/oracles";
import { and, asc, eq, getTableName, sql } from "drizzle-orm";
import { SQLiteTable } from "drizzle-orm/sqlite-core";
import fc from "fast-check";
import {
  createGuestInvitation,
  deleteInvitation,
  invalidateInvitation,
  proxyChangeStatus,
} from "@/app/(main)/events/[eventId]/(app)/(tabbed)/invitations/_actions";
import {
  createPerformerInvitation,
  deletePerformerInvitation,
  invalidatePerformerInvitation,
  removeMember,
  updateDisplayName,
} from "@/app/(main)/events/[eventId]/(app)/(tabbed)/performers/_actions";
import {
  createProgram,
  deleteProgram,
  reorderPrograms,
  toggleShowProgram,
  updateProgram,
} from "@/app/(main)/events/[eventId]/(app)/(tabbed)/program/_actions";
import {
  deleteEvent,
  updateEvent,
  updateEventStatus,
} from "@/app/(main)/events/_actions";
import { acceptPerformerInvitation } from "@/app/join/[token]/_actions";
import { db } from "@/db";
import * as schema from "@/db/schema";
import {
  addCompanion,
  addEventMember,
  addInvitation,
  addPerformerInvitation,
  addProgram,
  addProgramPerformer,
  addProgramPiece,
  createEvent,
  createUser,
} from "../db/factories";
import { loginAs, logout } from "../db/helpers/auth";
import { resetDb } from "../db/reset";
import {
  ACTORS,
  type Action,
  type Actor,
  type Expectation,
  expectedGuards,
  GUARDS,
  type GuardHistory,
  type Outcome,
  PEOPLE,
  type Person,
  pickIndex,
  STAGES,
  type Stage,
  type Step,
  type World,
} from "./guards.oracle.model";

const {
  companions,
  eventMembers,
  events,
  invitations,
  payments,
  performerInvitations,
  programPerformers,
  programPieces,
  programs,
} = schema;

// ============================================================
// 履歴の文法
// ============================================================

/** 表示名の欄。4 回に 1 回、空か空白だけ（全角の空白も含む）の名前を送る */
const blankArb = fc.oneof(
  { arbitrary: fc.constant(null), weight: 3 },
  fc.constantFrom("", "  ", "\u3000"),
);
/** 0 以上はこの会の行、負は他の会の行（5 回に 1 回） */
const pickArb = fc.oneof(
  { arbitrary: fc.nat({ max: 5 }), weight: 4 },
  fc.integer({ min: -3, max: -1 }),
);
const actionArb: fc.Arbitrary<Action> = fc.oneof(
  fc.record({ kind: fc.constant("updateEvent" as const) }),
  {
    arbitrary: fc.record({ kind: fc.constant("deleteEvent" as const) }),
    weight: 1,
  },
  {
    arbitrary: fc.record({
      kind: fc.constant("setStatus" as const),
      to: fc.constantFrom(...STAGES),
    }),
    weight: 3,
  },
  fc.record({
    kind: fc.constant("createPerformerInvitation" as const),
    blank: blankArb,
  }),
  fc.record({
    kind: fc.constant("updateDisplayName" as const),
    blank: blankArb,
  }),
  fc.record({
    kind: fc.constant("removeMember" as const),
    target: fc.constantFrom(...PEOPLE),
  }),
  fc.record({
    kind: fc.constant("invalidatePerformerInvitation" as const),
    pick: pickArb,
  }),
  fc.record({
    kind: fc.constant("deletePerformerInvitation" as const),
    pick: pickArb,
  }),
  {
    arbitrary: fc.record({
      kind: fc.constant("acceptPerformerInvitation" as const),
      pick: pickArb,
      blank: blankArb,
    }),
    weight: 2,
  },
  fc.record({ kind: fc.constant("createProgram" as const) }),
  fc.record({ kind: fc.constant("updateProgram" as const), pick: pickArb }),
  fc.record({ kind: fc.constant("deleteProgram" as const), pick: pickArb }),
  fc.record({ kind: fc.constant("reorderPrograms" as const) }),
  fc.record({
    kind: fc.constant("toggleShowProgram" as const),
    show: fc.boolean(),
  }),
  fc.record({ kind: fc.constant("createGuestInvitation" as const) }),
  fc.record({
    kind: fc.constant("invalidateInvitation" as const),
    pick: pickArb,
  }),
  fc.record({
    kind: fc.constant("proxyChangeStatus" as const),
    pick: pickArb,
    accept: fc.boolean(),
  }),
  fc.record({ kind: fc.constant("deleteInvitation" as const), pick: pickArb }),
);
const stepArb: fc.Arbitrary<Step> = fc.record({
  actor: fc.constantFrom(...ACTORS),
  action: actionArb,
});
const historyArb: fc.Arbitrary<GuardHistory> = fc.record({
  stage: fc.constantFrom(...STAGES),
  steps: fc.array(stepArb, { maxLength: 8 }),
});

// ============================================================
// Driver
// ============================================================

type ObservedState = World;

/** session / verification を除く全テーブルの中身の要約（G2 で前後を比べる） */
async function dbDigest(): Promise<string> {
  const hash = createHash("sha256");
  for (const table of Object.values(schema)) {
    if (!(table instanceof SQLiteTable)) continue;
    const name = getTableName(table);
    if (name === "sessions" || name === "verifications") continue;
    const rows = await db.all(
      sql.raw(`SELECT * FROM "${name}" ORDER BY rowid`),
    );
    hash.update(`${name}:${JSON.stringify(rows)}`);
  }
  return hash.digest("hex");
}

type Ids = {
  eventId: string;
  otherId: string;
  users: Record<Person, string>;
  /** ほかの会での、各人のメンバーの id */
  otherMembers: Record<Person, string>;
  /** 作った順の id。消した行も残す（モデルの添字と対応する） */
  performerInvitations: string[];
  tokens: Map<string, string>;
  programs: string[];
  guestInvitations: string[];
  /** 他の会の行。負の pick はここを指す */
  foreign: {
    performerInvitations: string[];
    programs: string[];
    guestInvitations: string[];
  };
};

/** まだ追っていない、この会の新しい行を作られた順に足す */
async function track(ids: Ids): Promise<void> {
  const perf = await db
    .select({ id: performerInvitations.id, token: performerInvitations.token })
    .from(performerInvitations)
    .where(eq(performerInvitations.eventId, ids.eventId))
    .orderBy(sql`rowid`);
  for (const p of perf) {
    if (ids.performerInvitations.includes(p.id)) continue;
    ids.performerInvitations.push(p.id);
    ids.tokens.set(p.id, p.token);
  }
  const progs = await db
    .select({ id: programs.id })
    .from(programs)
    .where(eq(programs.eventId, ids.eventId))
    .orderBy(sql`rowid`);
  for (const p of progs)
    if (!ids.programs.includes(p.id)) ids.programs.push(p.id);
  const guests = await db
    .select({ id: invitations.id })
    .from(invitations)
    .where(eq(invitations.eventId, ids.eventId))
    .orderBy(sql`rowid`);
  for (const g of guests)
    if (!ids.guestInvitations.includes(g.id)) ids.guestInvitations.push(g.id);
}

/** 会の世界を DB から直に読む */
async function readState(ids: Ids): Promise<ObservedState> {
  const event = await db.query.events.findFirst({
    where: eq(events.id, ids.eventId),
  });
  const memberRows = await db.query.eventMembers.findMany({
    where: eq(eventMembers.eventId, ids.eventId),
  });
  const personOfUser = (userId: string | null) =>
    PEOPLE.find((p) => ids.users[p] === userId) ?? null;
  const personOfMember = (memberId: string | null) =>
    personOfUser(memberRows.find((m) => m.id === memberId)?.userId ?? null);
  const members: World["members"] = {};
  for (const m of memberRows) {
    const person = personOfUser(m.userId);
    if (person) members[person] = { role: m.role, displayName: m.displayName };
  }
  const perf: World["performerInvitations"] = [];
  for (const id of ids.performerInvitations) {
    const row = await db.query.performerInvitations.findFirst({
      where: eq(performerInvitations.id, id),
    });
    perf.push(
      row
        ? {
            status: row.status,
            acceptedBy: personOfUser(row.acceptedByUserId),
            displayName: row.displayName,
            inviterDisplayName: row.inviterDisplayName,
          }
        : null,
    );
  }
  const progs: World["programs"] = [];
  const sortOrders: Array<[number, number]> = [];
  for (const [i, id] of ids.programs.entries()) {
    const row = await db.query.programs.findFirst({
      where: eq(programs.id, id),
    });
    if (!row) {
      progs.push(null);
      continue;
    }
    sortOrders.push([i, row.sortOrder]);
    const performers = await db
      .select({ memberId: programPerformers.memberId })
      .from(programPerformers)
      .where(eq(programPerformers.programId, id));
    const pieces = await db
      .select({ title: programPieces.title })
      .from(programPieces)
      .where(eq(programPieces.programId, id))
      .orderBy(asc(programPieces.sortOrder));
    progs.push({
      performers: performers
        .map((p) => personOfMember(p.memberId))
        .filter((p): p is Person => p !== null)
        .sort(),
      pieces: pieces.map((p) => p.title),
    });
  }
  const guests: World["guestInvitations"] = [];
  for (const id of ids.guestInvitations) {
    const row = await db.query.invitations.findFirst({
      where: eq(invitations.id, id),
    });
    if (!row) {
      guests.push(null);
      continue;
    }
    const companionRows = await db
      .select({ id: companions.id })
      .from(companions)
      .where(eq(companions.invitationId, id));
    const paymentRows = await db
      .select({ amount: payments.amount, voidedAt: payments.voidedAt })
      .from(payments)
      .where(eq(payments.invitationId, id));
    guests.push({
      status: row.status,
      invalidated: row.invalidatedAt !== null,
      issuer: personOfMember(row.memberId),
      inviterDisplayName: row.inviterDisplayName,
      guestName: row.guestName,
      checkedIn: checkedInOf(row),
      companions: companionRows.length,
      paid: paymentRows
        .filter((p) => p.voidedAt === null)
        .reduce((sum, p) => sum + p.amount, 0),
    });
  }
  // 親が消えたのに残った子の行。会の id で絞らず DB 全体を数える
  const [{ orphans }] = await db.all<{ orphans: number }>(sql`
    SELECT
      (SELECT count(*) FROM program_pieces WHERE program_id NOT IN (SELECT id FROM programs))
      + (SELECT count(*) FROM program_performers WHERE program_id NOT IN (SELECT id FROM programs))
      + (SELECT count(*) FROM companions WHERE invitation_id NOT IN (SELECT id FROM invitations))
      + (SELECT count(*) FROM payments WHERE invitation_id NOT IN (SELECT id FROM invitations))
      AS orphans`);
  return {
    exists: event !== undefined,
    status: (event?.status ?? "draft") as Stage,
    name: event?.name ?? "",
    showProgram: event?.showProgram ?? false,
    members,
    performerInvitations: perf,
    programs: progs,
    // 並びは番号の小さい順（同じ番号なら作った順）。番号そのものは見ない
    order: sortOrders
      .sort((a, b) => a[1] - b[1] || a[0] - b[0])
      .map(([i]) => i),
    guestInvitations: guests,
    orphans,
  };
}

/**
 * 来場記録。旗（checkedIn）と時刻（checkedInAt）はそろって立つ。片方だけなら
 * true とも false とも違う値にして、モデルとの食い違いとして見せる
 */
function checkedInOf(row: {
  checkedIn: boolean;
  checkedInAt: number | null;
}): boolean {
  if (row.checkedIn === (row.checkedInAt !== null)) return row.checkedIn;
  return `checkedIn=${row.checkedIn},checkedInAt=${row.checkedInAt}` as never;
}

/** ほかの会とその演目・招待（同伴者と受領を含む）・出演者招待・メンバーの行 */
async function otherRows(ids: Ids): Promise<string> {
  const other = await db.query.events.findFirst({
    where: eq(events.id, ids.otherId),
    with: {
      programs: true,
      invitations: { with: { companions: true, payments: true } },
      eventMembers: true,
      performerInvitations: true,
    },
  });
  return JSON.stringify(other ?? null);
}

/**
 * ほかの会。この会より先に入れて、会で絞らない検索がこちらを先に拾うようにする。
 * 段階は、この会が終了していれば公開中、していなければ終了。主催者は 1 つの会に
 * 1 人だけなので（requirements.md L23）、この会のメンバーでない人が主催者になる
 */
async function setupOther(stage: Stage, people: Record<Person, string>) {
  const other = await createEvent({
    status: stage === "finished" ? "published" : "finished",
    totalSeats: null,
  });
  const otherMembers = {} as Record<Person, string>;
  for (const p of PEOPLE) {
    const role = p === "newcomer" ? "organizer" : "performer";
    otherMembers[p] = await addEventMember({
      eventId: other.id,
      userId: people[p],
      role,
    });
    // この会から外しても、ほかの会で受けた招待は残ること
    if (role === "performer")
      await addPerformerInvitation({
        eventId: other.id,
        status: "accepted",
        acceptedByUserId: people[p],
      });
  }
  const foreign: Ids["foreign"] = {
    performerInvitations: [],
    programs: [(await addProgram({ eventId: other.id, sortOrder: 1 })).id],
    guestInvitations: [],
  };
  // 段階と役割では断られない行を置く。他の会の id を渡すと、この会に無いので断られる
  for (const status of ["pending", "invalidated"] as const)
    foreign.performerInvitations.push(
      (await addPerformerInvitation({ eventId: other.id, status })).id,
    );
  for (const [status, invalidatedAt] of [
    ["pending", 1],
    ["declined", null],
    ["accepted", null],
  ] as const) {
    const { id } = await addInvitation({
      eventId: other.id,
      status,
      invalidatedAt,
    });
    if (status === "accepted") await addCompanion({ invitationId: id });
    foreign.guestInvitations.push(id);
  }
  return { otherId: other.id, otherMembers, foreign };
}

async function setup(stage: Stage): Promise<Ids> {
  await resetDb();
  const people = {} as Record<Person, string>;
  for (const p of PEOPLE) people[p] = (await createUser({ name: p })).id;
  const other = await setupOther(stage, people);
  const event = await createEvent({
    name: "発表会",
    status: stage,
    totalSeats: null,
    attendanceFee: 0,
    afterPartyEnabled: false,
    startDatetime: "2099-05-01T13:00",
    openDatetime: "2099-05-01T12:30",
  });
  const member = (p: Person, role: "organizer" | "performer", name: string) =>
    addEventMember({
      eventId: event.id,
      userId: people[p],
      role,
      displayName: name,
    });
  await member("organizer", "organizer", "主催者");
  const performerMember = await member("performer", "performer", "出演者");
  const issuerMember = await member("issuer", "performer", "発行者");
  await addPerformerInvitation({
    eventId: event.id,
    status: "pending",
    displayName: "招待中",
  });
  await addPerformerInvitation({
    eventId: event.id,
    status: "invalidated",
    displayName: "無効",
  });
  await addPerformerInvitation({
    eventId: event.id,
    status: "accepted",
    acceptedByUserId: people.performer,
    displayName: "受諾済み",
  });
  const p1 = await addProgram({ eventId: event.id, sortOrder: 1 });
  await addProgramPiece({ programId: p1.id, sortOrder: 1, title: "曲" });
  await addProgramPerformer({ programId: p1.id, memberId: performerMember });
  await addProgram({ eventId: event.id, sortOrder: 2, type: "other" });
  for (const [status, invalidatedAt] of [
    ["declined", null],
    ["pending", null],
    ["pending", 1],
  ] as const) {
    await addInvitation({
      eventId: event.id,
      memberId: issuerMember,
      inviterDisplayName: "発行者",
      status,
      invalidatedAt,
    });
  }
  // 来場済みで同伴者 1 人、3000 円受領済みの出席
  const attended = await addInvitation({
    eventId: event.id,
    memberId: issuerMember,
    inviterDisplayName: "発行者",
    status: "accepted",
    checkedIn: true,
    checkedInAt: 1000,
    payments: [{ amount: 3000, method: "cash", receivedAt: 1 }],
  });
  await addCompanion({ invitationId: attended.id });
  // 返金待ち（受領が残ったままの無効化済みの欠席）
  await addInvitation({
    eventId: event.id,
    memberId: issuerMember,
    inviterDisplayName: "発行者",
    status: "declined",
    invalidatedAt: 1,
    payments: [{ amount: 3000, method: "cash", receivedAt: 1 }],
  });
  const ids: Ids = {
    ...other,
    eventId: event.id,
    users: people,
    performerInvitations: [],
    tokens: new Map(),
    programs: [],
    guestInvitations: [],
  };
  await track(ids);
  return ids;
}

/** 戻り値と投げた redirect を、通った・断った・ログインへ戻した、に分ける */
function classify(result: unknown): Outcome {
  if (result === undefined || result === null) return "ok";
  if (typeof result === "object" && "error" in result) return "refused";
  return "ok";
}
function classifyThrown(
  error: unknown,
  token: string | null,
): Outcome | undefined {
  const message = error instanceof Error ? error.message : "";
  if (message === "REDIRECT:/") return "login";
  // 受諾はログイン後にその招待のページ（/join/<token>）へ戻す。ほかの戻り先は例外のまま
  if (
    token !== null &&
    message === `REDIRECT:/?returnTo=${encodeURIComponent(`/join/${token}`)}`
  )
    return "login:join";
  if (message.startsWith("REDIRECT:/events")) return "ok";
  return undefined;
}

const form = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
};

async function memberIdOf(
  ids: Ids,
  person: Person,
): Promise<string | undefined> {
  const row = await db.query.eventMembers.findFirst({
    where: and(
      eq(eventMembers.eventId, ids.eventId),
      eq(eventMembers.userId, ids.users[person]),
    ),
  });
  return row?.id;
}

const at = (
  list: ReadonlyArray<string>,
  foreign: ReadonlyArray<string>,
  pick: number,
) => {
  if (pick < 0) return foreign[(-pick - 1) % foreign.length];
  const i = pickIndex(list.length, pick);
  return i === undefined ? "missing" : list[i];
};

/** pick が指す出演者招待の token（他の会の招待は token を追わない） */
const tokenOf = (ids: Ids, pick: number) =>
  ids.tokens.get(
    at(ids.performerInvitations, ids.foreign.performerInvitations, pick),
  ) ?? "missing-token";

async function act(ids: Ids, action: Action, index: number): Promise<unknown> {
  const e = ids.eventId;
  const programInput = async () => ({
    type: "performance",
    pieces: [{ title: `曲${index}`, composer: "" }],
    scheduledTime: "",
    estimatedDuration: "",
    note: "",
    performerIds: [(await memberIdOf(ids, "organizer")) ?? "missing-member"],
  });
  switch (action.kind) {
    case "updateEvent":
      return updateEvent(e, null, form({ name: `改名${index}` }));
    case "deleteEvent":
      return deleteEvent(e);
    case "setStatus":
      return updateEventStatus(e, action.to);
    case "createPerformerInvitation":
      return createPerformerInvitation(
        e,
        null,
        form({ displayName: action.blank ?? `新人${index}` }),
      );
    case "updateDisplayName":
      return updateDisplayName(
        e,
        null,
        form({ displayName: action.blank ?? `名${index}` }),
      );
    case "removeMember":
      // この会にいない人を指すときは、ほかの会でのメンバーの id を渡す
      return removeMember(
        e,
        (await memberIdOf(ids, action.target)) ??
          ids.otherMembers[action.target],
      );
    case "invalidatePerformerInvitation":
      return invalidatePerformerInvitation(
        e,
        at(
          ids.performerInvitations,
          ids.foreign.performerInvitations,
          action.pick,
        ),
      );
    case "deletePerformerInvitation":
      return deletePerformerInvitation(
        e,
        at(
          ids.performerInvitations,
          ids.foreign.performerInvitations,
          action.pick,
        ),
      );
    case "acceptPerformerInvitation":
      return acceptPerformerInvitation(
        tokenOf(ids, action.pick),
        action.blank ?? `参加${index}`,
      );
    case "createProgram":
      return createProgram(e, await programInput());
    case "updateProgram":
      return updateProgram(
        e,
        at(ids.programs, ids.foreign.programs, action.pick),
        await programInput(),
      );
    case "deleteProgram":
      return deleteProgram(
        e,
        at(ids.programs, ids.foreign.programs, action.pick),
      );
    case "reorderPrograms": {
      const rows = await db
        .select({ id: programs.id })
        .from(programs)
        .where(eq(programs.eventId, e))
        .orderBy(asc(programs.sortOrder), sql`rowid`);
      return reorderPrograms(e, rows.map((r) => r.id).reverse());
    }
    case "toggleShowProgram":
      return toggleShowProgram(e, action.show);
    case "createGuestInvitation":
      return createGuestInvitation(e, `ゲスト${index}`);
    case "invalidateInvitation":
      return invalidateInvitation(
        e,
        at(ids.guestInvitations, ids.foreign.guestInvitations, action.pick),
      );
    case "proxyChangeStatus":
      return proxyChangeStatus(
        e,
        at(ids.guestInvitations, ids.foreign.guestInvitations, action.pick),
        action.accept ? "accepted" : "declined",
      );
    case "deleteInvitation":
      return deleteInvitation(
        e,
        at(ids.guestInvitations, ids.foreign.guestInvitations, action.pick),
      );
  }
}

function login(ids: Ids, actor: Actor) {
  if (actor === "anon") logout();
  else loginAs({ id: ids.users[actor], name: actor });
}

async function driver(
  history: GuardHistory,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> {
  try {
    const ids = await setup(history.stage);
    // DB 全体とほかの会の行は id と時刻を含むので、前後が同じかだけを観測する
    let digest = await dbDigest();
    const other = await otherRows(ids);
    const record = async (i: number) => {
      observe(`state#${i}`, await readState(ids));
      if (i === 0) return;
      const next = await dbDigest();
      observe(`dbUnchanged#${i}`, next === digest);
      observe(`otherUnchanged#${i}`, (await otherRows(ids)) === other);
      digest = next;
    };
    await record(0);
    for (const [k, s] of history.steps.entries()) {
      const index = k + 1;
      login(ids, s.actor);
      let outcome: Outcome | undefined;
      try {
        outcome = classify(await act(ids, s.action, index));
      } catch (error) {
        outcome = classifyThrown(
          error,
          s.action.kind === "acceptPerformerInvitation"
            ? tokenOf(ids, s.action.pick)
            : null,
        );
        if (outcome === undefined) throw error;
      }
      observe(`outcome#${index}`, outcome);
      await track(ids);
      await record(index);
    }
  } catch (error) {
    observe(
      "error",
      error instanceof Error ? error.message : JSON.stringify(error),
    );
  }
}

// ============================================================
// Check
// ============================================================

function valueAt(
  observations: ReadonlyArray<Observation>,
  checkpoint: string,
): unknown {
  return observations.find((o) => o.checkpoint === checkpoint)?.value;
}
const stateAt = (o: ReadonlyArray<Observation>, i: number) =>
  valueAt(o, `state#${i}`) as ObservedState | undefined;

/** 消した会の段階・名前・表示切り替えは意味を持たないので比べない */
const comparable = (world: World | undefined) =>
  world && !world.exists
    ? { ...world, status: null, name: null, showProgram: null }
    : world;

/** 本番が例外を投げた履歴は、どの法則でも違反にする */
function eachStep(
  expected: ReadonlyArray<Expectation>,
  observations: ReadonlyArray<Observation>,
  law: string,
  compare: (i: number) => Verdict | undefined,
): Verdict {
  const error = valueAt(observations, "error");
  if (error !== undefined)
    return violation(
      "error",
      `本番が例外を投げた: ${JSON.stringify(error)}`,
      law,
    );
  for (let i = 0; i < expected.length; i++) {
    const verdict = compare(i);
    if (verdict) return verdict;
  }
  return pass;
}

// ============================================================
// Reach
// ============================================================

const STATES = {
  advance: "主催者が段階を進める",
  badTransition: "段階表にない遷移を断る",
  roleRefused: "出演者が主催者だけの操作を断られる",
  stageRefused: "役割は足りるが段階のせいで断られる",
  issuerInvalidates: "発行した出演者が自分の招待を無効化する",
  othersInvitation: "出演者が他人の発行した招待を無効化しようとして断られる",
  newcomerJoins: "メンバーでない人が出演者招待を受けて加わる",
  memberOpens: "メンバーが出演者招待を開いても何も変わらない",
  finishedAccepted: "終了した会で、本人の受諾済みの招待が通る",
  linkedRemove: "演目に紐づく出演者の削除を断られる",
  removeCascade: "出演者を消し、その人が受けた出演者招待も消える",
  afterDelete: "会を消したあとの操作を断られる",
  anon: "未ログインの操作をログインへ戻す",
  reorder: "演目を並べ替える",
  foreignRow: "主催者が他の会の招待や演目を指して、他の会は変わらない",
  blankName: "空か空白だけの表示名を断る",
  declineAttended: "来場済みの出席を欠席にし、来場記録と同伴者を消す",
  refundPending: "返金待ちの受領が残る招待の削除を断られる",
  outsiderManages: "ほかの会の主催者が、会・出演者・演目の操作を断られる",
  outsiderGuests: "ほかの会の主催者が、ゲスト招待の操作を断られる",
  outsiderDeletes: "ほかの会の主催者が、消せる段階の会の削除を断られる",
  othersDelete: "出演者が他人の発行した招待を削除しようとして断られる",
  removeGone: "この会から外れた出演者を、もう一度外そうとして断られる",
  proxyAccept: "主催者が欠席の招待を代理で出席にする",
  proxyInvalidated:
    "主催者が無効化済みの欠席の招待を代理で出席にしようとして断られる",
} as const;
type StateName = (typeof STATES)[keyof typeof STATES];
const ALL_STATES = Object.values(STATES) as StateName[];

/** ゲスト招待への操作 */
const GUEST_KINDS: ReadonlyArray<Action["kind"]> = [
  "createGuestInvitation",
  "invalidateInvitation",
  "proxyChangeStatus",
  "deleteInvitation",
];

function reached(
  plan: GuardHistory,
  _trace: ReadonlyArray<Observation>,
  expected: ReadonlyArray<Expectation>,
): Iterable<string> {
  const states = new Set<StateName>();
  plan.steps.forEach(({ actor, action }, k) => {
    const before = expected[k].world;
    const outcome = expected[k + 1].outcome;
    const ok = outcome === "ok";
    if (actor === "anon") {
      states.add(STATES.anon);
      return;
    }
    if (!before.exists) {
      states.add(STATES.afterDelete);
      return;
    }
    const me = before.members[actor];
    // 段階では断られない操作だけを数える
    if (
      actor === "newcomer" &&
      !me &&
      action.kind !== "acceptPerformerInvitation" &&
      (action.kind === "setStatus" ||
        GUARDS[action.kind].stages.includes(before.status))
    ) {
      if (GUEST_KINDS.includes(action.kind)) states.add(STATES.outsiderGuests);
      else if (action.kind === "deleteEvent")
        states.add(STATES.outsiderDeletes);
      else states.add(STATES.outsiderManages);
    }
    if (action.kind === "setStatus") {
      if (me?.role === "organizer")
        states.add(ok ? STATES.advance : STATES.badTransition);
      return;
    }
    if ("blank" in action && action.blank !== null)
      states.add(STATES.blankName);
    if (action.kind === "acceptPerformerInvitation") {
      const i = pickIndex(before.performerInvitations.length, action.pick);
      const inv = i === undefined ? null : before.performerInvitations[i];
      if (ok && inv?.status === "pending")
        states.add(me ? STATES.memberOpens : STATES.newcomerJoins);
      if (ok && inv?.status === "accepted" && before.status === "finished")
        states.add(STATES.finishedAccepted);
      return;
    }
    const guard = GUARDS[action.kind];
    if (me && guard.who === "organizer" && me.role !== "organizer")
      states.add(STATES.roleRefused);
    const roleOk = me && (guard.who === "member" || me.role === "organizer");
    if (roleOk && !guard.stages.includes(before.status))
      states.add(STATES.stageRefused);
    if (action.kind === "invalidateInvitation" && me?.role === "performer") {
      const i = pickIndex(before.guestInvitations.length, action.pick);
      const inv = i === undefined ? null : before.guestInvitations[i];
      if (ok && inv?.issuer === actor) states.add(STATES.issuerInvalidates);
      if (inv && inv.issuer !== actor) states.add(STATES.othersInvitation);
    }
    if (
      ok &&
      (action.kind === "invalidateInvitation" ||
        action.kind === "proxyChangeStatus")
    ) {
      const i = pickIndex(before.guestInvitations.length, action.pick);
      const inv = i === undefined ? null : before.guestInvitations[i];
      if (
        inv?.checkedIn &&
        expected[k + 1].world.guestInvitations[i ?? 0]?.status === "declined"
      )
        states.add(STATES.declineAttended);
    }
    if (action.kind === "proxyChangeStatus" && action.accept && ok)
      states.add(STATES.proxyAccept);
    if (
      action.kind === "proxyChangeStatus" &&
      action.accept &&
      roleOk &&
      guard.stages.includes(before.status)
    ) {
      const i = pickIndex(before.guestInvitations.length, action.pick);
      const inv = i === undefined ? null : before.guestInvitations[i];
      if (inv?.invalidated && inv.status === "declined")
        states.add(STATES.proxyInvalidated);
    }
    if (action.kind === "deleteInvitation" && me?.role === "performer") {
      const i = pickIndex(before.guestInvitations.length, action.pick);
      const inv = i === undefined ? null : before.guestInvitations[i];
      if (inv?.invalidated && inv.paid === 0 && inv.issuer !== actor)
        states.add(STATES.othersDelete);
    }
    if (
      action.kind === "deleteInvitation" &&
      roleOk &&
      guard.stages.includes(before.status)
    ) {
      const i = pickIndex(before.guestInvitations.length, action.pick);
      const inv = i === undefined ? null : before.guestInvitations[i];
      if (inv?.invalidated && inv.status !== "accepted" && inv.paid > 0)
        states.add(STATES.refundPending);
    }
    if (action.kind === "removeMember" && me?.role === "organizer") {
      const linked = before.programs.some((p) =>
        p?.performers.includes(action.target),
      );
      if (linked && guard.stages.includes(before.status))
        states.add(STATES.linkedRemove);
      if (
        !before.members[action.target] &&
        guard.stages.includes(before.status)
      )
        states.add(STATES.removeGone);
      if (
        ok &&
        before.performerInvitations.some((p) => p?.acceptedBy === action.target)
      )
        states.add(STATES.removeCascade);
    }
    if (action.kind === "reorderPrograms" && ok && before.order.length > 1)
      states.add(STATES.reorder);
    if (
      "pick" in action &&
      action.pick < 0 &&
      me?.role === "organizer" &&
      guard.stages.includes(before.status)
    )
      states.add(STATES.foreignRow);
  });
  return states;
}

// ============================================================
// 状態に入る構成済み履歴
// ============================================================

const step = (actor: Actor, action: Action): Step => ({ actor, action });
const built =
  (stage: Stage, steps: ReadonlyArray<Step>) =>
  (_g: GuardHistory): GuardHistory => ({ stage, steps });

const CONSTRUCTED: Record<StateName, ConstructedHistory<GuardHistory>> = {
  [STATES.advance]: {
    name: "下書きで出演者招待を発行・無効化（2 回目は断る）・削除し、公開してゲスト招待を発行し、開催を始める",
    enters: [STATES.advance],
    build: built("draft", [
      step("organizer", { kind: "createPerformerInvitation", blank: null }),
      step("organizer", { kind: "invalidatePerformerInvitation", pick: 0 }),
      step("organizer", { kind: "invalidatePerformerInvitation", pick: 0 }),
      step("organizer", { kind: "deletePerformerInvitation", pick: 0 }),
      step("organizer", { kind: "setStatus", to: "published" }),
      step("organizer", { kind: "createGuestInvitation" }),
      step("organizer", { kind: "setStatus", to: "ongoing" }),
    ]),
  },
  [STATES.badTransition]: {
    name: "開催中から下書きへ戻そうとする",
    enters: [STATES.badTransition],
    build: built("ongoing", [
      step("organizer", { kind: "setStatus", to: "draft" }),
    ]),
  },
  [STATES.roleRefused]: {
    name: "メンバーでない人がゲスト招待を、出演者が出演者招待を発行し、出演者を消そうとする",
    enters: [STATES.roleRefused],
    build: built("published", [
      step("newcomer", { kind: "createGuestInvitation" }),
      step("performer", { kind: "createPerformerInvitation", blank: null }),
      step("performer", { kind: "removeMember", target: "issuer" }),
    ]),
  },
  [STATES.stageRefused]: {
    name: "終了した会で出演者招待の無効化とゲスト招待の発行をし、演目を足そうとする",
    enters: [STATES.stageRefused],
    build: built("finished", [
      step("organizer", { kind: "invalidatePerformerInvitation", pick: 0 }),
      step("organizer", { kind: "createGuestInvitation" }),
      step("performer", { kind: "createProgram" }),
    ]),
  },
  [STATES.issuerInvalidates]: {
    name: "発行した出演者が自分の招待を無効化する",
    enters: [STATES.issuerInvalidates],
    build: built("published", [
      step("issuer", { kind: "invalidateInvitation", pick: 1 }),
    ]),
  },
  [STATES.othersInvitation]: {
    name: "出演者が発行者の招待を無効化しようとする",
    enters: [STATES.othersInvitation],
    build: built("ongoing", [
      step("performer", { kind: "invalidateInvitation", pick: 0 }),
    ]),
  },
  [STATES.newcomerJoins]: {
    name: "メンバーでない人が下書きの会の出演者招待を受け、表示名を変える",
    enters: [STATES.newcomerJoins],
    build: built("draft", [
      step("newcomer", {
        kind: "acceptPerformerInvitation",
        pick: 0,
        blank: null,
      }),
      step("newcomer", { kind: "updateDisplayName", blank: null }),
    ]),
  },
  [STATES.memberOpens]: {
    name: "出演者が未受諾の出演者招待を開く",
    enters: [STATES.memberOpens],
    build: built("published", [
      step("issuer", {
        kind: "acceptPerformerInvitation",
        pick: 0,
        blank: null,
      }),
    ]),
  },
  [STATES.finishedAccepted]: {
    name: "終了した会で、受諾した本人が出演者招待を開く",
    enters: [STATES.finishedAccepted],
    build: built("finished", [
      step("performer", {
        kind: "acceptPerformerInvitation",
        pick: 2,
        blank: null,
      }),
      step("newcomer", {
        kind: "acceptPerformerInvitation",
        pick: 0,
        blank: null,
      }),
    ]),
  },
  [STATES.linkedRemove]: {
    name: "演目に紐づく出演者を消そうとし、演目を直してから消す",
    enters: [STATES.linkedRemove],
    build: built("published", [
      step("organizer", { kind: "removeMember", target: "performer" }),
      step("organizer", { kind: "updateProgram", pick: 0 }),
      step("organizer", { kind: "removeMember", target: "performer" }),
    ]),
  },
  [STATES.removeCascade]: {
    name: "発行者と、演目から外した出演者を消し、主催者が残った招待を無効化して消す",
    enters: [STATES.removeCascade],
    build: built("draft", [
      step("organizer", { kind: "removeMember", target: "issuer" }),
      step("organizer", { kind: "updateProgram", pick: 0 }),
      step("organizer", { kind: "removeMember", target: "performer" }),
      step("organizer", { kind: "setStatus", to: "published" }),
      step("organizer", { kind: "invalidateInvitation", pick: 0 }),
      step("organizer", { kind: "deleteInvitation", pick: 0 }),
    ]),
  },
  [STATES.afterDelete]: {
    name: "下書きの会を消してから、演目を足そうとする",
    enters: [STATES.afterDelete],
    build: built("draft", [
      step("organizer", { kind: "deleteEvent" }),
      step("organizer", { kind: "createProgram" }),
    ]),
  },
  [STATES.anon]: {
    name: "未ログインで出演者招待を開く",
    enters: [STATES.anon],
    build: built("published", [
      step("anon", { kind: "acceptPerformerInvitation", pick: 0, blank: null }),
    ]),
  },
  [STATES.reorder]: {
    name: "演目を足して並べ替え、1 つ消す",
    enters: [STATES.reorder],
    build: built("ongoing", [
      step("performer", { kind: "createProgram" }),
      step("issuer", { kind: "reorderPrograms" }),
      step("performer", { kind: "deleteProgram", pick: 1 }),
    ]),
  },
  [STATES.blankName]: {
    name: "空か空白だけの表示名で、出演者招待の発行・受諾・表示名の変更をする",
    enters: [STATES.blankName],
    build: built("published", [
      step("organizer", { kind: "createPerformerInvitation", blank: "  " }),
      step("newcomer", {
        kind: "acceptPerformerInvitation",
        pick: 0,
        blank: "",
      }),
      step("performer", { kind: "updateDisplayName", blank: "\u3000" }),
    ]),
  },
  [STATES.declineAttended]: {
    name: "来場済みの出席を代理で欠席にし、無効化して消そうとする",
    enters: [STATES.declineAttended],
    build: built("ongoing", [
      step("organizer", { kind: "proxyChangeStatus", pick: 3, accept: false }),
      step("organizer", { kind: "invalidateInvitation", pick: 3 }),
      step("organizer", { kind: "deleteInvitation", pick: 3 }),
    ]),
  },
  [STATES.refundPending]: {
    name: "主催者と発行者が返金待ちの招待を消そうとし、主催者が来場済みの出席を無効化する",
    enters: [STATES.refundPending],
    build: built("published", [
      step("issuer", { kind: "deleteInvitation", pick: 4 }),
      step("organizer", { kind: "invalidateInvitation", pick: 3 }),
      step("organizer", { kind: "deleteInvitation", pick: 4 }),
    ]),
  },
  [STATES.foreignRow]: {
    name: "主催者が他の会の招待を無効化・代理変更・削除し、演目を消そうとする",
    enters: [STATES.foreignRow],
    build: built("published", [
      step("organizer", { kind: "invalidateInvitation", pick: -2 }),
      step("organizer", { kind: "proxyChangeStatus", pick: -2, accept: true }),
      step("organizer", { kind: "proxyChangeStatus", pick: -3, accept: false }),
      step("organizer", { kind: "deleteInvitation", pick: -1 }),
      step("organizer", { kind: "invalidatePerformerInvitation", pick: -1 }),
      step("organizer", { kind: "deletePerformerInvitation", pick: -2 }),
      step("organizer", { kind: "deleteProgram", pick: -1 }),
    ]),
  },
  [STATES.outsiderManages]: {
    name: "ほかの会の主催者が、公開中の会の編集・段階・出演者・演目を変えようとする",
    enters: [STATES.outsiderManages],
    build: built("published", [
      step("newcomer", { kind: "updateEvent" }),
      step("newcomer", { kind: "setStatus", to: "ongoing" }),
      step("newcomer", { kind: "createPerformerInvitation", blank: null }),
      step("newcomer", { kind: "removeMember", target: "issuer" }),
      step("newcomer", { kind: "invalidatePerformerInvitation", pick: 0 }),
      step("newcomer", { kind: "deletePerformerInvitation", pick: 1 }),
      step("newcomer", { kind: "createProgram" }),
      step("newcomer", { kind: "toggleShowProgram", show: false }),
    ]),
  },
  [STATES.outsiderGuests]: {
    name: "ほかの会の主催者が、ゲスト招待を発行・無効化・代理変更・削除しようとする",
    enters: [STATES.outsiderGuests],
    build: built("published", [
      step("newcomer", { kind: "createGuestInvitation" }),
      step("newcomer", { kind: "invalidateInvitation", pick: 1 }),
      step("newcomer", { kind: "proxyChangeStatus", pick: 0, accept: true }),
      step("newcomer", { kind: "deleteInvitation", pick: 2 }),
    ]),
  },
  [STATES.outsiderDeletes]: {
    name: "ほかの会の主催者が、下書きの会を消そうとする",
    enters: [STATES.outsiderDeletes],
    build: built("draft", [step("newcomer", { kind: "deleteEvent" })]),
  },
  [STATES.othersDelete]: {
    name: "出演者が、会の編集・段階・表示切り替え・代理変更と、発行者の招待の削除をしようとする",
    enters: [STATES.othersDelete],
    build: built("published", [
      step("performer", { kind: "updateEvent" }),
      step("performer", { kind: "setStatus", to: "ongoing" }),
      step("performer", { kind: "toggleShowProgram", show: false }),
      step("performer", { kind: "proxyChangeStatus", pick: 0, accept: true }),
      step("performer", { kind: "deleteInvitation", pick: 2 }),
    ]),
  },
  [STATES.removeGone]: {
    name: "主催者が、公開中の会と自分自身を消そうとし、発行者を 2 回続けて外そうとする",
    enters: [STATES.removeGone],
    build: built("published", [
      step("organizer", { kind: "deleteEvent" }),
      step("organizer", { kind: "removeMember", target: "organizer" }),
      step("organizer", { kind: "removeMember", target: "issuer" }),
      step("organizer", { kind: "removeMember", target: "issuer" }),
    ]),
  },
  [STATES.proxyAccept]: {
    name: "会の名前と出演者の表示名を変え、欠席を代理で出席にし、無効化済みの招待を消す",
    enters: [STATES.proxyAccept],
    build: built("published", [
      step("organizer", { kind: "updateEvent" }),
      step("performer", { kind: "updateDisplayName", blank: null }),
      step("organizer", { kind: "proxyChangeStatus", pick: 0, accept: true }),
      step("organizer", { kind: "deleteInvitation", pick: 2 }),
    ]),
  },
  [STATES.proxyInvalidated]: {
    name: "主催者が欠席の招待を無効化し、その招待を代理で出席にしようとする",
    enters: [STATES.proxyInvalidated],
    build: built("published", [
      step("organizer", { kind: "invalidateInvitation", pick: 0 }),
      step("organizer", { kind: "proxyChangeStatus", pick: 0, accept: true }),
    ]),
  },
};

function histories(states: ReadonlyArray<StateName>) {
  return {
    arbitrary: historyArb,
    states,
    measured: ALL_STATES.filter((state) => !states.includes(state)),
    runs: 20,
    fixedSeeds: [20261205],
    bases: 1,
    constructed: states.map((state) => CONSTRUCTED[state]),
  };
}

/** 最後に記録した checkpoint（prefix で始まるもの）の値を書き換えた trace を返す */
function corruptLast(
  trace: ReadonlyArray<Observation>,
  prefix: string,
  change: (value: unknown) => unknown,
): ReadonlyArray<Observation> | undefined {
  const last = [...trace]
    .reverse()
    .find((o) => o.checkpoint.startsWith(prefix));
  if (!last) return undefined;
  return trace.map((o) => (o === last ? { ...o, value: change(o.value) } : o));
}

const AUTHORITY_DECISION =
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: 段階と役割のガードの法則 G1〜G4 を採用。2026-12-06: 表示名の検証、受諾のログイン後の戻り先、返金待ちの削除制限、来場記録と同伴者のリセット、子の行の削除まで法則を広げる";
const LIMITS =
  "出演者招待の削除と演目の表示切り替えは文書に段階の決まりがなく、全段階で通るとして見る。演目の番号の詰め方は programs oracle、フォームの検証は event-form oracle、座席は seats oracle に任せる。会は座席無制限・会費 0 円にし、受領は返金待ちの判定のために置いた行だけ（受領の記録と解除は receipts oracle）。表示名は空か空白だけの名前と通る名前だけを送り、50 文字を超える名前と前後の空白の削り方は見ない。直列の履歴だけ、操作は 8 件まで";

const shared = {
  model: (plan: GuardHistory) => expectedGuards(plan),
  reached,
  driver,
};

// ============================================================
// 法則
// ============================================================

oracleProperty({
  ...shared,
  id: "guards-G1-table",
  law: {
    statement:
      "どの操作・段階・人・対象でも、ガード表の行（通る段階・通る人）と対象の状態をすべて満たし、表示名が空でも空白だけでもないときだけ通る。返金待ちの受領が残る招待は削除できない。未ログインはログインページへ戻し、出演者招待の受諾ではログイン後にその招待のページへ戻るようにする。会を消したあとは、どの操作も断る",
    authority: `docs/requirements.md L22・L125-126（表示名は 1〜50 文字）、L61（ログイン後に元のページへ戻す）、src/lib/payment.ts の isRefundPending の JSDoc（返金待ち）、L86-89・L94-105・L116-117（会）、L127-146（メンバー・出演者招待）、L31・L137（受諾）、L165（演目）、L208-209・L302（ゲスト招待）、§4 権限表と注 ○*。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/app/(main)/events/_actions.ts#updateEvent",
    "src/app/(main)/events/_actions.ts#deleteEvent",
    "src/app/(main)/events/_actions.ts#updateEventStatus",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/performers/_actions.ts",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/program/_actions.ts#checkProgramPermission",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/program/_actions.ts#deleteProgram",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/program/_actions.ts#reorderPrograms",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/program/_actions.ts#toggleShowProgram",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/invitations/_actions.ts#createGuestInvitation",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/invitations/_actions.ts#invalidateInvitation",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/invitations/_actions.ts#proxyChangeStatus",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/invitations/_actions.ts#deleteInvitation",
    "src/app/join/[token]/_actions.ts",
    "src/lib/event-status.ts#canEditEvent",
    "src/lib/event-status.ts#canDeleteEvent",
    "src/lib/event-status.ts#canManageInvitations",
    "src/lib/invitation-admin.ts#canProxyChange",
    "src/lib/invitation-admin.ts#isInvalidated",
  ],
  histories: histories([
    STATES.advance,
    STATES.badTransition,
    STATES.roleRefused,
    STATES.stageRefused,
    STATES.issuerInvalidates,
    STATES.othersInvitation,
    STATES.newcomerJoins,
    STATES.memberOpens,
    STATES.finishedAccepted,
    STATES.linkedRemove,
    STATES.afterDelete,
    STATES.anon,
    STATES.blankName,
    STATES.refundPending,
    STATES.outsiderManages,
    STATES.outsiderGuests,
    STATES.outsiderDeletes,
    STATES.othersDelete,
    STATES.removeGone,
    STATES.proxyInvalidated,
  ]),
  check: (_plan, observations, expected) =>
    eachStep(expected, observations, "G1", (i) =>
      i === 0
        ? undefined
        : differs(
            `outcome#${i}`,
            "G1",
            valueAt(observations, `outcome#${i}`),
            expected[i].outcome,
          ),
    ),
  calibrations: [
    {
      name: "calibration: G1 出演者が出演者を消せてしまう",
      law: "G1",
      history: { constructed: CONSTRUCTED[STATES.roleRefused].name },
      corrupt: (trace) => corruptLast(trace, "outcome#", () => "ok"),
    },
    {
      name: "calibration: G1 終了した会で演目を足せてしまう",
      law: "G1",
      history: { constructed: CONSTRUCTED[STATES.stageRefused].name },
      corrupt: (trace) => corruptLast(trace, "outcome#", () => "ok"),
    },
    {
      name: "calibration: G1 空白だけの表示名に変えられる",
      law: "G1",
      history: { constructed: CONSTRUCTED[STATES.blankName].name },
      corrupt: (trace) => corruptLast(trace, "outcome#", () => "ok"),
    },
    {
      name: "calibration: G1 返金待ちの招待を消せる",
      law: "G1",
      history: { constructed: CONSTRUCTED[STATES.refundPending].name },
      corrupt: (trace) => corruptLast(trace, "outcome#", () => "ok"),
    },
    {
      name: "calibration: G1 ほかの会の主催者がこの会を消せる",
      law: "G1",
      history: { constructed: CONSTRUCTED[STATES.outsiderDeletes].name },
      corrupt: (trace) => corruptLast(trace, "outcome#", () => "ok"),
    },
    {
      name: "calibration: G1 未ログインの受諾がログイン後に招待へ戻らない",
      law: "G1",
      history: { constructed: CONSTRUCTED[STATES.anon].name },
      corrupt: (trace) => corruptLast(trace, "outcome#", () => "login"),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "guards-G2-refused-changes-nothing",
  law: {
    statement:
      "断った呼び出しとログインへ戻した呼び出しは DB を何も変えない（session / verification を除く全テーブルが呼ぶ前と同じ）",
    authority: `各 action は権限・段階・対象を確かめてから更新する。${AUTHORITY_DECISION}`,
    limits: `${LIMITS}。session / verification はログインの副作用で動くので比べない`,
  },
  owns: [
    "src/app/(main)/events/_actions.ts#updateEvent",
    "src/app/(main)/events/_actions.ts#deleteEvent",
    "src/app/(main)/events/_actions.ts#updateEventStatus",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/performers/_actions.ts",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/program/_actions.ts#createProgram",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/program/_actions.ts#updateProgram",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/program/_actions.ts#deleteProgram",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/program/_actions.ts#reorderPrograms",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/program/_actions.ts#toggleShowProgram",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/invitations/_actions.ts#createGuestInvitation",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/invitations/_actions.ts#invalidateInvitation",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/invitations/_actions.ts#proxyChangeStatus",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/invitations/_actions.ts#deleteInvitation",
    "src/app/join/[token]/_actions.ts",
  ],
  histories: histories([
    STATES.badTransition,
    STATES.roleRefused,
    STATES.stageRefused,
    STATES.othersInvitation,
    STATES.linkedRemove,
    STATES.afterDelete,
    STATES.anon,
    STATES.blankName,
    STATES.refundPending,
  ]),
  check: (_plan, observations, expected) =>
    eachStep(expected, observations, "G2", (i) => {
      const outcome = valueAt(observations, `outcome#${i}`);
      if (i === 0 || outcome === "ok") return undefined;
      return differs(
        `dbUnchanged#${i}`,
        "G2",
        valueAt(observations, `dbUnchanged#${i}`),
        true,
      );
    }),
  calibrations: [
    {
      name: "calibration: G2 断ったのに DB が変わる",
      law: "G2",
      history: { constructed: CONSTRUCTED[STATES.roleRefused].name },
      corrupt: (trace) => corruptLast(trace, "dbUnchanged#", () => false),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "guards-G3-transitions",
  law: {
    statement:
      "段階の変更は draft→published、published→draft / ongoing、ongoing→finished だけ通り、通ったら段階はその値になる。ほかの遷移は段階を変えない",
    authority: `docs/requirements.md L94-105（finished からの遷移は不可）。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/app/(main)/events/_actions.ts#updateEventStatus"],
  histories: histories([STATES.advance, STATES.badTransition]),
  check: (plan, observations, expected) =>
    eachStep(expected, observations, "G3", (i) => {
      if (
        i === 0 ||
        plan.steps[i - 1].action.kind !== "setStatus" ||
        !expected[i].world.exists
      )
        return undefined;
      return (
        differs(
          `outcome#${i}`,
          "G3",
          valueAt(observations, `outcome#${i}`),
          expected[i].outcome,
        ) ??
        differs(
          `state#${i}`,
          "G3",
          stateAt(observations, i)?.status,
          expected[i].world.status,
        )
      );
    }),
  calibrations: [
    {
      name: "calibration: G3 開催中から下書きへ戻ってしまう",
      law: "G3",
      history: { constructed: CONSTRUCTED[STATES.badTransition].name },
      corrupt: (trace) =>
        corruptLast(trace, "state#", (v) => ({
          ...(v as ObservedState),
          status: "draft",
        })),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "guards-G4-effects",
  law: {
    statement:
      "通った操作は、その操作の効果だけを会の世界（段階・名前・表示切り替え・メンバー・出演者招待・演目の中身と前後・ゲスト招待の状態・来場記録・同伴者・受領）に起こす。出席を欠席にすると（代理変更でも無効化でも）来場記録と同伴者が消え、受領は残る。演目や招待を消すと、その曲・出演者・同伴者・受領の行も残らない。ほかの会は変わらない",
    authority: `docs/requirements.md L200・L221（欠席にすると同伴者と来場記録が消える）、L34・L294（出席の無効化は欠席にする）、L119（カスケード削除）、§3.3（出演者の削除は受けた招待も消す、発行したゲスト招待は残る L145）、L31・L136-137（受諾と無効化）、§3.4（演目）、§3.5（無効化と代理変更）、L119（会の削除で全部消える）。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/app/(main)/events/_actions.ts#updateEvent",
    "src/app/(main)/events/_actions.ts#deleteEvent",
    "src/app/(main)/events/_actions.ts#updateEventStatus",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/performers/_actions.ts",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/program/_actions.ts#createProgram",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/program/_actions.ts#updateProgram",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/program/_actions.ts#deleteProgram",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/program/_actions.ts#reorderPrograms",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/program/_actions.ts#toggleShowProgram",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/invitations/_actions.ts#createGuestInvitation",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/invitations/_actions.ts#invalidateInvitation",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/invitations/_actions.ts#proxyChangeStatus",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/invitations/_actions.ts#deleteInvitation",
    "src/app/join/[token]/_actions.ts",
  ],
  histories: histories([
    STATES.advance,
    STATES.issuerInvalidates,
    STATES.newcomerJoins,
    STATES.memberOpens,
    STATES.finishedAccepted,
    STATES.removeCascade,
    STATES.afterDelete,
    STATES.reorder,
    STATES.foreignRow,
    STATES.declineAttended,
    STATES.refundPending,
    STATES.proxyAccept,
  ]),
  check: (_plan, observations, expected) =>
    eachStep(expected, observations, "G4", (i) => {
      return (
        differs(
          `state#${i}`,
          "G4",
          comparable(stateAt(observations, i)),
          comparable(expected[i].world),
        ) ??
        (i === 0
          ? undefined
          : differs(
              `otherUnchanged#${i}`,
              "G4",
              valueAt(observations, `otherUnchanged#${i}`),
              true,
            ))
      );
    }),
  calibrations: [
    {
      name: "calibration: G4 出演者を消しても受けた招待が残る",
      law: "G4",
      history: { constructed: CONSTRUCTED[STATES.removeCascade].name },
      corrupt: (trace) =>
        corruptLast(trace, "state#", (v) => {
          const state = v as ObservedState;
          return {
            ...state,
            performerInvitations: state.performerInvitations.map((p, i) =>
              i === 2
                ? {
                    status: "accepted",
                    acceptedBy: "performer",
                    displayName: "受諾済み",
                    inviterDisplayName: null,
                  }
                : p,
            ),
          };
        }),
    },
    {
      name: "calibration: G4 欠席にしても来場記録と同伴者が残る",
      law: "G4",
      history: { constructed: CONSTRUCTED[STATES.declineAttended].name },
      corrupt: (trace) =>
        corruptLast(trace, "state#", (v) => {
          const state = v as ObservedState;
          return {
            ...state,
            guestInvitations: state.guestInvitations.map((g, i) =>
              g && i === 3 ? { ...g, checkedIn: true, companions: 1 } : g,
            ),
          };
        }),
    },
    {
      name: "calibration: G4 演目を消しても曲と出演者の行が残る",
      law: "G4",
      history: { constructed: CONSTRUCTED[STATES.reorder].name },
      corrupt: (trace) =>
        corruptLast(trace, "state#", (v) => ({
          ...(v as ObservedState),
          orphans: 2,
        })),
    },
    {
      name: "calibration: G4 他の会の招待が消える",
      law: "G4",
      history: { constructed: CONSTRUCTED[STATES.foreignRow].name },
      corrupt: (trace) => corruptLast(trace, "otherUnchanged#", () => false),
    },
    {
      name: "calibration: G4 並べ替えが前後を変えない",
      law: "G4",
      history: { constructed: CONSTRUCTED[STATES.reorder].name },
      corrupt: (trace) =>
        corruptLast(trace, "state#", (v) => {
          const state = v as ObservedState;
          return { ...state, order: [...state.order].reverse() };
        }),
    },
  ],
});
