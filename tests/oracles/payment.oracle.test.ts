/*
 * この oracle は、招待 1 件の請求額と受領の集計が payment.ts のコメントどおりに
 * 動くことを保証する。対象は calcBilling、countAfterPartyHeads、toPaymentRecord、
 * calcDue、isUnderpaid、isFullyPaid、calcChangeFloor、isRefundPending、
 * isValidOnlineFee の戻り値。
 *
 * ```ts
 * calcBilling({ attendanceFee: 3000, afterPartyFee: 5000, afterPartyEnabled: true },
 *   { status: "accepted", companionCount: 2, afterPartyAttendance: "attending", afterPartyCompanionCount: 1 })
 *   // → total 19000（3000 × 3 人 + 5000 × 2 人）
 * calcBilling(settings, { status: "declined", ... }) // → total 0
 * toPaymentRecord([b@20, a@10(取消), c@20, d@5]) // → receipts d, b, c、paidAmount は d + b + c
 * isFullyPaid(toPaymentRecord([]), 0) // → false：受領が無ければ請求 0 円でも全額受領済みではない
 * calcChangeFloor({ paidAmount: 1000 }, 3000) // → 3000、calcChangeFloor({ paidAmount: 5000 }, 3000) // → 5000
 * isRefundPending("pending", { paidAmount: 500 }) // → true：未回答でも受領が残れば返金待ち
 * isValidOnlineFee(49) // → false、isValidOnlineFee(50) // → true
 * ```
 *
 * 間違えやすいのは、請求 0 円で受領も無い招待が「全額受領済み」になるかどうか。
 * 受領額 ≥ 請求額だけを見ると true に見えるが、isFullyPaid は受領が 1 件以上
 * あることも求める。受付の受領ボタンは、この値で非活性になる。
 *
 * 動く部品は 3 つある。回答（出欠、同伴者数、懇親会の参加と人数）と料金設定から
 * 出る「請求」。payments の行から取消済みを除いた「台帳」。その 2 つの差である
 * 「未受領額」。
 *
 * 法則は 9 つで、請求（L1〜L3、L7）と台帳（L4〜L6、L8、L9）の 2 つの境界に分かれる。
 * L1：出席（accepted）でない招待は、請求の人数・小計・合計がすべて 0。
 * L2：出席時の請求額は、参加費 ×（本人 + 同伴者）+ 懇親会費 × 懇親会人数。
 *     内訳の単価は、回答にかかわらず料金設定の値。
 * L3：懇親会人数は、出席で、懇親会が有効で、本人が懇親会に参加のときだけ
 *     1 + 参加する同伴者数、それ以外は 0。
 * L4：受領合計は取消されていない行の金額の和。受領一覧は取消されていない行を
 *     受領日時の古い順に並べ、同時刻は行の順を保つ。
 * L5：未受領額は max(0, 請求額 − 受領合計)。未払い判定は未受領額 > 0 と一致する。
 * L6：全額受領済みは、有効な受領が 1 件以上あり、受領合計 ≥ 請求額のときに限る。
 * L7：0 円か 50 円以上の料金だけが有効。両方の料金が有効なら、請求額は 0 円か
 *     50 円以上。
 * L8：ゲストの回答変更で下回れない請求額は、現請求額と受領合計の大きい方。
 *     一部受領なら下限は現請求額で、受領額や未受領額ではない。
 * L9：返金待ちは、出席でなく、受領合計が 0 円より大きい招待に限る。0 円の受領
 *     だけが残る未出席の招待は、返す額が無いので返金待ちではない。
 * 法則が破れると、ゲストの支払い画面と受付で、請求額や受領ボタンの状態がずれる。
 * L8 が破れると減額の変更が通り、L9 が破れると返金待ちの招待を削除できてしまう。
 *
 * 履歴は、料金設定と最初の回答に、回答の変更、受領、受領の取消、懇親会の
 * 有効・無効の切り替えを並べたもの。resolve が各操作のあとの状態（設定、回答、
 * payments の行）を 1 ステップとして並べる。取消は、まだ取消されていない受領が
 * あるときだけ行う。受領日時は 0〜20 の整数で、同時刻と逆順が起きやすい。
 * モデル（payment.oracle.model.ts）は各ステップの状態から期待値を出す。台帳は
 * 記録順に 1 行ずつ差し込んで並べ、本番の sort は使わない。Driver は各ステップで
 * 本番の 9 関数を呼び、戻り値をそのまま観測する。Check は法則ごとに、該当する
 * 観測をモデルと比べる。
 *
 * 限界：料金・金額・人数は 0 以上の整数（円・人）に限る。生成するのは料金
 * 0〜20000 円、受領額 0〜30000 円、同伴者 0〜4 人、操作 8 件まで。isValidOnlineFee だけは
 * 負数、小数、NaN も試す。summarizeBilling と summarizeMoney は
 * payment-summary.oracle.test.ts が受け持つ。
 */
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type {
  ConstructedHistory,
  Observation,
  Verdict,
} from "@tanstack/oracles";
import fc from "fast-check";
import {
  calcBilling,
  calcChangeFloor,
  calcDue,
  countAfterPartyHeads,
  isFullyPaid,
  isRefundPending,
  isUnderpaid,
  isValidOnlineFee,
  toPaymentRecord,
} from "../../src/lib/payment";
import {
  billing,
  expectedPayments,
  type ModelAnswer,
  type ModelRow,
  type PaymentExpectation,
  type PaymentPlan,
  type Snapshot,
} from "./payment.oracle.model";

