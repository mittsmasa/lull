/*
 * この oracle は、招待状の半券と受付の記録に出る「本人と同伴者」の文と並びが、
 * 回答の内容から JSDoc どおりに決まることを保証する。見るのは partyMembers の並び、
 * partyLabel（半券の Guest 欄）、admitCount（入場人数）、answerSummary（回答の並び）の
 * 戻り値。対象は src/app/i/[token]/_components/guest-party.ts の 4 つと、それが使う
 * selfName。
 *
 * ```ts
 * partyLabel({ guestName: "山田 太郎", companions: [花子, 次郎], ... }) // → "山田 太郎 ほか 2 名"
 * partyLabel({ guestName: null, companions: [], ... }) // → "ご本人"
 * answerSummary({ afterPartyAttendance: "attending", companions: [花子, 次郎（懇親会）] })
 *   // → "山田 太郎（懇親会）・花子・次郎（懇親会）"
 * partyMembers({ checkedIn: false, checkedInAt: 1000, ... })[0].checkedInAt // → null
 * ```
 *
 * 間違えやすいのは、受付を取り消した人の受付時刻。checkedIn が false に戻っても
 * checkedInAt の記録は残ることがある。時刻をそのまま写すと、来ていない人に
 * 「受付 19:02」が出る。
 *
 * 動く部品は 2 つある。本人（名前が無いこともある）と、回答の順に並ぶ同伴者。どちらも
 * 受付済みか、受付時刻、懇親会に出るかを持つ。
 *
 * 法則は 2 つ。
 * G1：partyMembers は本人を先頭に、同伴者を渡された順に並べる。各人の名前・受付済み
 *     か・懇親会の参加を写し、受付時刻は受付済みの人だけ写してほかは null にする。
 *     key は本人が "self"、同伴者がその id。
 * G2：本人の呼び名は名前（null のときだけ「ご本人」。空文字はそのまま）。半券の Guest
 *     欄は呼び名で、同伴者が N 人（N ≥ 1）なら「呼び名 ほか N 名」。入場人数は 1 + N。
 *     回答の並びは本人・同伴者の順に名前を「・」でつなぎ、懇親会に出る人だけ
 *     「（懇親会）」を付ける。
 * 法則が破れると、半券の人数と受付で入れる人数がずれる、来ていない人に受付時刻が出る、
 * 懇親会の人数を数え違える、といったことが起きる。
 *
 * 履歴は、本人の名前（null・空文字・「・」を含む名前など）、本人の懇親会（null・出る・
 * 出ない）、本人の受付と受付時刻、同伴者 0〜4 人（名前・懇親会・受付・受付時刻）。
 * モデル（guest-view.oracle.model.ts）は法則の文から並びと文を出す。Driver は 4 つの
 * 関数を呼び、戻り値をそのまま観測する。
 *
 * 限界：同伴者の id は 5 種から選ぶので重なることがある（key は id を写すだけ）。
 * 名前の長さで切り詰めることはしない（画面の CSS が受け持つ）。
 */
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type {
  ConstructedHistory,
  Observation,
  Verdict,
} from "@tanstack/oracles";
import fc from "fast-check";
import {
  admitCount,
  answerSummary,
  partyLabel,
  partyMembers,
} from "../../src/app/i/[token]/_components/guest-party";
import {
  expectedMembers,
  expectedPartyTexts,
  type ModelCompanion,
  type ModelMember,
  type ModelParty,
} from "./guest-view.oracle.model";

// ============================================================
// 履歴の文法
// ============================================================

const checkedInAtArb = fc.oneof(
  fc.constant(null),
  fc.integer({ min: 0, max: 10_000 }),
);
const companionArb: fc.Arbitrary<ModelCompanion> = fc.record({
  id: fc.constantFrom("c1", "c2", "c3", "c4", "c5"),
  name: fc.constantFrom("山田 花子", "次郎", "A・B", ""),
  afterPartyAttending: fc.boolean(),
  checkedIn: fc.boolean(),
  checkedInAt: checkedInAtArb,
});
const historyArb: fc.Arbitrary<ModelParty> = fc.record({
  guestName: fc.constantFrom<string | null>(
    "山田 太郎",
    null,
    "",
    "ご本人",
    "寿限無寿限無五劫の擦り切れ",
  ),
  afterPartyAttendance: fc.constantFrom<ModelParty["afterPartyAttendance"]>(
    null,
    "attending",
    "declined",
  ),
  checkedIn: fc.boolean(),
  checkedInAt: checkedInAtArb,
  companions: fc.array(companionArb, { maxLength: 4 }),
});

// ============================================================
// Driver
// ============================================================

function driver(
  history: ModelParty,
  observe: (checkpoint: string, value: unknown) => void,
): void {
  try {
    observe("members", partyMembers(history));
    observe("label", partyLabel(history));
    observe("admit", admitCount(history));
    observe("summary", answerSummary(history));
  } catch (error) {
    observe("error", error instanceof Error ? error.message : String(error));
  }
}

// ============================================================
// Model と Check
// ============================================================

type Expected = {
  members: ModelMember[];
  label: string;
  admit: number;
  summary: string;
};

