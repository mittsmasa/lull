/*
 * この oracle は、ホームに出す懇親会の人数・来場していない組・お金の集計が、招待ごとの
 * 行から event-stats.ts のコメントどおりに出ることを保証する。見るのは
 * summarizeGuestRows の戻り値。対象は summarizeGuestRows と toBillingRows。
 *
 * ```ts
 * summarizeGuestRows([出席・懇親会参加・同伴者 2 人（1 人参加）], fees)
 *   // → afterPartyAttendees 2
 * summarizeGuestRows([出席・本人来場・同伴者未来場], fees) // → notArrivedGroupCount 1
 * summarizeGuestRows([欠席で無効化・受領 3000（取消なし）], fees)
 *   // → money.refundPendingCount 1、refundPendingAmount 3000
 * summarizeGuestRows([出席で無効化・受領 3000], fees) // → どの数にも入らない
 * ```
 *
 * 間違えやすいのは、無効化された招待の扱いが数ごとに違うこと。懇親会の人数と来場待ちは
 * 「出席で無効化されていない」招待だけを数える。お金は「出席で無効化された」招待だけを
 * 外し、欠席・未回答は無効化されていても受領が残れば返金待ちに数える。無効化された招待を
 * 一律に外すと、返金待ちが消える。
 *
 * 動く部品は 3 つ。「出席で無効化されていない」招待（現役の出席）、招待ごとの「台帳」
 * （取消されていない受領の合計）、お金に渡す「集計対象」（出席で無効化された招待を
 * 除いたもの）。
 *
 * 法則は 3 つ。
 * E1：懇親会の人数は、現役の出席それぞれの懇親会人数（payment の L3）の和。
 * E2：来場していない組は、現役の出席のうち本人か同伴者のだれかが未来場の招待の数。
 * E3：money は、集計対象を、台帳の合計を受領額として summarizeMoney の法則 S1〜S3 で
 *     集計した値。
 * 法則が破れると、ホームの懇親会の人数、来場待ちの組、受付で受け取る額と返金待ちが
 * 一覧とずれる。
 *
 * 履歴は、料金設定と招待 0〜6 件。招待は出欠、無効化の有無、本人の来場、懇親会の回答、
 * 同伴者 0〜3 人（来場と懇親会）、受領の行 0〜3 件（取消の有無）を持つ。モデルは
 * payment.oracle.model.ts の請求額（billing）と集計（expectedSummary）を使い、台帳は
 * 取消されていない行の金額を足して出す。Driver は summarizeGuestRows を呼び、戻り値を
 * そのまま観測する。
 *
 * 限界：料金・金額・人数は 0 以上の整数（円・人）に限る。生成するのは料金 0〜20000 円、
 * 受領 0〜30000 円、招待 6 件、同伴者 3 人、受領の行 3 件まで。受領の並びと方法は
 * お金の数に影響しないので見ない（payment の L4 が受け持つ）。
 */
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type {
  ConstructedHistory,
  Observation,
  Verdict,
} from "@tanstack/oracles";
import fc from "fast-check";
import { summarizeGuestRows } from "../../src/lib/event-stats";
import {
  billing,
  expectedSummary,
  type ModelSettings,
  type SummaryExpectation,
} from "./payment.oracle.model";

// ============================================================
// 履歴の文法
// ============================================================

type StatsPayment = {
  id: string;
  amount: number;
  method: "stripe" | "cash" | "electronic" | "manual";
  receivedAt: number;
  checkoutSessionId: string | null;
  voidedAt: number | null;
};
type StatsRow = {
  status: "pending" | "accepted" | "declined";
  invalidatedAt: number | null;
  checkedIn: boolean;
  afterPartyAttendance: "attending" | "declined" | null;
  payments: StatsPayment[];
  companions: { checkedIn: boolean; afterPartyAttending: boolean }[];
};
type StatsHistory = { fees: ModelSettings; rows: StatsRow[] };

