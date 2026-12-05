/*
 * この oracle は、イベント全体のお金の集計が payment.ts のコメントどおりに動くことを
 * 保証する。対象は summarizeBilling と summarizeMoney の戻り値で、ホームの
 * Money / Collect at desk / Refund pending に出る数になる。
 *
 * ```ts
 * summarizeBilling([出席・請求 3000・受領 1000, 辞退・受領 3000], settings)
 *   // → billingTotal 3000、paidTotal 1000：辞退者に残る受領は数えない
 * summarizeMoney([出席・請求 3000・受領 5000, 出席・請求 3000・受領 1000], settings)
 *   // → unpaidCount 1、dueTotal 2000：過受領の 2000 円は残額から引かない
 * summarizeMoney([辞退・受領 3000, 未回答・受領 0], settings)
 *   // → refundPendingCount 1、refundPendingAmount 3000
 * ```
 *
 * 間違えやすいのは、過受領と不足が別々の招待にあるとき。請求総額と受領総額は
 * 相殺されて差が 0 に見えるが、未払いの組数と残額は不足の招待を 1 組として残す。
 * 残額を「請求総額 − 受領総額」で出すと、ここで 0 になって回収漏れが消える。
 *
 * 動く部品は 3 つある。出席の招待だけからなる「母集団」。母集団の招待ごとの
 * 「未受領額」（請求額 − 受領額、負なら 0）。母集団の外で受領が残る「返金待ち」。
 *
 * S1：請求総額は出席の招待それぞれの請求額の和、受領総額は出席の招待の受領額の
 *     和。出席でない招待は、受領が残っていても数えない。summarizeMoney の 2 つの
 *     総額も同じ値になる。
 * S2：未払いの組数は、出席で未受領額が 0 円より大きい招待の数。残額の合計は、
 *     その招待の未受領額の和。
 * S3：返金待ちの組数は、出席でなく受領額が 0 円より大きい招待の数。額はその
 *     招待の受領額の和。
 * 法則が破れると、ホームの集計と、招待一覧の未払い・返金待ちの表示がずれる。
 *
 * 履歴は、料金設定と招待 0〜6 件（回答と受領額）。モデル（payment.oracle.model.ts
 * の expectedSummary）は、招待 1 件の請求額を payment.oracle.test.ts と同じモデルで
 * 出し、法則ごとに数え上げる。Driver は summarizeBilling と summarizeMoney を
 * 呼び、戻り値をそのまま観測する。Check は法則ごとに該当する値をモデルと比べる。
 *
 * 限界：料金・金額・人数は 0 以上の整数（円・人）に限る。生成するのは料金
 * 0〜20000 円、受領額 0〜30000 円、同伴者 0〜4 人、招待 6 件まで。招待 1 件の請求額
 * そのものの法則は payment.oracle.test.ts の L1〜L3 が受け持つ。
 */
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type {
  ConstructedHistory,
  Observation,
  Verdict,
} from "@tanstack/oracles";
import fc from "fast-check";
import { summarizeBilling, summarizeMoney } from "../../src/lib/payment";
import {
  billing,
  expectedSummary,
  type ModelSummaryInvitation,
  type SummaryExpectation,
  type SummaryPlan,
} from "./payment.oracle.model";

// ============================================================
// 履歴の文法
// ============================================================

const feeArb = fc.oneof(
  fc.constantFrom(0, 50, 3000),
  fc.integer({ min: 0, max: 20000 }),
);
// 請求額とちょうど一致する受領を起こしやすいよう、よく使う額を厚めに引く
const paidArb = fc.oneof(
  fc.constantFrom(0, 50, 1000, 3000, 6000),
  fc.integer({ min: 0, max: 30000 }),
);
const invitationArb: fc.Arbitrary<ModelSummaryInvitation> = fc.record({
  status: fc.constantFrom("pending", "accepted", "declined"),
  companionCount: fc.integer({ min: 0, max: 4 }),
  afterPartyAttendance: fc.constantFrom("attending", "declined", null),
  afterPartyCompanionCount: fc.integer({ min: 0, max: 4 }),
  paidAmount: paidArb,
});
const planArb: fc.Arbitrary<SummaryPlan> = fc.record({
  settings: fc.record({
    attendanceFee: feeArb,
    afterPartyEnabled: fc.boolean(),
    afterPartyFee: feeArb,
  }),
  invitations: fc.array(invitationArb, { maxLength: 6 }),
});