// ============================================================
// 履歴の文法
// ============================================================

type Action =
  | { kind: "answer"; answer: ModelAnswer }
  | {
      kind: "receive";
      amount: number;
      method: ModelRow["method"];
      at: number;
    }
  | { kind: "void"; target: number; at: number }
  | { kind: "afterParty"; enabled: boolean };

type History = {
  attendanceFee: number;
  afterPartyFee: number;
  afterPartyEnabled: boolean;
  answer: ModelAnswer;
  actions: ReadonlyArray<Action>;
  extraFee: number;
};

// 0 と 50 の境目の近くを厚めに引く
const feeArb = fc.oneof(
  fc.constantFrom(0, 1, 49, 50, 51),
  fc.integer({ min: 0, max: 20000 }),
);
const extraFeeArb = fc.oneof(
  fc.integer({ min: -100, max: 100 }),
  fc.constantFrom(49.5, 50.5, Number.NaN, -0),
);
const timeArb = fc.integer({ min: 0, max: 20 });
const answerArb: fc.Arbitrary<ModelAnswer> = fc.record({
  status: fc.constantFrom("pending", "accepted", "declined"),
  companionCount: fc.integer({ min: 0, max: 4 }),
  afterPartyAttendance: fc.constantFrom("attending", "declined", null),
  afterPartyCompanionCount: fc.integer({ min: 0, max: 4 }),
});
const actionArb: fc.Arbitrary<Action> = fc.oneof(
  fc.record({ kind: fc.constant("answer"), answer: answerArb }),
  fc.record({
    kind: fc.constant("receive"),
    // 0 円の受領は「受領件数 > 0」と「受領合計 > 0」を分けるために混ぜる
    amount: fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 30000 })),
    method: fc.constantFrom("stripe", "cash", "electronic", "manual"),
    at: timeArb,
  }),
  fc.record({
    kind: fc.constant("void"),
    target: fc.integer({ min: 0, max: 7 }),
    at: timeArb,
  }),
  fc.record({ kind: fc.constant("afterParty"), enabled: fc.boolean() }),
);
const historyArb: fc.Arbitrary<History> = fc.record({
  attendanceFee: feeArb,
  afterPartyFee: feeArb,
  afterPartyEnabled: fc.boolean(),
  answer: answerArb,
  actions: fc.array(actionArb, { maxLength: 8 }),
  extraFee: extraFeeArb,
});

/** 操作を順に当て、各操作のあとの状態を 1 ステップにする。取消できない取消は飛ばす */
function resolve(history: History): PaymentPlan {
  let settings = {
    attendanceFee: history.attendanceFee,
    afterPartyEnabled: history.afterPartyEnabled,
    afterPartyFee: history.afterPartyFee,
  };
  let answer = history.answer;
  let rows: ReadonlyArray<ModelRow> = [];
  const steps: Array<Snapshot> = [{ settings, answer, rows }];
  for (const action of history.actions) {
    if (action.kind === "answer") {
      answer = action.answer;
    } else if (action.kind === "afterParty") {
      settings = { ...settings, afterPartyEnabled: action.enabled };
    } else if (action.kind === "receive") {
      const id = `r${rows.length}`;
      rows = [
        ...rows,
        {
          id,
          amount: action.amount,
          method: action.method,
          receivedAt: action.at,
          checkoutSessionId: action.method === "stripe" ? `cs_${id}` : null,
          voidedAt: null,
        },
      ];
    } else if (action.kind === "void") {
      const live = rows.filter((row) => row.voidedAt === null);
      if (live.length === 0) continue;
      const target = live[action.target % live.length];
      rows = rows.map((row) =>
        row === target ? { ...row, voidedAt: action.at } : row,
      );
    } else {
      const unhandled: never = action;
      throw new Error(`未対応の操作: ${JSON.stringify(unhandled)}`);
    }
    steps.push({ settings, answer, rows });
  }
  return { steps, extraFee: history.extraFee };
}

// ============================================================
// Driver
// ============================================================