const paymentArb: fc.Arbitrary<StatsPayment> = fc.record({
  id: fc.constantFrom("p1", "p2", "p3"),
  amount: fc.integer({ min: 0, max: 30000 }),
  method: fc.constantFrom<StatsPayment["method"]>(
    "stripe",
    "cash",
    "electronic",
    "manual",
  ),
  receivedAt: fc.integer({ min: 0, max: 20 }),
  checkoutSessionId: fc.constantFrom(null, "cs_1"),
  voidedAt: fc.oneof(fc.constant(null), fc.integer({ min: 0, max: 20 })),
});
const rowArb: fc.Arbitrary<StatsRow> = fc.record({
  status: fc.constantFrom<StatsRow["status"]>(
    "pending",
    "accepted",
    "declined",
  ),
  invalidatedAt: fc.oneof(
    { arbitrary: fc.constant(null), weight: 3 },
    { arbitrary: fc.integer({ min: 1, max: 20 }), weight: 1 },
  ),
  checkedIn: fc.boolean(),
  afterPartyAttendance: fc.constantFrom<StatsRow["afterPartyAttendance"]>(
    "attending",
    "declined",
    null,
  ),
  payments: fc.array(paymentArb, { maxLength: 3 }),
  companions: fc.array(
    fc.record({ checkedIn: fc.boolean(), afterPartyAttending: fc.boolean() }),
    { maxLength: 3 },
  ),
});
const historyArb: fc.Arbitrary<StatsHistory> = fc.record({
  fees: fc.record({
    attendanceFee: fc.integer({ min: 0, max: 20000 }),
    afterPartyEnabled: fc.boolean(),
    afterPartyFee: fc.integer({ min: 0, max: 20000 }),
  }),
  rows: fc.array(rowArb, { maxLength: 6 }),
});

// ============================================================
// モデル
// ============================================================

type StatsExpectation = {
  afterPartyAttendees: number;
  notArrivedGroupCount: number;
  money: SummaryExpectation;
};

/** 現役の出席: 出席で、無効化されていない */
const activeAttendance = (row: StatsRow) =>
  row.status === "accepted" && row.invalidatedAt === null;

/** 台帳: 取消されていない受領の合計 */
const ledgerTotal = (row: StatsRow) =>
  row.payments.reduce(
    (sum, p) => (p.voidedAt === null ? sum + p.amount : sum),
    0,
  );

const answerOf = (row: StatsRow) => ({
  status: row.status,
  companionCount: row.companions.length,
  afterPartyAttendance: row.afterPartyAttendance,
  afterPartyCompanionCount: row.companions.filter((c) => c.afterPartyAttending)
    .length,
});

function model(history: StatsHistory): StatsExpectation {
  const active = history.rows.filter(activeAttendance);
  return {
    // E1: 現役の出席の懇親会人数（L3）の和
    afterPartyAttendees: active.reduce(
      (sum, row) => sum + billing(history.fees, answerOf(row)).afterPartyCount,
      0,
    ),
    // E2: 現役の出席のうち、だれかが未来場の招待
    notArrivedGroupCount: active.filter(
      (row) => !row.checkedIn || row.companions.some((c) => !c.checkedIn),
    ).length,
    // E3: 出席で無効化された招待だけを除き、台帳の合計を受領額にして S1〜S3
    money: expectedSummary({
      settings: history.fees,
      invitations: history.rows
        .filter(
          (row) => !(row.status === "accepted" && row.invalidatedAt !== null),
        )
        .map((row) => ({ ...answerOf(row), paidAmount: ledgerTotal(row) })),
    }),
  };
}

// ============================================================
// Driver と Check
// ============================================================

function driver(
  history: StatsHistory,
  observe: (checkpoint: string, value: unknown) => void,
): void {
  try {
    observe("summary", summarizeGuestRows(history.rows, history.fees));
  } catch (error) {
    observe("error", error instanceof Error ? error.message : String(error));
  }
}