// ============================================================
// Driver
// ============================================================

/** 本番の 2 関数を呼び、戻り値をそのまま記録する。入力は呼び出しごとに写す */
function driver(
  plan: SummaryPlan,
  observe: (checkpoint: string, value: unknown) => void,
): void {
  const settings = { ...plan.settings };
  try {
    observe(
      "billing",
      summarizeBilling(
        plan.invitations.map((i) => ({ ...i })),
        settings,
      ),
    );
    observe(
      "money",
      summarizeMoney(
        plan.invitations.map((i) => ({ ...i })),
        settings,
      ),
    );
  } catch (error) {
    observe("error", error instanceof Error ? error.message : String(error));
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

type Money = SummaryExpectation;

/** 本番が例外を投げたら、どの法則でも違反にする */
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

function pick<K extends keyof Money>(
  value: unknown,
  keys: ReadonlyArray<K>,
): Pick<Money, K> | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const source = value as Record<string, unknown>;
  return Object.fromEntries(keys.map((k) => [k, source[k]])) as Pick<Money, K>;
}

// ============================================================
// Reach
// ============================================================

const STATES = {
  empty: "招待なし",
  declinedPaid: "辞退で受領あり",
  unansweredPaid: "未回答で受領あり",
  unattendedUnpaid: "未出席で受領なし",
  overpaid: "出席で過受領",
  underpaid: "出席で不足",
  exactlyPaid: "出席でちょうど受領",
  offset: "過受領と不足が別の招待にある",
  paidZeroBill: "出席で請求 0 円・受領あり",
} as const;
type StateName = (typeof STATES)[keyof typeof STATES];

function reached(plan: SummaryPlan): Iterable<string> {
  const states = new Set<StateName>();
  if (plan.invitations.length === 0) states.add(STATES.empty);
  let over = false;
  let under = false;
  for (const invitation of plan.invitations) {
    const paid = invitation.paidAmount;
    if (invitation.status !== "accepted") {
      if (paid === 0) states.add(STATES.unattendedUnpaid);
      else if (invitation.status === "declined")
        states.add(STATES.declinedPaid);
      else states.add(STATES.unansweredPaid);
      continue;
    }
    const owed = expectedSummary({
      settings: plan.settings,
      invitations: [invitation],
    }).billingTotal;
    if (paid > owed) over = true;
    if (paid < owed) under = true;
    if (paid > owed) states.add(STATES.overpaid);
    if (paid < owed) states.add(STATES.underpaid);
    if (paid === owed && paid > 0) states.add(STATES.exactlyPaid);
    if (owed === 0 && paid > 0) states.add(STATES.paidZeroBill);
  }
  if (over && under) states.add(STATES.offset);
  return states;
}

// ============================================================
// 状態に入る構成済み履歴
// ============================================================

/** 受領額が生成範囲（30000 円まで）に収まるよう、料金を 100〜2000 円に寄せる */
const payableFee = (fee: number) => Math.min(2000, Math.max(100, fee));

type Added = Pick<ModelSummaryInvitation, "status" | "paidAmount">;

/**
 * 生成した設定（料金は寄せる）と招待を残し、末尾に状態に入る招待を足す。
 * 足す招待は同伴者 1 人・本人が懇親会に参加の回答で、受領額はモデルが出す
 * その招待の請求額（200〜6000 円）から相対的に決める。招待は 6 件まで
 */
const adding = (
  g: SummaryPlan,
  added: (owed: number) => ReadonlyArray<Added>,
): SummaryPlan => {
  const settings = {
    ...g.settings,
    attendanceFee: payableFee(g.settings.attendanceFee),
    afterPartyFee: payableFee(g.settings.afterPartyFee),
  };
  const answer = {
    companionCount: 1,
    afterPartyAttendance: "attending" as const,
    afterPartyCompanionCount: 0,
  };
  const owed = billing(settings, { ...answer, status: "accepted" }).total;
  const extra = added(owed).map((i) => ({ ...answer, ...i }));
  return {
    settings,
    invitations: [...g.invitations.slice(0, 6 - extra.length), ...extra],
  };
};

const CONSTRUCTED: Record<StateName, ConstructedHistory<SummaryPlan>> = {
  [STATES.empty]: {
    name: "招待が 1 件も無い",
    enters: [STATES.empty],
    build: (g): SummaryPlan => ({ ...g, invitations: [] }),
  },
  [STATES.declinedPaid]: {
    name: "一部受領の出席と、辞退で請求額分が残る招待",
    enters: [STATES.declinedPaid],
    build: (g): SummaryPlan =>
      adding(g, (owed) => [
        { status: "accepted", paidAmount: Math.floor(owed / 3) },
        { status: "declined", paidAmount: owed },
      ]),
  },
  [STATES.unansweredPaid]: {
    name: "未回答で 500 円が残る招待",
    enters: [STATES.unansweredPaid],
    build: (g): SummaryPlan =>
      adding(g, () => [{ status: "pending", paidAmount: 500 }]),
  },
  [STATES.unattendedUnpaid]: {
    name: "辞退と未回答で受領なし",
    enters: [STATES.unattendedUnpaid],
    build: (g): SummaryPlan =>
      adding(g, () => [
        { status: "declined", paidAmount: 0 },
        { status: "pending", paidAmount: 0 },
      ]),
  },
  [STATES.overpaid]: {
    name: "請求額より 2000 円多く受領",
    enters: [STATES.overpaid],
    build: (g): SummaryPlan =>
      adding(g, (owed) => [{ status: "accepted", paidAmount: owed + 2000 }]),
  },
  [STATES.underpaid]: {
    name: "一部受領と未受領の出席",
    enters: [STATES.underpaid],
    build: (g): SummaryPlan =>
      adding(g, (owed) => [
        { status: "accepted", paidAmount: Math.floor(owed / 3) },
        { status: "accepted", paidAmount: 0 },
      ]),
  },
  [STATES.exactlyPaid]: {
    name: "請求額ちょうどを受領",
    enters: [STATES.exactlyPaid],
    build: (g): SummaryPlan =>
      adding(g, (owed) => [{ status: "accepted", paidAmount: owed }]),
  },
  [STATES.offset]: {
    name: "同じ額だけ過受領と不足の出席",
    enters: [STATES.offset],
    build: (g): SummaryPlan =>
      adding(g, (owed) => {
        const gap = Math.floor(owed / 2);
        return [
          { status: "accepted", paidAmount: owed + gap },
          { status: "accepted", paidAmount: owed - gap },
        ];
      }),
  },
  [STATES.paidZeroBill]: {
    name: "無料にしたあとも 3000 円の受領が残る出席",
    enters: [STATES.paidZeroBill],
    build: (g): SummaryPlan => ({
      settings: { ...g.settings, attendanceFee: 0, afterPartyFee: 0 },
      invitations: [
        ...g.invitations.slice(0, 5),
        {
          status: "accepted",
          companionCount: 0,
          afterPartyAttendance: null,
          afterPartyCompanionCount: 0,
          paidAmount: 3000,
        },
      ],
    }),
  },
};

const ALL_STATES = Object.values(STATES);

function histories(states: ReadonlyArray<StateName>) {
  return {
    arbitrary: planArb,
    states,
    measured: ALL_STATES.filter((state) => !states.includes(state)),
    runs: 100,
    fixedSeeds: [20261205],
    constructed: states.map((state) => CONSTRUCTED[state]),
  };
}

/** checkpoint の観測値を書き換えた trace を返す。該当が無ければ undefined */
function corrupt(
  trace: ReadonlyArray<Observation>,
  checkpoint: string,
  change: (value: Money) => Money,
): ReadonlyArray<Observation> | undefined {
  if (!trace.some((o) => o.checkpoint === checkpoint)) return undefined;
  return trace.map((o) =>
    o.checkpoint === checkpoint ? { ...o, value: change(o.value as Money) } : o,
  );
}

const AUTHORITY_DECISION =
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: payment.ts のコメントを根拠に法則 S1〜S3 を採用";
const LIMITS =
  "料金・金額・人数は 0 以上の整数に限る。生成する範囲は料金 0〜20000 円、受領額 0〜30000 円、同伴者 0〜4 人、招待 6 件まで";

const shared = {
  model: (plan: SummaryPlan) => expectedSummary(plan),
  reached,
  driver,
};

// ============================================================
// 法則
// ============================================================

const TOTALS = ["billingTotal", "paidTotal"] as const;

oracleProperty({
  ...shared,
  id: "payment-summary-S1-attended-totals",
  law: {
    statement:
      "請求総額は出席の招待それぞれの請求額の和、受領総額は出席の招待の受領額の和。出席でない招待は、受領が残っていても数えない。summarizeMoney の 2 つの総額も同じ値",
    authority: `src/lib/payment.ts summarizeBilling の JSDoc「母集団は accepted のみ。辞退者に入金記録が残る場合（返金対応待ち）は請求も受領も数えない」、summarizeMoney の JSDoc「請求・受領は summarizeBilling と同じく出席だけを数え」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/payment.ts#summarizeBilling"],
  histories: histories([
    STATES.empty,
    STATES.declinedPaid,
    STATES.unansweredPaid,
    STATES.offset,
    STATES.paidZeroBill,
  ]),
  check: (_plan, observations, expected) =>
    guarded(
      observations,
      "S1",
      () =>
        differs(
          "billing",
          "S1",
          pick(valueAt(observations, "billing"), TOTALS),
          pick(expected, TOTALS),
        ) ??
        differs(
          "money",
          "S1",
          pick(valueAt(observations, "money"), TOTALS),
          pick(expected, TOTALS),
        ),
    ),
  calibrations: [
    {
      name: "辞退者に残る受領を受領総額に足す",
      law: "S1",
      history: { constructed: CONSTRUCTED[STATES.declinedPaid].name },
      corrupt: (trace) =>
        corrupt(trace, "billing", (v) => ({
          ...v,
          paidTotal: v.paidTotal + 3000,
        })),
    },
  ],
});

const UNPAID = ["unpaidCount", "dueTotal"] as const;

oracleProperty({
  ...shared,
  id: "payment-summary-S2-unpaid",
  law: {
    statement:
      "未払いの組数は、出席で未受領額（請求額 − 受領額、負なら 0）が 0 円より大きい招待の数。残額の合計は、その招待の未受領額の和",
    authority: `src/lib/payment.ts MoneySummary の JSDoc「未受領の残額がある出席の組数（isUnderpaid）」「未受領の残額の合計（当日、受付で受け取る額）」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/payment.ts#summarizeMoney"],
  histories: histories([
    STATES.underpaid,
    STATES.overpaid,
    STATES.exactlyPaid,
    STATES.offset,
    STATES.unattendedUnpaid,
  ]),
  check: (_plan, observations, expected) =>
    guarded(observations, "S2", () =>
      differs(
        "money",
        "S2",
        pick(valueAt(observations, "money"), UNPAID),
        pick(expected, UNPAID),
      ),
    ),
  calibrations: [
    {
      name: "過受領を残額から差し引く",
      law: "S2",
      history: { constructed: CONSTRUCTED[STATES.offset].name },
      corrupt: (trace) =>
        corrupt(trace, "money", (v) => ({ ...v, dueTotal: 0 })),
    },
  ],
});

const REFUND = ["refundPendingCount", "refundPendingAmount"] as const;

oracleProperty({
  ...shared,
  id: "payment-summary-S3-refund-pending",
  law: {
    statement:
      "返金待ちの組数は、出席でなく受領額が 0 円より大きい招待の数。額はその招待の受領額の和",
    authority: `src/lib/payment.ts MoneySummary の JSDoc「返金待ちの組数（isRefundPending）」「返金待ちの受領額の合計」と、isRefundPending の JSDoc「出席していないのに受領が残っている招待」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/payment.ts#summarizeMoney"],
  histories: histories([
    STATES.declinedPaid,
    STATES.unansweredPaid,
    STATES.unattendedUnpaid,
    STATES.overpaid,
  ]),
  check: (_plan, observations, expected) =>
    guarded(observations, "S3", () =>
      differs(
        "money",
        "S3",
        pick(valueAt(observations, "money"), REFUND),
        pick(expected, REFUND),
      ),
    ),
  calibrations: [
    {
      name: "未回答の招待に残る受領を返金待ちにしない",
      law: "S3",
      history: { constructed: CONSTRUCTED[STATES.unansweredPaid].name },
      corrupt: (trace) =>
        corrupt(trace, "money", (v) => ({
          ...v,
          refundPendingCount: 0,
          refundPendingAmount: 0,
        })),
    },
  ],
});