/** 各ステップで本番の 9 関数を呼び、戻り値をそのまま記録する */
function driver(
  plan: PaymentPlan,
  observe: (checkpoint: string, value: unknown) => void,
): void {
  observe("extraFeeValid", isValidOnlineFee(plan.extraFee));
  plan.steps.forEach((snapshot, i) => {
    try {
      const billing = calcBilling(snapshot.settings, snapshot.answer);
      observe(`billing#${i}`, billing);
      observe(
        `heads#${i}`,
        countAfterPartyHeads(snapshot.settings, snapshot.answer),
      );
      const record = toPaymentRecord(snapshot.rows);
      observe(`record#${i}`, record);
      observe(`due#${i}`, calcDue(record, billing.total));
      observe(`underpaid#${i}`, isUnderpaid(record, billing.total));
      observe(`fullyPaid#${i}`, isFullyPaid(record, billing.total));
      observe(`changeFloor#${i}`, calcChangeFloor(record, billing.total));
      observe(
        `refundPending#${i}`,
        isRefundPending(snapshot.answer.status, record),
      );
      observe(`validFees#${i}`, [
        isValidOnlineFee(snapshot.settings.attendanceFee),
        isValidOnlineFee(snapshot.settings.afterPartyFee),
      ]);
    } catch (error) {
      observe(
        `error#${i}`,
        error instanceof Error ? error.message : String(error),
      );
    }
  });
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

/** 本番が例外を投げたステップは、どの法則でも違反にする */
function eachStep(
  plan: PaymentPlan,
  observations: ReadonlyArray<Observation>,
  law: string,
  compare: (i: number) => Verdict | undefined,
): Verdict {
  for (let i = 0; i < plan.steps.length; i++) {
    const error = valueAt(observations, `error#${i}`);
    if (error !== undefined) {
      return violation(
        `error#${i}`,
        `本番が例外を投げた: ${JSON.stringify(error)}`,
        law,
      );
    }
    const verdict = compare(i);
    if (verdict) return verdict;
  }
  return pass;
}

type Billing = PaymentExpectation["steps"][number]["billing"];

// ============================================================
// Reach
// ============================================================

const STATES = {
  unaccepted: "未出席の回答",
  partyJoined: "出席・懇親会に同伴者と参加",
  partyDisabled: "懇親会無効で参加回答",
  partyNotAccepted: "未出席で懇親会参加回答",
  voided: "取消済みの受領",
  sameTime: "同時刻の受領",
  reversed: "日時が逆順の受領",
  overpaid: "過受領",
  exactlyPaid: "ちょうど受領",
  underpaid: "一部受領で不足",
  zeroNoReceipt: "受領なし・請求 0 円",
  validFeeBilled: "有効料金で請求あり",
  smallFee: "1〜49 円の料金",
  declined: "辞退の回答",
  selfOutCompanion: "本人不参加で同伴者の参加回答あり",
  paidZeroBill: "受領あり・請求 0 円",
  zeroReceipt: "0 円の受領",
  unansweredPaid: "未回答で受領あり",
  declinedPaid: "辞退で受領合計 > 0",
  zeroOnlyUnattended: "未出席で 0 円の受領だけ",
  partialPaid: "0 < 受領合計 < 請求額",
} as const;
type StateName = (typeof STATES)[keyof typeof STATES];

/** 計画とモデルの期待値から、履歴が入った状態を数える */
function reached(
  plan: PaymentPlan,
  _trace: ReadonlyArray<Observation>,
  expected: PaymentExpectation,
): Iterable<string> {
  const states = new Set<StateName>();
  plan.steps.forEach((snapshot, i) => {
    const { settings, answer, rows } = snapshot;
    const exp = expected.steps[i];
    const attending = answer.afterPartyAttendance === "attending";
    if (answer.status !== "accepted") states.add(STATES.unaccepted);
    if (answer.status === "declined") states.add(STATES.declined);
    if (
      answer.status === "accepted" &&
      settings.afterPartyEnabled &&
      !attending &&
      answer.afterPartyCompanionCount > 0
    )
      states.add(STATES.selfOutCompanion);
    if (answer.status !== "accepted" && attending && settings.afterPartyEnabled)
      states.add(STATES.partyNotAccepted);
    if (
      answer.status === "accepted" &&
      attending &&
      !settings.afterPartyEnabled
    )
      states.add(STATES.partyDisabled);
    if (
      answer.status === "accepted" &&
      attending &&
      settings.afterPartyEnabled &&
      answer.afterPartyCompanionCount > 0
    )
      states.add(STATES.partyJoined);
    if (rows.some((row) => row.voidedAt !== null)) states.add(STATES.voided);
    const live = rows.filter((row) => row.voidedAt === null);
    if (new Set(live.map((row) => row.receivedAt)).size < live.length)
      states.add(STATES.sameTime);
    if (live.some((row, j) => j > 0 && row.receivedAt < live[j - 1].receivedAt))
      states.add(STATES.reversed);
    const paid = exp.record.paidAmount;
    const total = exp.billing.total;
    if (live.length > 0 && paid > total) states.add(STATES.overpaid);
    if (live.length > 0 && paid === total) states.add(STATES.exactlyPaid);
    if (live.length > 0 && paid < total) states.add(STATES.underpaid);
    if (live.length === 0 && total === 0) states.add(STATES.zeroNoReceipt);
    if (live.length > 0 && total === 0) states.add(STATES.paidZeroBill);
    if (live.some((row) => row.amount === 0)) states.add(STATES.zeroReceipt);
    if (answer.status === "pending" && paid > 0)
      states.add(STATES.unansweredPaid);
    if (answer.status === "declined" && paid > 0)
      states.add(STATES.declinedPaid);
    if (answer.status !== "accepted" && paid === 0 && live.length > 0)
      states.add(STATES.zeroOnlyUnattended);
    if (paid > 0 && paid < total) states.add(STATES.partialPaid);
    if (exp.validFees[0] && exp.validFees[1] && total > 0)
      states.add(STATES.validFeeBilled);
    if (
      [settings.attendanceFee, settings.afterPartyFee].some(
        (fee) => fee >= 1 && fee <= 49,
      )
    )
      states.add(STATES.smallFee);
  });
  return states;
}

// ============================================================
// 状態に入る構成済み履歴
// ============================================================

const simpleAccepted: ModelAnswer = {
  status: "accepted",
  companionCount: 0,
  afterPartyAttendance: null,
  afterPartyCompanionCount: 0,
};

/** 受領額が生成範囲（30000 円まで）に収まるよう、料金を 100〜2000 円に寄せる */
const payableFee = (fee: number) => Math.min(2000, Math.max(100, fee));

/**
 * 生成した料金と回答を、出席にして料金を寄せたうえで残し、受領を並べる。
 * 受領額は、モデルが出す請求額（100〜20000 円）から相対的に決める
 */
const paying = (
  g: History,
  actions: (total: number) => ReadonlyArray<Action>,
): History => {
  const base: History = {
    ...g,
    attendanceFee: payableFee(g.attendanceFee),
    afterPartyFee: payableFee(g.afterPartyFee),
    answer: { ...g.answer, status: "accepted" },
  };
  const total = billing(
    {
      attendanceFee: base.attendanceFee,
      afterPartyEnabled: base.afterPartyEnabled,
      afterPartyFee: base.afterPartyFee,
    },
    base.answer,
  ).total;
  return { ...base, actions: actions(total) };
};

/** 請求額の 3 分の 1 を受領する（0 円より大きく請求額より小さい） */
const partial = (total: number): ReadonlyArray<Action> => [
  { kind: "receive", amount: Math.floor(total / 3), method: "cash", at: 1 },
];

const CONSTRUCTED: Record<StateName, ConstructedHistory<History>> = {
  [STATES.unaccepted]: {
    name: "未出席のまま",
    enters: [STATES.unaccepted],
    build: (g): History => ({
      ...g,
      answer: { ...g.answer, status: "pending" },
      actions: [],
    }),
  },
  [STATES.partyJoined]: {
    name: "出席・懇親会に本人と同伴者 1 人",
    enters: [STATES.partyJoined],
    build: (g): History => ({
      ...g,
      afterPartyEnabled: true,
      answer: {
        status: "accepted",
        companionCount: 1,
        afterPartyAttendance: "attending",
        afterPartyCompanionCount: 1,
      },
      actions: [],
    }),
  },
  [STATES.partyDisabled]: {
    name: "懇親会を無効にしたあとも参加回答が残る",
    enters: [STATES.partyDisabled],
    build: (g): History => ({
      ...g,
      afterPartyEnabled: false,
      answer: {
        status: "accepted",
        companionCount: 0,
        afterPartyAttendance: "attending",
        afterPartyCompanionCount: 2,
      },
      actions: [],
    }),
  },
  [STATES.partyNotAccepted]: {
    name: "欠席に変えたあとも懇親会の参加回答が残る",
    enters: [STATES.partyNotAccepted],
    build: (g): History => ({
      ...g,
      afterPartyEnabled: true,
      answer: {
        status: "declined",
        companionCount: 0,
        afterPartyAttendance: "attending",
        afterPartyCompanionCount: 1,
      },
      actions: [],
    }),
  },
  [STATES.voided]: {
    name: "受領して取消す",
    enters: [STATES.voided],
    build: (g): History =>
      paying(g, () => [
        { kind: "receive", amount: 1000, method: "cash", at: 3 },
        { kind: "void", target: 0, at: 4 },
      ]),
  },
  [STATES.sameTime]: {
    name: "同じ日時に 2 回受領",
    enters: [STATES.sameTime],
    build: (g): History =>
      paying(g, () => [
        { kind: "receive", amount: 1000, method: "cash", at: 5 },
        { kind: "receive", amount: 700, method: "electronic", at: 5 },
      ]),
  },
  [STATES.reversed]: {
    name: "後から古い日時の受領を記録",
    enters: [STATES.reversed],
    build: (g): History =>
      paying(g, () => [
        { kind: "receive", amount: 1000, method: "stripe", at: 9 },
        { kind: "receive", amount: 500, method: "manual", at: 2 },
      ]),
  },
  [STATES.overpaid]: {
    name: "請求額より 2000 円多く受領",
    enters: [STATES.overpaid],
    build: (g): History =>
      paying(g, (total) => [
        { kind: "receive", amount: total + 2000, method: "cash", at: 1 },
      ]),
  },
  [STATES.exactlyPaid]: {
    name: "請求額ちょうどを受領",
    enters: [STATES.exactlyPaid],
    build: (g): History =>
      paying(g, (total) => [
        { kind: "receive", amount: total, method: "cash", at: 1 },
      ]),
  },
  [STATES.underpaid]: {
    name: "請求額に届かない受領",
    enters: [STATES.underpaid],
    build: (g): History => paying(g, partial),
  },
  [STATES.zeroNoReceipt]: {
    name: "未回答で受領なし",
    enters: [STATES.zeroNoReceipt],
    build: (g): History => ({
      ...g,
      answer: { ...g.answer, status: "pending" },
      actions: [],
    }),
  },
  [STATES.validFeeBilled]: {
    name: "参加費 50 円で本人のみ出席",
    enters: [STATES.validFeeBilled],
    build: (g): History => ({
      ...g,
      attendanceFee: 50,
      afterPartyFee: 0,
      answer: simpleAccepted,
      actions: [],
    }),
  },
  [STATES.smallFee]: {
    name: "参加費 49 円",
    enters: [STATES.smallFee],
    build: (g): History => ({ ...g, attendanceFee: 49, actions: [] }),
  },
  [STATES.declined]: {
    name: "辞退のまま",
    enters: [STATES.declined],
    build: (g): History => ({
      ...g,
      answer: { ...g.answer, status: "declined" },
      actions: [],
    }),
  },
  [STATES.selfOutCompanion]: {
    name: "本人は懇親会に不参加で同伴者 2 人の回答が残る",
    enters: [STATES.selfOutCompanion],
    build: (g): History => ({
      ...g,
      afterPartyEnabled: true,
      answer: {
        status: "accepted",
        companionCount: 2,
        afterPartyAttendance: "declined",
        afterPartyCompanionCount: 2,
      },
      actions: [],
    }),
  },
  [STATES.paidZeroBill]: {
    name: "受領してから辞退に変える",
    enters: [STATES.paidZeroBill],
    build: (g): History =>
      paying(g, (total) => [
        { kind: "receive", amount: total, method: "cash", at: 1 },
        { kind: "answer", answer: { ...g.answer, status: "declined" } },
      ]),
  },
  [STATES.zeroReceipt]: {
    name: "未回答で 0 円を受領",
    enters: [STATES.zeroReceipt],
    build: (g): History => ({
      ...g,
      answer: { ...g.answer, status: "pending" },
      actions: [{ kind: "receive", amount: 0, method: "manual", at: 1 }],
    }),
  },
  [STATES.unansweredPaid]: {
    name: "未回答のまま 1000 円を受領",
    enters: [STATES.unansweredPaid],
    build: (g): History => ({
      ...g,
      answer: { ...g.answer, status: "pending" },
      actions: [{ kind: "receive", amount: 1000, method: "cash", at: 1 }],
    }),
  },
  [STATES.declinedPaid]: {
    name: "請求額を受領してから辞退に変える",
    enters: [STATES.declinedPaid],
    build: (g): History =>
      paying(g, (total) => [
        { kind: "receive", amount: total, method: "stripe", at: 2 },
        { kind: "answer", answer: { ...g.answer, status: "declined" } },
      ]),
  },
  [STATES.zeroOnlyUnattended]: {
    name: "辞退のまま 0 円の受領だけが残る",
    enters: [STATES.zeroOnlyUnattended],
    build: (g): History => ({
      ...g,
      answer: { ...g.answer, status: "declined" },
      actions: [{ kind: "receive", amount: 0, method: "manual", at: 1 }],
    }),
  },
  [STATES.partialPaid]: {
    name: "請求額の 3 分の 1 を受領",
    enters: [STATES.partialPaid],
    build: (g): History => paying(g, partial),
  },
};

const ALL_STATES = Object.values(STATES);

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

/** 指定した checkpoint の観測値を書き換えた trace を返す。該当が無ければ undefined */
function corrupt(
  trace: ReadonlyArray<Observation>,
  prefix: string,
  change: (value: unknown) => unknown,
): ReadonlyArray<Observation> | undefined {
  let changed = false;
  const next = trace.map((o) => {
    if (changed || !o.checkpoint.startsWith(prefix)) return o;
    changed = true;
    return { ...o, value: change(o.value) };
  });
  return changed ? next : undefined;
}

const AUTHORITY_DECISION =
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: payment.ts のコメントを根拠に法則 L1〜L9 を採用";
const OWNS_LIMITS =
  "料金・金額・人数は 0 以上の整数に限る。生成する範囲は料金 0〜20000 円、受領額 0〜30000 円、同伴者 0〜4 人、操作 8 件まで。集計系の関数（summarizeBilling、summarizeMoney）は payment-summary.oracle.test.ts が受け持つ";

const shared = {
  resolve,
  model: (plan: PaymentPlan) => expectedPayments(plan),
  reached,
  driver,
};

// ============================================================
// 法則
// ============================================================

oracleProperty({
  ...shared,
  id: "payment-L1-unaccepted-bills-nothing",
  law: {
    statement:
      "出席（accepted）でない招待は、請求の人数・小計・合計がすべて 0 になる",
    authority: `src/lib/payment.ts calcBilling の JSDoc とコメント「出席していなければ請求は発生しない」。${AUTHORITY_DECISION}`,
    limits: OWNS_LIMITS,
  },
  owns: ["src/lib/payment.ts#calcBilling"],
  histories: histories([STATES.unaccepted, STATES.declined]),
  check: (plan, observations, expected) =>
    eachStep(plan, observations, "L1", (i) => {
      if (plan.steps[i].answer.status === "accepted") return undefined;
      const actual = valueAt(observations, `billing#${i}`) as
        | Billing
        | undefined;
      const owed = expected.steps[i].billing;
      const counts = (b: Billing | undefined) =>
        b && {
          attendeeCount: b.attendeeCount,
          attendanceSubtotal: b.attendanceSubtotal,
          afterPartyCount: b.afterPartyCount,
          afterPartySubtotal: b.afterPartySubtotal,
          total: b.total,
        };
      return differs(`billing#${i}`, "L1", counts(actual), counts(owed));
    }),
  calibrations: [
    {
      name: "未出席なのに 1 円請求する",
      law: "L1",
      history: { constructed: CONSTRUCTED[STATES.unaccepted].name },
      corrupt: (trace) =>
        corrupt(trace, "billing#", (v) => ({
          ...(v as Billing),
          total: (v as Billing).total + 1,
        })),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "payment-L2-billing-formula",
  law: {
    statement:
      "出席時の請求額は、参加費 ×（本人 + 同伴者）+ 懇親会費 × 懇親会人数。内訳の人数・小計もこの式に従う。内訳の単価（attendanceFee / afterPartyFee）は、回答にかかわらず料金設定の値",
    authority: `src/lib/payment.ts calcBilling の JSDoc「請求額 = 参加費 × 出席人数（本人 + 同伴者）+ 懇親会費 × 懇親会参加人数」。未出席時の単価は JSDoc に無く、Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: 本番の現状（設定の値をそのまま返す）を法則にする。${AUTHORITY_DECISION}`,
    limits: OWNS_LIMITS,
  },
  owns: ["src/lib/payment.ts#calcBilling"],
  histories: histories([STATES.partyJoined, STATES.declined]),
  check: (plan, observations, expected) =>
    eachStep(plan, observations, "L2", (i) => {
      const actual = valueAt(observations, `billing#${i}`) as
        | Billing
        | undefined;
      const owed = expected.steps[i].billing;
      if (plan.steps[i].answer.status === "accepted")
        return differs(`billing#${i}`, "L2", actual, owed);
      // 未出席の人数・小計・合計は L1 が見る。L2 は単価だけを比べる
      const prices = (b: Billing | undefined) =>
        b && { attendanceFee: b.attendanceFee, afterPartyFee: b.afterPartyFee };
      return differs(`billing#${i}`, "L2", prices(actual), prices(owed));
    }),
  calibrations: [
    {
      name: "懇親会の人数を 1 人多く数える",
      law: "L2",
      history: { constructed: CONSTRUCTED[STATES.partyJoined].name },
      corrupt: (trace) =>
        corrupt(trace, "billing#", (v) => ({
          ...(v as Billing),
          afterPartyCount: (v as Billing).afterPartyCount + 1,
        })),
    },
    {
      name: "辞退した招待の参加費の単価を 0 円にする",
      law: "L2",
      history: { constructed: CONSTRUCTED[STATES.declined].name },
      corrupt: (trace) =>
        corrupt(trace, "billing#", (v) => ({
          ...(v as Billing),
          attendanceFee: (v as Billing).attendanceFee === 0 ? 1 : 0,
        })),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "payment-L3-after-party-heads",
  law: {
    statement:
      "懇親会人数は、出席で、懇親会が有効で、本人が懇親会に参加のときだけ 1 + 参加する同伴者数、それ以外は 0",
    authority: `src/lib/payment.ts countAfterPartyHeads の JSDoc（出席でなければ 0、懇親会が無効なら 0、本人が参加でないとき同伴者だけの参加はない）。${AUTHORITY_DECISION}`,
    limits: OWNS_LIMITS,
  },
  owns: ["src/lib/payment.ts#countAfterPartyHeads"],
  histories: histories([
    STATES.partyDisabled,
    STATES.partyNotAccepted,
    STATES.partyJoined,
    STATES.selfOutCompanion,
  ]),
  check: (plan, observations, expected) =>
    eachStep(plan, observations, "L3", (i) =>
      differs(
        `heads#${i}`,
        "L3",
        valueAt(observations, `heads#${i}`),
        expected.steps[i].heads,
      ),
    ),
  calibrations: [
    {
      name: "欠席でも懇親会の参加回答を数える",
      law: "L3",
      history: { constructed: CONSTRUCTED[STATES.partyNotAccepted].name },
      corrupt: (trace) => corrupt(trace, "heads#", (v) => (v as number) + 2),
    },
  ],
});

type Record_ = PaymentExpectation["steps"][number]["record"];

oracleProperty({
  ...shared,
  id: "payment-L4-receipts-ledger",
  law: {
    statement:
      "受領合計は取消されていない行の金額の和。受領一覧は取消されていない行を受領日時の古い順に並べ、同時刻は行の順を保つ",
    authority: `src/lib/payment.ts toPaymentRecord と PaymentRecord の JSDoc（取消済みを除く、受領の古い順、paidAmount は receipts の合計）。同時刻は行の順を保つ点は JSDoc に無く、owner の決定による。${AUTHORITY_DECISION}`,
    limits: OWNS_LIMITS,
  },
  owns: ["src/lib/payment.ts#toPaymentRecord"],
  histories: histories([STATES.voided, STATES.sameTime, STATES.reversed]),
  check: (plan, observations, expected) =>
    eachStep(plan, observations, "L4", (i) =>
      differs(
        `record#${i}`,
        "L4",
        valueAt(observations, `record#${i}`),
        expected.steps[i].record,
      ),
    ),
  calibrations: [
    {
      name: "同時刻の受領の順を入れ替える",
      law: "L4",
      history: { constructed: CONSTRUCTED[STATES.sameTime].name },
      corrupt: (trace) => {
        const last = [...trace]
          .reverse()
          .find((o) => o.checkpoint.startsWith("record#"));
        if (!last) return undefined;
        const record = last.value as Record_;
        if (record.receipts.length < 2) return undefined;
        return trace.map((o) =>
          o === last
            ? {
                ...o,
                value: { ...record, receipts: [...record.receipts].reverse() },
              }
            : o,
        );
      },
    },
  ],
});

oracleProperty({
  ...shared,
  id: "payment-L5-due",
  law: {
    statement:
      "未受領額は max(0, 請求額 − 受領合計)。未払い判定は未受領額 > 0 と一致する",
    authority: `src/lib/payment.ts calcShortfall / calcDue / isUnderpaid の JSDoc。${AUTHORITY_DECISION}`,
    limits: OWNS_LIMITS,
  },
  owns: ["src/lib/payment.ts#calcDue", "src/lib/payment.ts#isUnderpaid"],
  histories: histories([
    STATES.overpaid,
    STATES.exactlyPaid,
    STATES.underpaid,
    STATES.paidZeroBill,
  ]),
  check: (plan, observations, expected) =>
    eachStep(
      plan,
      observations,
      "L5",
      (i) =>
        differs(
          `due#${i}`,
          "L5",
          valueAt(observations, `due#${i}`),
          expected.steps[i].due,
        ) ??
        differs(
          `underpaid#${i}`,
          "L5",
          valueAt(observations, `underpaid#${i}`),
          expected.steps[i].underpaid,
        ),
    ),
  calibrations: [
    {
      name: "不足額を 1 円多く出す",
      law: "L5",
      history: { constructed: CONSTRUCTED[STATES.underpaid].name },
      corrupt: (trace) => corrupt(trace, "due#", (v) => (v as number) + 1),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "payment-L6-fully-paid",
  law: {
    statement:
      "全額受領済みは、有効な受領が 1 件以上あり、受領合計 ≥ 請求額のときに限る",
    authority: `src/lib/payment.ts isPaid / isFullyPaid の JSDoc。${AUTHORITY_DECISION}`,
    limits: OWNS_LIMITS,
  },
  owns: ["src/lib/payment.ts#isFullyPaid"],
  histories: histories([
    STATES.zeroNoReceipt,
    STATES.exactlyPaid,
    STATES.paidZeroBill,
    STATES.zeroReceipt,
  ]),
  check: (plan, observations, expected) =>
    eachStep(plan, observations, "L6", (i) =>
      differs(
        `fullyPaid#${i}`,
        "L6",
        valueAt(observations, `fullyPaid#${i}`),
        expected.steps[i].fullyPaid,
      ),
    ),
  calibrations: [
    {
      name: "受領なし・請求 0 円を全額受領済みとみなす",
      law: "L6",
      history: { constructed: CONSTRUCTED[STATES.zeroNoReceipt].name },
      corrupt: (trace) => corrupt(trace, "fullyPaid#", () => true),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "payment-L7-valid-fee-minimum",
  law: {
    statement:
      "0 円か 50 円以上の料金だけが有効。両方の料金が有効なら、請求額は 0 円か 50 円以上",
    authority: `src/lib/payment.ts isValidOnlineFee と STRIPE_MIN_AMOUNT_JPY の JSDoc。${AUTHORITY_DECISION}`,
    limits:
      "請求額に使う料金は 0 以上の整数に限る。有効判定そのものは負数・小数・NaN・-0 も試す",
  },
  owns: ["src/lib/payment.ts#isValidOnlineFee"],
  histories: histories([STATES.validFeeBilled, STATES.smallFee]),
  check: (plan, observations, expected) =>
    differs(
      "extraFeeValid",
      "L7",
      valueAt(observations, "extraFeeValid"),
      expected.extraFeeValid,
    ) ??
    eachStep(plan, observations, "L7", (i) => {
      const owed = expected.steps[i];
      const fees = differs(
        `validFees#${i}`,
        "L7",
        valueAt(observations, `validFees#${i}`),
        owed.validFees,
      );
      if (fees) return fees;
      if (!(owed.validFees[0] && owed.validFees[1])) return undefined;
      const billing = valueAt(observations, `billing#${i}`) as
        | Billing
        | undefined;
      const total = billing?.total;
      return total === 0 || (total !== undefined && total >= 50)
        ? undefined
        : violation(
            `billing#${i}`,
            `有効な料金だけなのに請求額が ${String(total)} 円`,
            "L7",
          );
    }),
  calibrations: [
    {
      name: "49 円を有効とみなす",
      law: "L7",
      history: { constructed: CONSTRUCTED[STATES.smallFee].name },
      corrupt: (trace) =>
        corrupt(trace, "validFees#", (v) => [true, (v as boolean[])[1]]),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "payment-L8-change-floor",
  law: {
    statement:
      "ゲストの回答変更で下回れない請求額は、現請求額と受領合計の大きい方",
    authority: `src/lib/payment.ts calcChangeFloor の JSDoc「現請求額と受領額の大きい方を下限にする」。${AUTHORITY_DECISION}`,
    limits: `${OWNS_LIMITS}。下限を使って変更を断る判断（src/app/i/[token]/_actions.ts）は対象外`,
  },
  owns: ["src/lib/payment.ts#calcChangeFloor"],
  histories: histories([
    STATES.partialPaid,
    STATES.overpaid,
    STATES.exactlyPaid,
    STATES.paidZeroBill,
  ]),
  check: (plan, observations, expected) =>
    eachStep(plan, observations, "L8", (i) =>
      differs(
        `changeFloor#${i}`,
        "L8",
        valueAt(observations, `changeFloor#${i}`),
        expected.steps[i].changeFloor,
      ),
    ),
  calibrations: [
    {
      name: "一部受領の下限を受領額にする",
      law: "L8",
      history: { constructed: CONSTRUCTED[STATES.partialPaid].name },
      // 一部受領したステップの下限を、受領合計にする
      corrupt: (trace, plan) =>
        corrupt(
          trace,
          "changeFloor#1",
          () => expectedPayments(plan).steps[1].record.paidAmount,
        ),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "payment-L9-refund-pending",
  law: {
    statement:
      "返金待ちは、出席（accepted）でなく、受領合計が 0 円より大きい招待に限る",
    authority: `src/lib/payment.ts isRefundPending の JSDoc「出席していないのに受領が残っている招待」。「受領が残っている」は受領合計 > 0 と読む（0 円の受領だけなら返金待ちではない）。Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: 0 円の受領だけが残る未出席の招待は返金待ちにしない。${AUTHORITY_DECISION}`,
    limits: OWNS_LIMITS,
  },
  owns: ["src/lib/payment.ts#isRefundPending"],
  histories: histories([
    STATES.declinedPaid,
    STATES.unansweredPaid,
    STATES.zeroOnlyUnattended,
    STATES.overpaid,
  ]),
  check: (plan, observations, expected) =>
    eachStep(plan, observations, "L9", (i) =>
      differs(
        `refundPending#${i}`,
        "L9",
        valueAt(observations, `refundPending#${i}`),
        expected.steps[i].refundPending,
      ),
    ),
  calibrations: [
    {
      name: "未回答で受領が残っても返金待ちにしない",
      law: "L9",
      history: { constructed: CONSTRUCTED[STATES.unansweredPaid].name },
      corrupt: (trace) => corrupt(trace, "refundPending#1", () => false),
    },
  ],
});