const valueAt = (
  observations: ReadonlyArray<Observation>,
  checkpoint: string,
) => observations.find((o) => o.checkpoint === checkpoint)?.value;

function checkField(
  observations: ReadonlyArray<Observation>,
  law: string,
  pick: (summary: StatsExpectation) => unknown,
  expected: StatsExpectation,
): Verdict {
  const error = valueAt(observations, "error");
  if (error !== undefined)
    return violation(
      "error",
      `本番が例外を投げた: ${JSON.stringify(error)}`,
      law,
    );
  const summary = valueAt(observations, "summary") as
    | StatsExpectation
    | undefined;
  if (summary === undefined || summary === null)
    return violation("summary", "集計が返らなかった", law);
  return differs("summary", law, pick(summary), pick(expected)) ?? pass;
}

// ============================================================
// Reach
// ============================================================

const STATES = {
  partyCompanions: "現役の出席で、同伴者が懇親会に参加",
  partyDisabledAnswered: "懇親会が無効なのに参加の回答が残る",
  partyNotActive: "欠席か無効化された出席に、懇親会の参加の回答が残る",
  guestInCompanionOut: "本人は来場、同伴者が未来場",
  notArrivedNotActive: "欠席か無効化された出席に、未来場の人がいる",
  refundInvalidated: "欠席で無効化された招待に受領が残る",
  acceptedInvalidatedPaid: "出席で無効化された招待に受領が残る",
  voidedRow: "取消済みの受領の行がある",
  offsetting: "過受領と不足が別々の出席にある",
} as const;
type StateName = (typeof STATES)[keyof typeof STATES];
const ALL_STATES = Object.values(STATES) as StateName[];

function reached(history: StatsHistory): Iterable<string> {
  const states = new Set<StateName>();
  let over = false;
  let under = false;
  for (const row of history.rows) {
    const active = activeAttendance(row);
    if (active && row.companions.some((c) => c.afterPartyAttending))
      states.add(STATES.partyCompanions);
    if (
      active &&
      !history.fees.afterPartyEnabled &&
      row.afterPartyAttendance === "attending"
    )
      states.add(STATES.partyDisabledAnswered);
    if (!active && row.afterPartyAttendance === "attending")
      states.add(STATES.partyNotActive);
    if (active && row.checkedIn && row.companions.some((c) => !c.checkedIn))
      states.add(STATES.guestInCompanionOut);
    if (!active && (!row.checkedIn || row.companions.some((c) => !c.checkedIn)))
      states.add(STATES.notArrivedNotActive);
    if (
      row.status === "declined" &&
      row.invalidatedAt !== null &&
      ledgerTotal(row) > 0
    )
      states.add(STATES.refundInvalidated);
    if (
      row.status === "accepted" &&
      row.invalidatedAt !== null &&
      ledgerTotal(row) > 0
    )
      states.add(STATES.acceptedInvalidatedPaid);
    if (row.payments.some((p) => p.voidedAt !== null))
      states.add(STATES.voidedRow);
    if (active) {
      const owed = billing(history.fees, answerOf(row)).total;
      if (ledgerTotal(row) > owed) over = true;
      if (ledgerTotal(row) < owed) under = true;
    }
  }
  if (over && under) states.add(STATES.offsetting);
  return states;
}

// ============================================================
// 状態に入る構成済み履歴
// ============================================================

