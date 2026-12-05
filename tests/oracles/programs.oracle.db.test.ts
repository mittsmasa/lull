/*
 * この oracle は、演目の追加・編集・削除・並べ替えを重ねても、演目の並びと中身
 * （種別・曲・出演者）が requirements.md §3.4 のとおりになることを保証する。test DB
 * を通して本物の Server Action を呼び、各操作の結果（通った・断った）と、演目ごとの
 * 中身・並び・番号を DB から読んで比べる。対象は createProgram・updateProgram・
 * deleteProgram・reorderPrograms。
 *
 * ```ts
 * await createProgram(eventId, input)          // → 並びの末尾に付く
 * await reorderPrograms(eventId, [c, a, b])    // → c, a, b の順で番号 1, 2, 3
 * await updateProgram(eventId, a, input)       // → a の曲と出演者を input で入れ替える
 * await createProgram(eventId, { type: "performance", performerIds: [] })
 *   // → { fieldErrors: { performerIds } }。何も変えない
 * ```
 *
 * 間違えやすいのは、並べ替えに他の会の演目が混ざったとき。他の会の演目は変わらず、
 * 自分の演目は渡した順に並ぶ。番号が 1..N になるのは、自分の演目だけを全部渡した
 * ときに限る。
 *
 * 動く部品は、演目の並び（どれが前か）と、演目ごとの中身。曲は前後の空白を落とし、
 * 作曲者の空欄は null にする。
 *
 * 法則は 2 つ。
 * P1：追加した演目は並びの末尾に付く。並べ替えは渡した順に並べ、この会の演目だけを
 *     全部渡したときは番号を 1..N にする。消すと、残りの前後は変わらない。他の会の
 *     演目は変わらない。
 * P2：編集は曲と出演者を入力で入れ替える。曲は 1 曲以上で題名は空白だけにできない。
 *     演奏は出演者 1 人以上、出演者はその会のメンバーに限る。断った操作は演目を
 *     変えない。消した演目と他の会の演目は編集できない。
 * 法則が破れると、足した演目が途中に割り込む、並べ替えたのに順が戻る、別の会の人が
 * 出演者に入る、断られたのに曲が消える、といったことが起きる。
 *
 * 履歴は、公開中の会の演目 0〜3 件（番号は飛び飛び）から、追加・編集・削除・並べ替えを
 * 8 件まで並べたもの。出演者は主催者・出演者・他の会のメンバーから選ぶ。並べ替えは
 * 今の並びを回したもので、他の会の演目を混ぜることもある。編集と削除は、5 回に 1 回
 * 他の会の演目を指す。主催者が操作する（役割と
 * 段階は guards oracle が見る）。
 *
 * 限界：演目を消したあとの番号の詰め方と、一部の演目だけを渡した並べ替えは決まりが
 * ないので見ない（前後だけを見る）。演奏以外の種別の曲は 1 曲だけ作る（2 曲以上を
 * 断るかは決まっていない）。予定時刻・所要時間・備考は空欄のまま。
 */
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type {
  ConstructedHistory,
  Observation,
  Verdict,
} from "@tanstack/oracles";
import { asc, eq, sql } from "drizzle-orm";
import fc from "fast-check";
import {
  createProgram,
  deleteProgram,
  reorderPrograms,
  updateProgram,
} from "@/app/(main)/events/[eventId]/(app)/(tabbed)/program/_actions";
import { db } from "@/db";
import { programPerformers, programPieces, programs } from "@/db/schema";
import {
  addEventMember,
  addProgram,
  createEvent,
  createUser,
} from "../db/factories";
import { loginAs } from "../db/helpers/auth";
import { resetDb } from "../db/reset";

// ============================================================
// 履歴の文法
// ============================================================

const TYPES = ["performance", "intermission", "greeting", "other"] as const;
type ProgramType = (typeof TYPES)[number];
const PEOPLE = ["organizer", "performer", "foreign"] as const;
type Person = (typeof PEOPLE)[number];
type Piece = { title: string; composer: string };
type Input = { type: ProgramType; pieces: Piece[]; performers: Person[] };

