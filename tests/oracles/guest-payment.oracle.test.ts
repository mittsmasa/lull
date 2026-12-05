/*
 * この oracle は、招待状の「お支払い」欄が、請求額・受領・Stripe の有無・決済画面から
 * 戻ったときの URL から、JSDoc どおりに決まることを保証する。見るのは
 * summarizeGuestPayment の状態、findReceivedAmount の「今回受け取った額」、
 * selectPaymentPhase の段階。対象は src/lib/invitation-view.ts の summarizeGuestPayment・
 * findReceivedAmount と、src/app/i/[token]/_components/payment-phase.ts の
 * selectPaymentPhase。
 *
 * ```ts
 * summarizeGuestPayment({ billingTotal: 1050, paidAmount: 1000, receipts, stripeEnabled: true })
 *   // → { kind: "due", due: 50, online: true, ... }：50 円ちょうどはカードで払える
 * summarizeGuestPayment({ billingTotal: 0, paidAmount: 3000, ... }) // → { kind: "refund", ... }
 * findReceivedAmount({ receipts }, "cs_1") // → cs_1 の受領の額。無い・0 円なら undefined
 * selectPaymentPhase({ state: due, paymentQuery: "success", pollCount: 20, ... })
 *   // → { kind: "unconfirmed" }：再取得が上限に達しても受領が載らない
 * selectPaymentPhase({ paymentQuery: "cancelled", starting: true, ... })
 *   // → { kind: "idle", cancelled: true, checkout: { status: "starting" } }
 * ```
 *
 * 間違えやすいのは、決済から戻った直後の画面。URL の ?payment=success は「Stripe の
 * 画面で払った」ことしか言わず、受領が DB に載ったかは状態（due かどうか）で決める。
 * success だけを見て完了を出すと、webhook が届く前に「お支払い完了」が出てしまう。
 *
 * 動く部品は 3 つある。請求額と受領額の大小（なし・未払い・済み・払いすぎ）、
 * Stripe の最小額（50 円）、決済画面から戻ったあとの再取得の回数（上限 20 回）。
 *
 * 法則は 4 つ。
 * P1：請求も受領も 0 なら none。受領 > 請求なら refund。等しければ paid。ほかは
 *     due で、未払いは 請求 − 受領。none 以外は請求額・受領額・受領一覧（同じ配列）を
 *     そのまま返す。受領額は受領一覧の合計ではなく paidAmount で決める。
 * P2：due の online は、Stripe が有効 かつ 未払い ≥ 50 円のときだけ true。
 * P3：今回受け取った額は、session_id が null でも空でもなく、その session_id を持つ
 *     受領のうち古い順で最初のものの額が 0 より大きいとき、その額。ほかは undefined。
 * P4：?payment=success のとき、状態が due なら再取得 20 回未満で confirming、20 回
 *     以上で unconfirmed、due 以外は completed。開いている途中とエラー文は見ない。
 *     success 以外は idle で、cancelled は ?payment=cancelled のときだけ。checkout は
 *     開いている途中なら starting、空でないエラー文があれば failed（その文）、
 *     どちらも無ければ ready。
 * 法則が破れると、払えない少額にカードのボタンが出る、払ったのに未払いのまま
 * 止まる、他の決済の額を「受け取りました」と出す、といったことが起きる。
 *
 * 履歴は、請求額と受領額（0〜10000 円の 0.5 円刻み、50 円の前後と 0 を厚めに）、
 * 受領 0〜3 件（古い順。額は -100・0・請求額と同じ文法、session_id は null・空・2 種）、Stripe の有無、
 * 戻ってきた session_id（null・空・3 種）、?payment=、再取得回数（0〜25、19〜21 を
 * 厚めに）、開いている途中か、エラー文（null・空・文）。モデル
 * （guest-view.oracle.model.ts）は法則の文から状態・額・段階を出す。Driver は本番と
 * 同じ順に、状態を出してから段階を出す。
 *
 * 限界：請求額と受領額は 0 以上に限る（請求額は料金 × 人数の和、受領額は受領の和で、
 * どちらも負にならない）。受領一覧と paidAmount の食い違いは作るが、受領一覧の作り方
 * （toPaymentRecord）は見ない。再取得の間隔と回数を数える側（PaymentPanel）は見ない。
 */
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type {
  ConstructedHistory,
  Observation,
  Verdict,
} from "@tanstack/oracles";
import fc from "fast-check";
import { selectPaymentPhase } from "../../src/app/i/[token]/_components/payment-phase";
import {
  findReceivedAmount,
  summarizeGuestPayment,
} from "../../src/lib/invitation-view";
import {
  expectedPaymentState,
  expectedPhase,
  expectedReceivedAmount,
  type ModelPaymentState,
  type ModelPhase,
  type ModelReceipt,
} from "./guest-view.oracle.model";