const FEES: ModelSettings = {
  attendanceFee: 3000,
  afterPartyEnabled: true,
  afterPartyFee: 5000,
};
const baseRow: StatsRow = {
  status: "accepted",
  invalidatedAt: null,
  checkedIn: false,
  afterPartyAttendance: null,
  payments: [],
  companions: [],
};
const pay = (amount: number, voidedAt: number | null = null): StatsPayment => ({
  id: "p1",
  amount,
  method: "stripe",
  receivedAt: 1,
  checkoutSessionId: null,
  voidedAt,
});
const companion = (checkedIn: boolean, afterPartyAttending: boolean) => ({
  checkedIn,
  afterPartyAttending,
});
/** 生成した招待の後ろに、状態に入る招待を足す */
const withRows =
  (rows: StatsRow[], fees: Partial<ModelSettings> = {}) =>
  (g: StatsHistory): StatsHistory => ({
    fees: { ...FEES, ...fees },
    rows: [...g.rows.slice(0, 2), ...rows],
  });

const CONSTRUCTED: Record<StateName, ConstructedHistory<StatsHistory>> = {
  [STATES.partyCompanions]: {
    name: "懇親会に本人と同伴者 1 人が参加",
    enters: [STATES.partyCompanions],
    build: withRows([
      {
        ...baseRow,
        afterPartyAttendance: "attending",
        companions: [companion(false, true), companion(false, false)],
      },
    ]),
  },
  [STATES.partyDisabledAnswered]: {
    name: "懇親会を無効にしたあとに参加の回答が残る",
    enters: [STATES.partyDisabledAnswered],
    build: withRows(
      [
        {
          ...baseRow,
          afterPartyAttendance: "attending",
          companions: [companion(false, true)],
        },
      ],
      { afterPartyEnabled: false },
    ),
  },
  [STATES.partyNotActive]: {
    name: "欠席と無効化された出席に参加の回答が残る",
    enters: [STATES.partyNotActive],
    build: withRows([
      { ...baseRow, status: "declined", afterPartyAttendance: "attending" },
      { ...baseRow, invalidatedAt: 1, afterPartyAttendance: "attending" },
    ]),
  },
  [STATES.guestInCompanionOut]: {
    name: "本人だけ来場した組",
    enters: [STATES.guestInCompanionOut],
    build: withRows([
      { ...baseRow, checkedIn: true, companions: [companion(false, false)] },
    ]),
  },
  [STATES.notArrivedNotActive]: {
    name: "欠席と無効化された出席が未来場",
    enters: [STATES.notArrivedNotActive],
    build: withRows([
      { ...baseRow, status: "declined" },
      { ...baseRow, invalidatedAt: 1 },
    ]),
  },
  [STATES.refundInvalidated]: {
    name: "欠席で無効化された招待に 3000 円が残る",
    enters: [STATES.refundInvalidated],
    build: withRows([
      {
        ...baseRow,
        status: "declined",
        invalidatedAt: 1,
        payments: [pay(3000)],
      },
    ]),
  },
  [STATES.acceptedInvalidatedPaid]: {
    name: "出席で無効化された招待に 3000 円が残る",
    enters: [STATES.acceptedInvalidatedPaid],
    build: withRows([{ ...baseRow, invalidatedAt: 1, payments: [pay(3000)] }]),
  },
  [STATES.voidedRow]: {
    name: "取消した受領と残る受領",
    enters: [STATES.voidedRow],
    build: withRows([
      { ...baseRow, payments: [pay(2000, 5), pay(1000)] },
      { ...baseRow, status: "declined", payments: [pay(4000, 3)] },
    ]),
  },
  [STATES.offsetting]: {
    name: "過受領と不足が相殺する 2 組",
    enters: [STATES.offsetting],
    build: (): StatsHistory => ({
      fees: FEES,
      rows: [
        { ...baseRow, payments: [pay(5000)] },
        { ...baseRow, payments: [pay(1000)] },
      ],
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

/** summary の一部を書き換えた trace（calibration 用） */
const corruptSummary =
  (change: (summary: StatsExpectation) => StatsExpectation) =>
  (trace: ReadonlyArray<Observation>) =>
    trace.map((o) =>
      o.checkpoint === "summary"
        ? { ...o, value: change(o.value as StatsExpectation) }
        : o,
    );

const AUTHORITY_DECISION =
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: event-stats.ts のコメントを根拠に法則 E1〜E3 を採用";
const LIMITS =
  "料金 0〜20000 円、受領 0〜30000 円、招待 6 件、同伴者 3 人、受領の行 3 件まで。受領の並びと方法は見ない";

const shared = { model, reached, driver };

// ============================================================
// 法則
// ============================================================

oracleProperty({
  ...shared,
  id: "event-stats-E1-after-party",
  law: {
    statement:
      "懇親会の人数は、出席で無効化されていない招待それぞれの懇親会人数（懇親会が有効で本人が参加なら 1 + 参加する同伴者、それ以外は 0）の和",
    authority: `src/lib/event-stats.ts GuestSummary.afterPartyAttendees のコメント「懇親会に参加する人数（countAfterPartyHeads の合計）」、isActiveAttendance の JSDoc「出席人数・来場・懇親会はこの招待の本人 + 同伴者を数える」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/event-stats.ts#summarizeGuestRows"],
  histories: histories([
    STATES.partyCompanions,
    STATES.partyDisabledAnswered,
    STATES.partyNotActive,
  ]),
  check: (_history, observations, expected) =>
    checkField(observations, "E1", (s) => s.afterPartyAttendees, expected),
  calibrations: [
    {
      name: "参加しない同伴者まで数える",
      law: "E1",
      history: { constructed: CONSTRUCTED[STATES.partyCompanions].name },
      corrupt: corruptSummary((s) => ({
        ...s,
        afterPartyAttendees: s.afterPartyAttendees + 1,
      })),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "event-stats-E2-not-arrived",
  law: {
    statement:
      "来場していない組は、出席で無効化されていない招待のうち、本人か同伴者のだれかが未来場の招待の数",
    authority: `src/lib/event-stats.ts GuestSummary.notArrivedGroupCount のコメント「本人か同伴者のだれかがまだ来場していない出席の組数」、isActiveAttendance の JSDoc。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/event-stats.ts#summarizeGuestRows"],
  histories: histories([
    STATES.guestInCompanionOut,
    STATES.notArrivedNotActive,
  ]),
  check: (_history, observations, expected) =>
    checkField(observations, "E2", (s) => s.notArrivedGroupCount, expected),
  calibrations: [
    {
      name: "本人が来場した組は来場済みに数える",
      law: "E2",
      history: { constructed: CONSTRUCTED[STATES.guestInCompanionOut].name },
      corrupt: corruptSummary((s) => ({
        ...s,
        notArrivedGroupCount: s.notArrivedGroupCount - 1,
      })),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "event-stats-E3-money",
  law: {
    statement:
      "money は、出席で無効化された招待だけを除いた招待を、取消されていない受領の合計を受領額として summarizeMoney の法則 S1〜S3 で集計した値",
    authority: `src/lib/event-stats.ts toBillingRows の JSDoc「出席で無効化されたものだけ外す。欠席・未回答は、無効化されていても受領が残れば返金待ちに数えるため残す」、GuestRow.payments のコメント「取消済みを含む受領の行（集計は toPaymentRecord を通す）」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/lib/event-stats.ts#summarizeGuestRows",
    "src/lib/event-stats.ts#toBillingRows",
  ],
  histories: histories([
    STATES.refundInvalidated,
    STATES.acceptedInvalidatedPaid,
    STATES.voidedRow,
    STATES.offsetting,
  ]),
  check: (_history, observations, expected) =>
    checkField(observations, "E3", (s) => s.money, expected),
  calibrations: [
    {
      name: "無効化された欠席の受領を返金待ちから外す",
      law: "E3",
      history: { constructed: CONSTRUCTED[STATES.refundInvalidated].name },
      corrupt: corruptSummary((s) => ({
        ...s,
        money: { ...s.money, refundPendingCount: 0, refundPendingAmount: 0 },
      })),
    },
  ],
});