function model(history: ModelParty): Expected {
  return { members: expectedMembers(history), ...expectedPartyTexts(history) };
}

function valueAt(
  observations: ReadonlyArray<Observation>,
  checkpoint: string,
): unknown {
  return observations.find((o) => o.checkpoint === checkpoint)?.value;
}

function guarded(
  observations: ReadonlyArray<Observation>,
  law: string,
  compare: () => Verdict | undefined,
): Verdict {
  const error = valueAt(observations, "error");
  if (error !== undefined)
    return violation(
      "error",
      `本番が例外を投げた: ${JSON.stringify(error)}`,
      law,
    );
  return compare() ?? pass;
}

// ============================================================
// Reach
// ============================================================

const STATES = {
  staleSelfTime: "受付していない本人に受付時刻の記録が残る",
  staleCompanionTime: "受付していない同伴者に受付時刻の記録が残る",
  checkedInNoTime: "受付済みで受付時刻が無い",
  manyCompanions: "同伴者が 2 人以上",
  noName: "名前が無い招待",
  emptyName: "名前が空文字",
  mixedAfterParty: "懇親会に出る人と出ない人が混ざる",
  selfDeclinedCompanionAttends: "本人は懇親会に出ず、同伴者が出る",
} as const;
type StateName = (typeof STATES)[keyof typeof STATES];
const ALL_STATES = Object.values(STATES) as StateName[];

function reached(history: ModelParty): Iterable<string> {
  const states = new Set<StateName>();
  if (!history.checkedIn && history.checkedInAt !== null)
    states.add(STATES.staleSelfTime);
  if (history.companions.some((c) => !c.checkedIn && c.checkedInAt !== null))
    states.add(STATES.staleCompanionTime);
  if (
    (history.checkedIn && history.checkedInAt === null) ||
    history.companions.some((c) => c.checkedIn && c.checkedInAt === null)
  )
    states.add(STATES.checkedInNoTime);
  if (history.companions.length >= 2) states.add(STATES.manyCompanions);
  if (history.guestName === null) states.add(STATES.noName);
  if (history.guestName === "") states.add(STATES.emptyName);
  const flags = [
    history.afterPartyAttendance === "attending",
    ...history.companions.map((c) => c.afterPartyAttending),
  ];
  if (flags.includes(true) && flags.includes(false))
    states.add(STATES.mixedAfterParty);
  if (
    history.afterPartyAttendance === "declined" &&
    history.companions.some((c) => c.afterPartyAttending)
  )
    states.add(STATES.selfDeclinedCompanionAttends);
  return states;
}

// ============================================================
// 状態に入る構成済み履歴
// ============================================================

const companion = (
  id: string,
  name: string,
  over: Partial<ModelCompanion> = {},
): ModelCompanion => ({
  id,
  name,
  afterPartyAttending: false,
  checkedIn: false,
  checkedInAt: null,
  ...over,
});

const built =
  (over: Partial<ModelParty>) =>
  (g: ModelParty): ModelParty => ({ ...g, ...over });

const CONSTRUCTED: Record<StateName, ConstructedHistory<ModelParty>> = {
  [STATES.staleSelfTime]: {
    name: "本人の受付を取り消し、時刻の記録だけ残る",
    enters: [STATES.staleSelfTime],
    build: built({ checkedIn: false, checkedInAt: 1000 }),
  },
  [STATES.staleCompanionTime]: {
    name: "同伴者の一人は受付済み、もう一人は取り消して時刻が残る",
    enters: [STATES.staleCompanionTime, STATES.manyCompanions],
    build: built({
      companions: [
        companion("c1", "山田 花子", { checkedIn: true, checkedInAt: 2000 }),
        companion("c2", "次郎", { checkedIn: false, checkedInAt: 3000 }),
      ],
    }),
  },
  [STATES.checkedInNoTime]: {
    name: "本人は受付済みだが受付時刻が無い",
    enters: [STATES.checkedInNoTime],
    build: built({ checkedIn: true, checkedInAt: null }),
  },
  [STATES.manyCompanions]: {
    name: "同伴者が 3 人",
    enters: [STATES.manyCompanions],
    build: built({
      companions: [
        companion("c1", "山田 花子"),
        companion("c2", "次郎"),
        companion("c3", "A・B"),
      ],
    }),
  },
  [STATES.noName]: {
    name: "名前の無い招待に同伴者が 1 人",
    enters: [STATES.noName],
    build: built({ guestName: null, companions: [companion("c1", "次郎")] }),
  },
  [STATES.emptyName]: {
    name: "名前が空文字の招待",
    enters: [STATES.emptyName],
    build: built({ guestName: "" }),
  },
  [STATES.mixedAfterParty]: {
    name: "本人と二人目の同伴者だけ懇親会に出る",
    enters: [STATES.mixedAfterParty, STATES.manyCompanions],
    build: built({
      afterPartyAttendance: "attending",
      companions: [
        companion("c1", "山田 花子"),
        companion("c2", "次郎", { afterPartyAttending: true }),
      ],
    }),
  },
  [STATES.selfDeclinedCompanionAttends]: {
    name: "本人は懇親会を欠席し、同伴者が出る",
    enters: [STATES.selfDeclinedCompanionAttends, STATES.mixedAfterParty],
    build: built({
      afterPartyAttendance: "declined",
      companions: [companion("c1", "山田 花子", { afterPartyAttending: true })],
    }),
  },
};