// ============================================================
// 履歴の文法
// ============================================================

type PaymentHistory = {
  billingTotal: number;
  paidAmount: number;
  receipts: ModelReceipt[];
  stripeEnabled: boolean;
  sessionId: string | null;
  paymentQuery: "success" | "cancelled" | null;
  pollCount: number;
  starting: boolean;
  error: string | null;
};

/** 0.5 円刻みの額。整数だけだと「≥ 50」と「> 49」を見分けられない */
const halfYenArb = (max: number) =>
  fc.integer({ min: 0, max: max * 2 }).map(
    (n) => n / 2,
    (v) => {
      if (typeof v !== "number" || !Number.isInteger(v * 2))
        throw new Error("0.5 円刻みの額ではない");
      return v * 2;
    },
  );
// 0 と 50 円の前後に寄せる。1000 円台は「受領 1000 円・残り 49〜51 円」を作る
const amountArb = fc.oneof(
  {
    arbitrary: fc.constantFrom(
      0,
      49,
      49.5,
      50,
      50.5,
      51,
      1000,
      1049,
      1050,
      6000,
    ),
    weight: 2,
  },
  { arbitrary: halfYenArb(10000), weight: 3 },
);
/** 受領時刻を並びの順（0, 1, 2, …）に振る */
function inOrder(rs: ReadonlyArray<Omit<ModelReceipt, "receivedAt">>) {
  return rs.map((r, i): ModelReceipt => ({ ...r, receivedAt: i }));
}
const sessionArb = fc.constantFrom<string | null>(null, "", "cs_a", "cs_b");
const receiptArb: fc.Arbitrary<Omit<ModelReceipt, "receivedAt">> = fc.record({
  id: fc.constantFrom("r1", "r2", "r3"),
  // 負と 0 は「額が 0 より大きいときだけ出す」の境目
  amount: fc.oneof(fc.constantFrom(-100, 0), amountArb),
  method: fc.constantFrom<ModelReceipt["method"]>(
    "stripe",
    "cash",
    "electronic",
  ),
  checkoutSessionId: sessionArb,
});
/**
 * 受領一覧は古い順（PaymentRecord.receipts の型コメント）。受領時刻を並びの順に
 * 振って、古い順でない一覧を作らない
 */
const receiptsArb: fc.Arbitrary<ModelReceipt[]> = fc
  .array(receiptArb, { maxLength: 3 })
  .map(
    (rs) => inOrder(rs),
    (v) => {
      const rs = v as ModelReceipt[];
      if (!Array.isArray(rs) || rs.some((r, i) => r.receivedAt !== i))
        throw new Error("受領時刻が並びの順になっていない");
      return rs.map(({ receivedAt: _receivedAt, ...r }) => r);
    },
  );
const historyArb: fc.Arbitrary<PaymentHistory> = fc.record({
  billingTotal: amountArb,
  paidAmount: amountArb,
  receipts: receiptsArb,
  stripeEnabled: fc.boolean(),
  sessionId: fc.constantFrom<string | null>(null, "", "cs_a", "cs_b", "cs_c"),
  paymentQuery: fc.constantFrom<PaymentHistory["paymentQuery"]>(
    "success",
    "cancelled",
    null,
  ),
  pollCount: fc.oneof(
    fc.constantFrom(19, 20, 21),
    fc.integer({ min: 0, max: 25 }),
  ),
  starting: fc.boolean(),
  error: fc.constantFrom<string | null>(null, "", "前の手続きが残っています"),
});

// ============================================================
// Driver
// ============================================================

/** 本番と同じ順に、状態を出してから段階を出す */
function driver(
  history: PaymentHistory,
  observe: (checkpoint: string, value: unknown) => void,
): void {
  try {
    const state = summarizeGuestPayment({
      billingTotal: history.billingTotal,
      paidAmount: history.paidAmount,
      receipts: history.receipts,
      stripeEnabled: history.stripeEnabled,
    });
    observe("state", state);
    observe(
      "sameReceipts",
      state.kind === "none" ? null : state.receipts === history.receipts,
    );
    observe(
      "received",
      findReceivedAmount({ receipts: history.receipts }, history.sessionId) ??
        null,
    );
    observe(
      "phase",
      selectPaymentPhase({
        state,
        paymentQuery: history.paymentQuery,
        pollCount: history.pollCount,
        starting: history.starting,
        error: history.error,
      }),
    );
  } catch (error) {
    observe("error", error instanceof Error ? error.message : String(error));
  }
}