type ProgramAction =
  | { kind: "create"; input: Input }
  /** foreign なら他の会の演目を指す */
  | { kind: "update"; pick: number; foreign: boolean; input: Input }
  | { kind: "delete"; pick: number; foreign: boolean }
  | { kind: "reorder"; shift: number; foreign: boolean };
type ProgramHistory = {
  /** 最初からある演目の番号の間隔（件数はこの長さ） */
  gaps: number[];
  actions: ReadonlyArray<ProgramAction>;
};

const pieceArb: fc.Arbitrary<Piece> = fc.record({
  title: fc.constantFrom("曲A", " 曲B ", "  "),
  composer: fc.constantFrom("", "作曲者", " 作曲者 "),
});
const inputArb: fc.Arbitrary<Input> = fc.oneof(
  fc.record({
    type: fc.constant("performance" as const),
    pieces: fc.array(pieceArb, { minLength: 1, maxLength: 3 }),
    performers: fc.subarray([...PEOPLE]),
  }),
  fc.record({
    type: fc.constantFrom("intermission", "greeting", "other") as fc.Arbitrary<
      Exclude<ProgramType, "performance">
    >,
    pieces: fc.tuple(pieceArb).map(
      (t) => [...t],
      (v) => {
        if (!Array.isArray(v) || v.length !== 1) throw new Error("1 曲だけ");
        return [v[0]] as [Piece];
      },
    ),
    performers: fc.subarray([...PEOPLE]),
  }),
);
/** 他の会の演目を指すのは 5 回に 1 回 */
const foreignArb = fc.oneof(
  { arbitrary: fc.constant(false), weight: 4 },
  fc.constant(true),
);
const actionArb: fc.Arbitrary<ProgramAction> = fc.oneof(
  {
    arbitrary: fc.record({
      kind: fc.constant("create" as const),
      input: inputArb,
    }),
    weight: 3,
  },
  {
    arbitrary: fc.record({
      kind: fc.constant("update" as const),
      pick: fc.nat({ max: 5 }),
      foreign: foreignArb,
      input: inputArb,
    }),
    weight: 2,
  },
  fc.record({
    kind: fc.constant("delete" as const),
    pick: fc.nat({ max: 5 }),
    foreign: foreignArb,
  }),
  {
    arbitrary: fc.record({
      kind: fc.constant("reorder" as const),
      shift: fc.nat({ max: 4 }),
      foreign: fc.boolean(),
    }),
    weight: 2,
  },
);
const historyArb: fc.Arbitrary<ProgramHistory> = fc.record({
  gaps: fc.array(fc.integer({ min: 1, max: 5 }), { maxLength: 3 }),
  actions: fc.array(actionArb, { maxLength: 8 }),
});

// ============================================================
// モデル
// ============================================================

type ModelPiece = { title: string; composer: string | null };
type Content = {
  type: ProgramType;
  pieces: ModelPiece[];
  performers: Person[];
};
type Expectation = {
  outcome: "ok" | "refused" | null;
  /** 作った順の演目。消した演目は null */
  programs: Array<Content | null>;
  /** 並び（作った順の添字） */
  order: number[];
  /** 番号が 1..N と決まっているとき true（この会の演目だけを全部並べ替えた直後） */
  numbered: boolean;
};

/** 最初からある演目の中身（driver の setup と同じ） */
const INITIAL: Content = { type: "other", pieces: [], performers: [] };

/**
 * P2 の入力の規則（requirements.md L158-176）。曲は 1 曲以上で題名は前後の空白を
 * 落として 1 文字以上、作曲者の空欄は null。演奏は出演者 1 人以上で、出演者はこの
 * 会のメンバー（他の会の人は断る）。通らないなら undefined
 */