function histories(states: ReadonlyArray<StateName>) {
  return {
    arbitrary: historyArb,
    states,
    measured: ALL_STATES.filter((state) => !states.includes(state)),
    runs: 100,
    fixedSeeds: [20261205],
    constructed: states.map((state) => CONSTRUCTED[state]),
  };
}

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
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: guest-party.ts のコメントを根拠に法則 G1・G2 を採用";
const LIMITS =
  "同伴者は 4 人まで、id は 5 種から選ぶ。名前は 5 種（null・空文字を含む）、受付時刻は null か 0〜10000";

const shared = { model, reached: (h: ModelParty) => reached(h), driver };

// ============================================================
// 法則
// ============================================================

oracleProperty({
  ...shared,
  id: "guest-party-G1-members",
  law: {
    statement:
      'partyMembers は本人を先頭に、同伴者を渡された順に並べる。各人の名前・受付済みか・懇親会の参加を写し、受付時刻は受付済みの人だけ写してほかは null にする。key は本人が "self"、同伴者がその id',
    authority: `src/app/i/[token]/_components/guest-party.ts partyMembers の JSDoc「受付の記録を人ごとに並べる（本人が先頭）」。既存テスト「本人を先頭に、同伴者を回答の順で並べる」「受付していない人の受付時刻は、記録が残っていても出さない」「懇親会の参加を人ごとに持つ」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/app/i/[token]/_components/guest-party.ts#partyMembers"],
  histories: histories([
    STATES.staleSelfTime,
    STATES.staleCompanionTime,
    STATES.checkedInNoTime,
    STATES.manyCompanions,
    STATES.mixedAfterParty,
  ]),
  check: (_history, observations, expected) =>
    guarded(observations, "G1", () =>
      differs(
        "members",
        "G1",
        valueAt(observations, "members"),
        expected.members,
      ),
    ),
  calibrations: [
    {
      name: "受付を取り消した本人に受付時刻を出す",
      law: "G1",
      history: { constructed: CONSTRUCTED[STATES.staleSelfTime].name },
      corrupt: (trace) =>
        corrupt(trace, "members", (v) => {
          const [self, ...others] = v as ModelMember[];
          return [{ ...self, checkedInAt: 1000 }, ...others];
        }),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "guest-party-G2-texts",
  law: {
    statement:
      "本人の呼び名は名前（null のときだけ「ご本人」。空文字はそのまま）。半券の Guest 欄は呼び名で、同伴者が N 人（N ≥ 1）なら「呼び名 ほか N 名」。入場人数は 1 + N。回答の並びは本人・同伴者の順に名前を「・」でつなぎ、懇親会に出る人だけ「（懇親会）」を付ける",
    authority: `src/app/i/[token]/_components/guest-party.ts の JSDoc「本人の呼び名。名前が無い招待（代理で進めた等）でも行を作れるようにする」「半券の Guest 欄（「山田 太郎 ほか 2 名」）」「入場できる人数（本人 + 同伴者）」「回答の人ごとの並び（「山田 太郎（懇親会）・山田 花子」）」。名前が空文字のときは呼び名も空のまま（回答 action は空の名前を弾く）。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/app/i/[token]/_components/guest-party.ts#partyLabel",
    "src/app/i/[token]/_components/guest-party.ts#admitCount",
    "src/app/i/[token]/_components/guest-party.ts#answerSummary",
    "src/app/i/[token]/_components/guest-party.ts#selfName",
  ],
  histories: histories([
    STATES.manyCompanions,
    STATES.noName,
    STATES.emptyName,
    STATES.mixedAfterParty,
    STATES.selfDeclinedCompanionAttends,
  ]),
  check: (_history, observations, expected) =>
    guarded(
      observations,
      "G2",
      () =>
        differs(
          "label",
          "G2",
          valueAt(observations, "label"),
          expected.label,
        ) ??
        differs(
          "admit",
          "G2",
          valueAt(observations, "admit"),
          expected.admit,
        ) ??
        differs(
          "summary",
          "G2",
          valueAt(observations, "summary"),
          expected.summary,
        ),
    ),
  calibrations: [
    {
      name: "名前の無い招待の半券を空にする",
      law: "G2",
      history: { constructed: CONSTRUCTED[STATES.noName].name },
      corrupt: (trace) => corrupt(trace, "label", () => " ほか 1 名"),
    },
    {
      name: "懇親会を欠席した本人にも「（懇親会）」を付ける",
      law: "G2",
      history: {
        constructed: CONSTRUCTED[STATES.selfDeclinedCompanionAttends].name,
      },
      corrupt: (trace) =>
        corrupt(
          trace,
          "summary",
          () => "山田 太郎（懇親会）・山田 花子（懇親会）",
        ),
    },
  ],
});