// ============================================================
// Model と Check
// ============================================================

type Expected = {
  state: ModelPaymentState;
  received: number | null;
  phase: ModelPhase;
};

function model(history: PaymentHistory): Expected {
  const state = expectedPaymentState(history);
  return {
    state,
    received:
      expectedReceivedAmount(history.receipts, history.sessionId) ?? null,
    phase: expectedPhase({ ...history, stateKind: state.kind }),
  };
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

/** P1 が見る部分。online は P2 が見る */
function withoutOnline(state: unknown): unknown {
  if (typeof state !== "object" || state === null) return state;
  const { online: _online, ...rest } = state as Record<string, unknown>;
  return rest;
}

// ============================================================
// Reach
// ============================================================

const STATES = {
  none: "請求も受領もない",
  refundZeroBilling: "欠席に変わって請求 0 円で受領が残る",
  paid: "請求額ちょうどを受け取った",
  paidMismatch: "受領一覧の合計と paidAmount が食い違う",
  dueAt50: "未払いがちょうど 50 円で Stripe 有効",
  dueBelow50: "未払いが 50 円未満で Stripe 有効",
  dueNoStripe: "未払いが 50 円以上で Stripe 無効",
  receivedMatch: "session_id に一致する受領がある",
  receivedDuplicate: "同じ session_id の受領が二つあり、最初が 0 円",
  receivedEmptySession: "session_id が空で、空の session_id の受領がある",
  receivedZero: "一致する受領の額が 0 円",
  confirmingLast: "未払いのまま再取得 19 回",
  unconfirmed: "未払いのまま再取得が上限 20 回",
  completedLate: "上限を過ぎてから受領が載った",
  cancelledStarting: "取り消して戻り、開き直している途中",
  failed: "決済画面を開けなかった",
  emptyError: "エラー文が空",
  startingWithError: "開いている途中にエラー文も残っている",
} as const;
type StateName = (typeof STATES)[keyof typeof STATES];
const ALL_STATES = Object.values(STATES) as StateName[];

function reached(
  history: PaymentHistory,
  _trace: ReadonlyArray<Observation>,
  expected: Expected,
): Iterable<string> {
  const states = new Set<StateName>();
  const { state, phase } = expected;
  if (state.kind === "none") states.add(STATES.none);
  if (state.kind === "refund" && history.billingTotal === 0)
    states.add(STATES.refundZeroBilling);
  if (state.kind === "paid") states.add(STATES.paid);
  const sum = history.receipts.reduce((s, r) => s + r.amount, 0);
  if (
    state.kind !== "none" &&
    history.receipts.length > 0 &&
    sum !== history.paidAmount
  )
    states.add(STATES.paidMismatch);
  if (state.kind === "due" && history.stripeEnabled) {
    if (state.due === 50) states.add(STATES.dueAt50);
    if (state.due < 50) states.add(STATES.dueBelow50);
  }
  if (state.kind === "due" && !history.stripeEnabled && state.due >= 50)
    states.add(STATES.dueNoStripe);
  const matches = history.receipts.filter(
    (r) => r.checkoutSessionId === history.sessionId,
  );
  if (history.sessionId) {
    if (matches.length > 0) states.add(STATES.receivedMatch);
    if (matches.length > 1 && matches[0].amount <= 0 && matches[1].amount > 0)
      states.add(STATES.receivedDuplicate);
    if (matches.length > 0 && matches[0].amount === 0)
      states.add(STATES.receivedZero);
  }
  if (history.sessionId === "" && matches.some((r) => r.amount > 0))
    states.add(STATES.receivedEmptySession);
  if (history.paymentQuery === "success" && state.kind === "due") {
    if (history.pollCount === 19) states.add(STATES.confirmingLast);
    if (history.pollCount === 20) states.add(STATES.unconfirmed);
  }
  if (
    history.paymentQuery === "success" &&
    state.kind !== "due" &&
    history.pollCount > 20
  )
    states.add(STATES.completedLate);
  if (phase.kind === "idle") {
    if (phase.cancelled && phase.checkout.status === "starting")
      states.add(STATES.cancelledStarting);
    if (phase.checkout.status === "failed") states.add(STATES.failed);
    if (!history.starting && history.error === "")
      states.add(STATES.emptyError);
    if (history.starting && history.error) states.add(STATES.startingWithError);
  }
  return states;
}

// ============================================================
// 状態に入る構成済み履歴
// ============================================================

/** 構成済み履歴の受領。一覧にするときは inOrder で受領時刻を振る */
const receipt = (
  amount: number,
  checkoutSessionId: string | null,
  id = "r1",
): Omit<ModelReceipt, "receivedAt"> => ({
  id,
  amount,
  method: "stripe",
  checkoutSessionId,
});

const built =
  (over: Partial<PaymentHistory>) =>
  (g: PaymentHistory): PaymentHistory => ({ ...g, ...over });

/** 支払い欄を idle にし、checkout を決める入力だけを効かせる */
const idle = (over: Partial<PaymentHistory>) =>
  built({ paymentQuery: null, starting: false, error: null, ...over });

const CONSTRUCTED: Record<StateName, ConstructedHistory<PaymentHistory>> = {
  [STATES.none]: {
    name: "請求も受領もない",
    enters: [STATES.none],
    build: built({ billingTotal: 0, paidAmount: 0 }),
  },
  [STATES.refundZeroBilling]: {
    name: "請求 0 円で 3000 円を受け取っている",
    enters: [STATES.refundZeroBilling],
    build: built({
      billingTotal: 0,
      paidAmount: 3000,
      receipts: inOrder([receipt(3000, null)]),
    }),
  },
  [STATES.paid]: {
    name: "6000 円の請求に 6000 円を受け取った",
    enters: [STATES.paid],
    build: built({
      billingTotal: 6000,
      paidAmount: 6000,
      receipts: inOrder([receipt(6000, "cs_a")]),
    }),
  },
  [STATES.paidMismatch]: {
    name: "受領一覧は 3000 円だが paidAmount は 1000 円",
    enters: [STATES.paidMismatch],
    build: built({
      billingTotal: 3000,
      paidAmount: 1000,
      receipts: inOrder([receipt(3000, null)]),
    }),
  },
  [STATES.dueAt50]: {
    name: "1050 円の請求に 1000 円を受け取り、Stripe 有効",
    enters: [STATES.dueAt50],
    build: built({ billingTotal: 1050, paidAmount: 1000, stripeEnabled: true }),
  },
  [STATES.dueBelow50]: {
    name: "50 円の請求に 0.5 円を受け取り、Stripe 有効",
    enters: [STATES.dueBelow50],
    build: built({ billingTotal: 50, paidAmount: 0.5, stripeEnabled: true }),
  },
  [STATES.dueNoStripe]: {
    name: "6000 円の請求が未払いで、Stripe 無効",
    enters: [STATES.dueNoStripe],
    build: built({ billingTotal: 6000, paidAmount: 0, stripeEnabled: false }),
  },
  [STATES.receivedMatch]: {
    name: "cs_a で戻り、cs_a の受領がある",
    enters: [STATES.receivedMatch],
    build: built({
      sessionId: "cs_a",
      receipts: inOrder([
        receipt(500, null, "r1"),
        receipt(3000, "cs_a", "r2"),
      ]),
    }),
  },
  [STATES.receivedDuplicate]: {
    name: "cs_a の受領が 0 円と 500 円の順に二つある",
    enters: [STATES.receivedDuplicate],
    build: built({
      sessionId: "cs_a",
      receipts: inOrder([receipt(0, "cs_a", "r1"), receipt(500, "cs_a", "r2")]),
    }),
  },
  [STATES.receivedEmptySession]: {
    name: "session_id が空で、session_id が空の受領がある",
    enters: [STATES.receivedEmptySession],
    build: built({ sessionId: "", receipts: inOrder([receipt(500, "")]) }),
  },
  [STATES.receivedZero]: {
    name: "cs_b の受領の額が 0 円",
    enters: [STATES.receivedZero],
    build: built({
      sessionId: "cs_b",
      receipts: inOrder([receipt(0, "cs_b")]),
    }),
  },
  [STATES.confirmingLast]: {
    name: "未払いのまま再取得 19 回",
    enters: [STATES.confirmingLast],
    build: built({
      billingTotal: 6000,
      paidAmount: 0,
      paymentQuery: "success",
      pollCount: 19,
    }),
  },
  [STATES.unconfirmed]: {
    name: "未払いのまま再取得 20 回",
    enters: [STATES.unconfirmed],
    build: built({
      billingTotal: 6000,
      paidAmount: 0,
      paymentQuery: "success",
      pollCount: 20,
    }),
  },
  [STATES.completedLate]: {
    name: "再取得 21 回目で受領が載った",
    enters: [STATES.completedLate],
    build: built({
      billingTotal: 6000,
      paidAmount: 6000,
      paymentQuery: "success",
      pollCount: 21,
    }),
  },
  [STATES.cancelledStarting]: {
    name: "取り消して戻り、開き直している途中",
    enters: [STATES.cancelledStarting],
    build: idle({ paymentQuery: "cancelled", starting: true }),
  },
  [STATES.failed]: {
    name: "決済画面を開けなかった",
    enters: [STATES.failed],
    build: idle({ error: "前の手続きが残っています" }),
  },
  [STATES.emptyError]: {
    name: "エラー文が空",
    enters: [STATES.emptyError],
    build: idle({ error: "" }),
  },
  [STATES.startingWithError]: {
    name: "開き直している途中に前のエラー文が残っている",
    enters: [STATES.startingWithError],
    build: idle({ starting: true, error: "前の手続きが残っています" }),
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
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: invitation-view.ts と payment-phase.ts のコメントを根拠に法則 P1〜P4 を採用";
const LIMITS =
  "請求額と受領額は 0〜10000 円の 0.5 円刻み（どちらも負にならない）。受領は 3 件までで、古い順に並ぶ（受領時刻を並びの順に振る）。受領一覧の作り方（toPaymentRecord）と、再取得を数える側（PaymentPanel）は見ない";

const shared = { model, reached, driver };

// ============================================================
// 法則
// ============================================================

oracleProperty({
  ...shared,
  id: "guest-payment-P1-state",
  law: {
    statement:
      "請求も受領も 0 なら none。受領 > 請求なら refund。等しければ paid。ほかは due で、未払いは 請求 − 受領。none 以外は請求額・受領額・受領一覧（同じ配列）をそのまま返す。受領額は受領一覧の合計ではなく paidAmount で決める",
    authority: `src/lib/invitation-view.ts GuestPaymentState の JSDoc「none: 請求も受領もない」「due: 未払いがある」「paid: 請求額ちょうどを受け取った」「refund: 請求額より多く受け取っている」。既存テスト「欠席に変わって請求 0 円でも受領があれば refund」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/invitation-view.ts#summarizeGuestPayment"],
  histories: histories([
    STATES.none,
    STATES.refundZeroBilling,
    STATES.paid,
    STATES.paidMismatch,
  ]),
  check: (_history, observations, expected) =>
    guarded(observations, "P1", () => {
      const sameReceipts = expected.state.kind === "none" ? null : true;
      return (
        differs(
          "state",
          "P1",
          withoutOnline(valueAt(observations, "state")),
          withoutOnline(expected.state),
        ) ??
        differs(
          "sameReceipts",
          "P1",
          valueAt(observations, "sameReceipts"),
          sameReceipts,
        )
      );
    }),
  calibrations: [
    {
      name: "請求 0 円で受領が残るのに none にする",
      law: "P1",
      history: { constructed: CONSTRUCTED[STATES.refundZeroBilling].name },
      corrupt: (trace) => corrupt(trace, "state", () => ({ kind: "none" })),
    },
    {
      name: "受領一覧を写した別の配列を返す",
      law: "P1",
      history: { constructed: CONSTRUCTED[STATES.paid].name },
      corrupt: (trace) => corrupt(trace, "sameReceipts", () => false),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "guest-payment-P2-online",
  law: {
    statement:
      "due の online は、Stripe が有効 かつ 未払い ≥ 50 円のときだけ true",
    authority: `src/lib/invitation-view.ts GuestPaymentState の JSDoc「online はカードで払えるか（Stripe 有効かつ 50 円以上）」、summarizeGuestPayment のコメント「Stripe は 50 円未満のセッションを作れない。少額は当日受付で受け取る」、src/lib/payment.ts の STRIPE_MIN_AMOUNT_JPY = 50。既存テスト「未払いが 50 円未満なら当日受付で払う」「未払いがちょうど 50 円ならカードで払える」「Stripe が使えない環境では当日受付で払う」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/invitation-view.ts#summarizeGuestPayment"],
  histories: histories([STATES.dueAt50, STATES.dueBelow50, STATES.dueNoStripe]),
  check: (_history, observations, expected) =>
    guarded(observations, "P2", () => {
      if (expected.state.kind !== "due") return undefined;
      const state = valueAt(observations, "state") as { online?: unknown };
      return differs("state", "P2", state?.online, expected.state.online);
    }),
  calibrations: [
    {
      name: "50 円ちょうどをカードで払えないとする",
      law: "P2",
      history: { constructed: CONSTRUCTED[STATES.dueAt50].name },
      corrupt: (trace) =>
        corrupt(trace, "state", (v) => ({
          ...(v as Record<string, unknown>),
          online: false,
        })),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "guest-payment-P3-received-amount",
  law: {
    statement:
      "今回受け取った額は、session_id が null でも空でもなく、その session_id を持つ受領のうち古い順で最初のものの額が 0 より大きいとき、その額。ほかは undefined",
    authority: `src/lib/invitation-view.ts findReceivedAmount の JSDoc「success_url の session_id に一致する、取消されていない受領の額を返す」「一致しない・額が 0 のときは undefined」。同じ session_id の受領が二つあれば最初（古いほう）で決め、session_id が空なら額を出さない。${AUTHORITY_DECISION}`,
    limits: `${LIMITS}。本番の DB は payments_checkout_session_id_idx で session_id を一意にするが、型が許すので重複も作る`,
  },
  owns: ["src/lib/invitation-view.ts#findReceivedAmount"],
  histories: histories([
    STATES.receivedMatch,
    STATES.receivedDuplicate,
    STATES.receivedEmptySession,
    STATES.receivedZero,
  ]),
  check: (_history, observations, expected) =>
    guarded(observations, "P3", () =>
      differs(
        "received",
        "P3",
        valueAt(observations, "received"),
        expected.received,
      ),
    ),
  calibrations: [
    {
      name: "同じ session_id の後ろの受領の額を出す",
      law: "P3",
      history: { constructed: CONSTRUCTED[STATES.receivedDuplicate].name },
      corrupt: (trace) => corrupt(trace, "received", () => 500),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "guest-payment-P4-phase",
  law: {
    statement:
      "?payment=success のとき、状態が due なら再取得 20 回未満で confirming、20 回以上で unconfirmed、due 以外は completed。開いている途中とエラー文は見ない。success 以外は idle で、cancelled は ?payment=cancelled のときだけ。checkout は開いている途中なら starting、空でないエラー文があれば failed（その文）、どちらも無ければ ready",
    authority: `src/app/i/[token]/_components/payment-phase.ts selectPaymentPhase の JSDoc「決済から戻った直後（success）は、DB に受領が載れば completed、再取得が上限に達するまでは confirming、達したら unconfirmed」、PaymentPhaseInput の「支払済みかは state で決める」、CheckoutStart の「開いている途中と失敗は同時に起きない」、POLL_MAX_COUNT = 20。既存テスト「取り消し後に開き直している途中は、取り消しと starting が両方立つ」。空のエラー文は failed にしない。${AUTHORITY_DECISION}`,
    limits: `${LIMITS}。再取得回数は 0〜25`,
  },
  owns: ["src/app/i/[token]/_components/payment-phase.ts#selectPaymentPhase"],
  histories: histories([
    STATES.confirmingLast,
    STATES.unconfirmed,
    STATES.completedLate,
    STATES.cancelledStarting,
    STATES.failed,
    STATES.emptyError,
    STATES.startingWithError,
  ]),
  check: (_history, observations, expected) =>
    guarded(observations, "P4", () =>
      differs("phase", "P4", valueAt(observations, "phase"), expected.phase),
    ),
  calibrations: [
    {
      name: "再取得が上限に達しても確認中のまま",
      law: "P4",
      history: { constructed: CONSTRUCTED[STATES.unconfirmed].name },
      corrupt: (trace) =>
        corrupt(trace, "phase", () => ({ kind: "confirming" })),
    },
    {
      name: "開き直している途中に取り消しの表示を消す",
      law: "P4",
      history: { constructed: CONSTRUCTED[STATES.cancelledStarting].name },
      corrupt: (trace) =>
        corrupt(trace, "phase", (v) => ({
          ...(v as Record<string, unknown>),
          cancelled: false,
        })),
    },
  ],
});