function contentOf(input: Input): Content | undefined {
  const pieces = input.pieces.map((p) => ({
    title: p.title.trim(),
    composer: p.composer.trim() || null,
  }));
  if (pieces.some((p) => p.title === "")) return undefined;
  if (input.type === "performance" && input.performers.length === 0)
    return undefined;
  if (input.performers.includes("foreign")) return undefined;
  return { type: input.type, pieces, performers: [...input.performers].sort() };
}

const pickOf = (length: number, pick: number) =>
  length === 0 ? undefined : pick % length;

function expectedPrograms(history: ProgramHistory): Expectation[] {
  let programsNow: Array<Content | null> = history.gaps.map(() => INITIAL);
  let order = history.gaps.map((_, i) => i);
  const out: Expectation[] = [
    { outcome: null, programs: programsNow, order, numbered: false },
  ];
  for (const action of history.actions) {
    let outcome: "ok" | "refused" = "ok";
    let numbered = false;
    switch (action.kind) {
      case "create": {
        const content = contentOf(action.input);
        if (!content) outcome = "refused";
        else {
          order = [...order, programsNow.length];
          programsNow = [...programsNow, content];
        }
        break;
      }
      case "update": {
        // 他の会の演目は編集できない
        const i = action.foreign
          ? undefined
          : pickOf(programsNow.length, action.pick);
        const content = contentOf(action.input);
        if (i === undefined || !programsNow[i] || !content) outcome = "refused";
        else programsNow = programsNow.map((p, j) => (j === i ? content : p));
        break;
      }
      case "delete": {
        // 消した演目や他の会の演目を指しても断らない（その会の演目だけを消す）
        if (action.foreign) break;
        const i = pickOf(programsNow.length, action.pick);
        programsNow = programsNow.map((p, j) => (j === i ? null : p));
        order = order.filter((j) => j !== i);
        break;
      }
      case "reorder": {
        // driver は今の並びを shift だけ回して渡す
        const k = order.length === 0 ? 0 : action.shift % order.length;
        order = [...order.slice(k), ...order.slice(0, k)];
        numbered = !action.foreign;
        break;
      }
    }
    out.push({ outcome, programs: programsNow, order, numbered });
  }
  return out;
}

// ============================================================
// Driver
// ============================================================

type ObservedState = {
  programs: Array<Content | null>;
  order: number[];
  /** 並びの順の番号 */
  sortOrders: number[];
  /** 他の会の演目（番号と曲の数。消えたら null） */
  foreign: { sortOrder: number; pieces: number } | null;
};

async function driver(
  history: ProgramHistory,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> {
  try {
    await resetDb();
    const organizer = await createUser();
    const performer = await createUser();
    const outsider = await createUser();
    const event = await createEvent({ status: "published" });
    const other = await createEvent({ status: "published" });
    const memberIds: Record<Person, string> = {
      organizer: await addEventMember({
        eventId: event.id,
        userId: organizer.id,
        role: "organizer",
      }),
      performer: await addEventMember({
        eventId: event.id,
        userId: performer.id,
        role: "performer",
      }),
      foreign: await addEventMember({
        eventId: other.id,
        userId: outsider.id,
        role: "organizer",
      }),
    };
    const personOf = (memberId: string) =>
      PEOPLE.find((p) => memberIds[p] === memberId) ?? null;
    const ids: string[] = [];
    let sortOrder = 0;
    for (const gap of history.gaps) {
      sortOrder += gap;
      ids.push(
        (await addProgram({ eventId: event.id, sortOrder, type: "other" })).id,
      );
    }
    const foreign = await addProgram({ eventId: other.id, sortOrder: 9 });
    loginAs(organizer);

    const read = async (): Promise<ObservedState> => {
      const contents: Array<Content | null> = [];
      const orders: Array<[number, number]> = [];
      for (const [i, id] of ids.entries()) {
        const row = await db.query.programs.findFirst({
          where: eq(programs.id, id),
        });
        if (!row) {
          contents.push(null);
          continue;
        }
        orders.push([i, row.sortOrder]);
        const pieces = await db
          .select()
          .from(programPieces)
          .where(eq(programPieces.programId, id))
          .orderBy(asc(programPieces.sortOrder));
        const performers = await db
          .select()
          .from(programPerformers)
          .where(eq(programPerformers.programId, id));
        contents.push({
          type: row.type,
          pieces: pieces.map((p) => ({ title: p.title, composer: p.composer })),
          performers: performers
            .map((p) => personOf(p.memberId))
            .filter((p): p is Person => p !== null)
            .sort(),
        });
      }
      orders.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
      const foreignRow = await db.query.programs.findFirst({
        where: eq(programs.id, foreign.id),
      });
      return {
        programs: contents,
        order: orders.map(([i]) => i),
        sortOrders: orders.map(([, n]) => n),
        foreign: foreignRow
          ? {
              sortOrder: foreignRow.sortOrder,
              pieces: (
                await db
                  .select({ id: programPieces.id })
                  .from(programPieces)
                  .where(eq(programPieces.programId, foreign.id))
              ).length,
            }
          : null,
      };
    };
    observe("state#0", await read());

    const payload = (input: Input) => ({
      type: input.type,
      pieces: input.pieces,
      scheduledTime: "",
      estimatedDuration: "",
      note: "",
      performerIds: input.performers.map((p) => memberIds[p]),
    });
    const at = (pick: number) =>
      ids.length === 0 ? "missing" : ids[pick % ids.length];
    for (const [k, action] of history.actions.entries()) {
      let result: { error: string } | null;
      switch (action.kind) {
        case "create":
          result = await createProgram(event.id, payload(action.input));
          break;
        case "update":
          result = await updateProgram(
            event.id,
            action.foreign ? foreign.id : at(action.pick),
            payload(action.input),
          );
          break;
        case "delete":
          result = await deleteProgram(
            event.id,
            action.foreign ? foreign.id : at(action.pick),
          );
          break;
        case "reorder": {
          const rows = await db
            .select({ id: programs.id })
            .from(programs)
            .where(eq(programs.eventId, event.id))
            .orderBy(asc(programs.sortOrder), sql`rowid`);
          const now = rows.map((r) => r.id);
          const n = now.length === 0 ? 0 : action.shift % now.length;
          const rotated = [...now.slice(n), ...now.slice(0, n)];
          result = await reorderPrograms(
            event.id,
            action.foreign ? [foreign.id, ...rotated] : rotated,
          );
          break;
        }
      }
      observe(`outcome#${k + 1}`, result === null ? "ok" : "refused");
      // 足した演目を作った順に追う
      const rows = await db
        .select({ id: programs.id })
        .from(programs)
        .where(eq(programs.eventId, event.id))
        .orderBy(sql`rowid`);
      for (const r of rows) if (!ids.includes(r.id)) ids.push(r.id);
      observe(`state#${k + 1}`, await read());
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
  appendAfterGap: "飛び飛びの番号の後ろに演目を足す",
  reorderAll: "この会の演目だけを全部並べ替える",
  reorderForeign: "他の会の演目を混ぜて並べ替える",
  deleteMiddle: "途中の演目を消す",
  replace: "曲と出演者を入れ替える",
  noPerformer: "出演者のいない演奏を断る",
  foreignPerformer: "他の会の人を出演者にしようとして断られる",
  blankTitle: "題名が空白だけの曲を断る",
  updateDeleted: "消した演目を編集しようとして断られる",
  updateForeign: "他の会の演目を編集しようとして断られる",
  deleteForeign: "他の会の演目を消そうとしても消えない",
} as const;
type StateName = (typeof STATES)[keyof typeof STATES];
const ALL_STATES = Object.values(STATES) as StateName[];

function reached(
  plan: ProgramHistory,
  _trace: ReadonlyArray<Observation>,
  expected: ReadonlyArray<Expectation>,
): Iterable<string> {
  const states = new Set<StateName>();
  plan.actions.forEach((action, k) => {
    const before = expected[k];
    if (action.kind === "create" || action.kind === "update") {
      const { input } = action;
      if (input.pieces.some((p) => p.title.trim() === ""))
        states.add(STATES.blankTitle);
      else if (input.type === "performance" && input.performers.length === 0)
        states.add(STATES.noPerformer);
      else if (input.performers.includes("foreign"))
        states.add(STATES.foreignPerformer);
    }
    if (action.kind === "create" && expected[k + 1].outcome === "ok") {
      if (plan.gaps.some((g) => g > 1) && before.order.length > 0)
        states.add(STATES.appendAfterGap);
    }
    if (action.kind === "update" && action.foreign)
      states.add(STATES.updateForeign);
    if (action.kind === "delete" && action.foreign)
      states.add(STATES.deleteForeign);
    if (action.kind === "update" && !action.foreign) {
      const i = pickOf(before.programs.length, action.pick);
      if (i !== undefined && before.programs[i] === null)
        states.add(STATES.updateDeleted);
      if (expected[k + 1].outcome === "ok") states.add(STATES.replace);
    }
    if (action.kind === "delete" && !action.foreign) {
      const i = pickOf(before.programs.length, action.pick);
      const at = i === undefined ? -1 : before.order.indexOf(i);
      if (at > 0 && at < before.order.length - 1)
        states.add(STATES.deleteMiddle);
    }
    if (action.kind === "reorder" && before.order.length > 1)
      states.add(action.foreign ? STATES.reorderForeign : STATES.reorderAll);
  });
  return states;
}

// ============================================================
// 状態に入る構成済み履歴
// ============================================================

const piece = (title: string, composer = ""): Piece => ({ title, composer });
const performance = (
  performers: Person[],
  pieces: Piece[] = [piece("曲A")],
): Input => ({ type: "performance", pieces, performers });
const built =
  (gaps: number[], actions: ReadonlyArray<ProgramAction>) =>
  (_h: ProgramHistory): ProgramHistory => ({ gaps, actions });

const CONSTRUCTED: Record<StateName, ConstructedHistory<ProgramHistory>> = {
  [STATES.appendAfterGap]: {
    name: "番号 1 と 5 の後ろに演目を足す",
    enters: [STATES.appendAfterGap],
    build: built(
      [1, 4],
      [{ kind: "create", input: performance(["organizer"]) }],
    ),
  },
  [STATES.reorderAll]: {
    name: "番号 10・20・30 の演目を回して並べ替える",
    enters: [STATES.reorderAll],
    build: built([5, 5, 5], [{ kind: "reorder", shift: 2, foreign: false }]),
  },
  [STATES.reorderForeign]: {
    name: "他の会の演目を先頭に混ぜて並べ替える",
    enters: [STATES.reorderForeign],
    build: built([1, 1], [{ kind: "reorder", shift: 1, foreign: true }]),
  },
  [STATES.deleteMiddle]: {
    name: "3 件の真ん中を消してから、演目を足す",
    enters: [STATES.deleteMiddle],
    build: built(
      [1, 1, 1],
      [
        { kind: "delete", pick: 1, foreign: false },
        { kind: "create", input: performance(["performer"]) },
      ],
    ),
  },
  [STATES.replace]: {
    name: "演目の曲を 2 曲に、出演者を 2 人に入れ替える",
    enters: [STATES.replace],
    build: built(
      [1],
      [
        {
          kind: "update",
          foreign: false,
          pick: 0,
          input: performance(
            ["organizer", "performer"],
            [piece(" 曲B ", " 作曲者 "), piece("曲A")],
          ),
        },
      ],
    ),
  },
  [STATES.noPerformer]: {
    name: "出演者のいない演奏を足そうとし、編集しようとする",
    enters: [STATES.noPerformer],
    build: built(
      [1],
      [
        { kind: "create", input: performance([]) },
        { kind: "update", pick: 0, foreign: false, input: performance([]) },
      ],
    ),
  },
  [STATES.foreignPerformer]: {
    name: "他の会の人を出演者にして演目を足そうとする",
    enters: [STATES.foreignPerformer],
    build: built([1], [{ kind: "create", input: performance(["foreign"]) }]),
  },
  [STATES.blankTitle]: {
    name: "題名が空白だけの曲で編集しようとする",
    enters: [STATES.blankTitle],
    build: built(
      [1],
      [
        {
          kind: "update",
          foreign: false,
          pick: 0,
          input: performance(["organizer"], [piece("  ")]),
        },
      ],
    ),
  },
  [STATES.updateDeleted]: {
    name: "演目を消してから、その演目を編集しようとする",
    enters: [STATES.updateDeleted],
    build: built(
      [1, 1],
      [
        { kind: "delete", pick: 0, foreign: false },
        {
          kind: "update",
          pick: 0,
          foreign: false,
          input: performance(["organizer"]),
        },
      ],
    ),
  },
  [STATES.updateForeign]: {
    name: "他の会の演目に曲を入れようとする",
    enters: [STATES.updateForeign],
    build: built(
      [1],
      [
        {
          kind: "update",
          pick: 0,
          foreign: true,
          input: performance(["organizer"]),
        },
      ],
    ),
  },
  [STATES.deleteForeign]: {
    name: "他の会の演目を消そうとする",
    enters: [STATES.deleteForeign],
    build: built([1], [{ kind: "delete", pick: 0, foreign: true }]),
  },
};

function histories(states: ReadonlyArray<StateName>) {
  return {
    arbitrary: historyArb,
    states,
    measured: ALL_STATES.filter((state) => !states.includes(state)),
    runs: 30,
    fixedSeeds: [20261205],
    bases: 1,
    constructed: states.map((state) => CONSTRUCTED[state]),
  };
}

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
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: 演目の並びと中身の法則 P1・P2 を採用";
const LIMITS =
  "演目を消したあとの番号の詰め方と、一部の演目だけを渡した並べ替えは決まりがないので前後だけを見る。演奏以外の種別は 1 曲だけ作る。予定時刻・所要時間・備考は空欄。主催者だけが操作し、役割と段階は guards oracle が見る。操作は 8 件まで";

/** 他の会の演目は、番号 9・曲なしのまま変わらない */
const FOREIGN = { sortOrder: 9, pieces: 0 };

const shared = {
  model: (plan: ProgramHistory) => expectedPrograms(plan),
  reached,
  driver,
};

// ============================================================
// 法則
// ============================================================

oracleProperty({
  ...shared,
  id: "programs-P1-order",
  law: {
    statement:
      "追加した演目は並びの末尾に付く。並べ替えは渡した順に並べ、この会の演目だけを全部渡したときは番号を 1..N にする。消すと、残りの前後は変わらない。他の会の演目は変わらない",
    authority: `docs/requirements.md L163-164（並び順は sortOrder で管理し、並び替えはドラッグ＆ドロップ）、既存テスト「配列 index 通りに sortOrder を 1..N に再付番する」「他イベントの programId は黙って無視される」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/program/_actions.ts#createProgram",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/program/_actions.ts#deleteProgram",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/program/_actions.ts#reorderPrograms",
  ],
  histories: histories([
    STATES.appendAfterGap,
    STATES.reorderAll,
    STATES.reorderForeign,
    STATES.deleteMiddle,
    STATES.deleteForeign,
  ]),
  check: (_plan, observations, expected) =>
    eachStep(expected, observations, "P1", (i) => {
      const state = stateAt(observations, i);
      const order = differs(
        `state#${i}`,
        "P1",
        state?.order,
        expected[i].order,
      );
      if (order) return order;
      const foreign = differs(`state#${i}`, "P1", state?.foreign, FOREIGN);
      if (foreign || !expected[i].numbered) return foreign;
      return differs(
        `state#${i}`,
        "P1",
        state?.sortOrders,
        expected[i].order.map((_, n) => n + 1),
      );
    }),
  calibrations: [
    {
      name: "calibration: P1 他の会の演目が消える",
      law: "P1",
      history: { constructed: CONSTRUCTED[STATES.deleteForeign].name },
      corrupt: (trace) =>
        corruptLast(trace, "state#", (v) => ({
          ...(v as ObservedState),
          foreign: null,
        })),
    },
    {
      name: "calibration: P1 並べ替えたのに番号が 1..N にならない",
      law: "P1",
      history: { constructed: CONSTRUCTED[STATES.reorderAll].name },
      corrupt: (trace) =>
        corruptLast(trace, "state#", (v) => ({
          ...(v as ObservedState),
          sortOrders: [11, 12, 13],
        })),
    },
    {
      name: "calibration: P1 足した演目が先頭に入る",
      law: "P1",
      history: { constructed: CONSTRUCTED[STATES.appendAfterGap].name },
      corrupt: (trace) =>
        corruptLast(trace, "state#", (v) => {
          const s = v as ObservedState;
          return { ...s, order: [2, 0, 1] };
        }),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "programs-P2-content",
  law: {
    statement:
      "演目の追加と編集は、曲と出演者を入力で入れ替える（題名と作曲者は前後の空白を落とし、作曲者の空欄は無し）。曲は 1 曲以上で題名は空白だけにできない。演奏は出演者 1 人以上、出演者はその会のメンバーに限る。断った操作は演目を変えない。消した演目と他の会の演目は編集できない",
    authority: `docs/requirements.md L158-176（出演者の紐付け、曲目は全削除→全挿入、プログラムと曲目のバリデーション表）、既存テスト「composer の "" は null に正規化される」「他イベントの member を performerIds に混ぜるとエラー」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/program/_actions.ts#createProgram",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/program/_actions.ts#updateProgram",
  ],
  histories: histories([
    STATES.replace,
    STATES.noPerformer,
    STATES.foreignPerformer,
    STATES.blankTitle,
    STATES.updateDeleted,
    STATES.updateForeign,
  ]),
  check: (_plan, observations, expected) =>
    eachStep(
      expected,
      observations,
      "P2",
      (i) =>
        (i === 0
          ? undefined
          : differs(
              `outcome#${i}`,
              "P2",
              valueAt(observations, `outcome#${i}`),
              expected[i].outcome,
            )) ??
        differs(
          `state#${i}`,
          "P2",
          stateAt(observations, i)?.programs,
          expected[i].programs,
        ) ??
        differs(`state#${i}`, "P2", stateAt(observations, i)?.foreign, FOREIGN),
    ),
  calibrations: [
    {
      name: "calibration: P2 他の会の演目に曲が入る",
      law: "P2",
      history: { constructed: CONSTRUCTED[STATES.updateForeign].name },
      corrupt: (trace) =>
        corruptLast(trace, "state#", (v) => ({
          ...(v as ObservedState),
          foreign: { sortOrder: 9, pieces: 1 },
        })),
    },
    {
      name: "calibration: P2 出演者のいない演奏を受け付ける",
      law: "P2",
      history: { constructed: CONSTRUCTED[STATES.noPerformer].name },
      corrupt: (trace) => corruptLast(trace, "outcome#", () => "ok"),
    },
    {
      name: "calibration: P2 作曲者の空白が残る",
      law: "P2",
      history: { constructed: CONSTRUCTED[STATES.replace].name },
      corrupt: (trace) =>
        corruptLast(trace, "state#", (v) => {
          const s = v as ObservedState;
          return {
            ...s,
            programs: s.programs.map((p) =>
              p
                ? {
                    ...p,
                    pieces: p.pieces.map((x) => ({
                      ...x,
                      composer: " 作曲者 ",
                    })),
                  }
                : p,
            ),
          };
        }),
    },
  ],
});
