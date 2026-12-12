/*
 * この oracle は、招待状と受付の決済 QR から Checkout セッションを作るとき、セッションの額が
 * いつも差額と一致し、招待 1 件につき支払えるセッションが 1 つだけになることを保証する。
 * 観測するのは生成の戻り値、Stripe 側のセッションの表（状態・確定・金額・明細）、保存中の
 * セッション ID、payments の行。対象は stripe-checkout.ts の createInvitationCheckoutSession と、
 * それを呼ぶ招待状の action と受付の createOnsiteCheckoutSession。
 *
 * ```ts
 * await createCheckoutSession(token)
 *   // → { url }。セッションの額は差額。受領 0 なら参加費と懇親会費の明細、受領ありなら差額 1 行
 *   // → 前のセッションが open なら先に失効させる。払い済みで未記録なら記録して { paid: true }
 *   // → 差額 0・50 円未満・受付外・無効化・Stripe 無効なら { error }。何も作らない
 * await createOnsiteCheckoutSession(eventId, id)
 *   // → { ok: true, status: "open", url } か "paid"。出席でなければ not_accepted
 * ```
 *
 * 間違えやすいのは、前のセッションが「確定待ち（complete・unpaid）」のとき。新しいセッションを
 * 作ると、銀行振込などがあとで確定して二重に払われる。生成を断って処理中と返す。
 *
 * 動く部品は台帳（payments の行）、保存中のセッション ID、Stripe 側のセッションの表の 3 つで、
 * receipts.oracle.db.test.ts と同じモデルを使う。
 *
 * 法則は 3 つ。
 * R4：作るセッションの額は差額。明細は受領 0 なら参加費と懇親会費（0 の行は除く）、受領ありなら
 *     差額 1 行。Stripe 無効・無効化・公開中か開催中でない・差額 0・50 円未満・決済 QR で出席でない
 *     なら、決まったエラーで断り、何も作らない。
 * R5：支払えるセッションは 1 つ。保存中で未記録のセッションが open なら失効させてから作る。失効済み・
 *     Stripe に無いなら、そのまま作る。払い済みなら記録して paid を返し、新しく作らない。確定待ちなら
 *     処理中で断る。記録済みのセッションには触れない。ほかの招待の保存中のセッション ID は変えない。
 * R6：問い合わせ・失効・生成のどれかが失敗したら、決済ページを開けないエラーを返し、保存中の ID と
 *     台帳を変えない（失効まで進んだセッションは失効したまま）。
 * 法則が破れると、請求と違う額の決済、同じ招待への二重の決済、決済ページの無いまま上書きされた
 * セッション ID が起きる。
 *
 * 履歴とモデルは receipts.oracle.histories.ts と receipts.oracle.model.ts を共有する。
 *
 * 限界：Stripe が url を返さないセッションは作らない（作った open のセッションは保存されず、
 * 次の生成で失効させられない。モデルに入れずに、ここで限界として残す）。セッションの有効期限
 * （expires_at）と、Stripe に渡す説明文・戻り先 URL は見ない。
 */
import {
  differs,
  oracleProperty,
  type Verdict,
  violation,
} from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import {
  corruptLast,
  driver,
  eachStep,
  type ObservedOutcome,
  type ObservedPayment,
  type ObservedState,
  outcomeAt,
  paymentDiffer,
  rowsDiffer,
  sessionsDiffer,
  stateAt,
} from "./receipts.oracle.driver";
import {
  AUTHORITY_DECISION,
  AUTHORITY_SCOPE,
  CONSTRUCTED,
  histories,
  reached,
} from "./receipts.oracle.histories";
import {
  expectedReceipts,
  MSG,
  type Outcome,
  type ReceiptPlan,
  resolveReceipts,
} from "./receipts.oracle.model";

const shared = {
  resolve: resolveReceipts,
  model: (plan: ReceiptPlan) => expectedReceipts(plan),
  reached,
  driver,
};

const LIMITS =
  "直列の履歴だけを見る。Stripe が url を返さないセッションは作らない。セッションの有効期限、Stripe に渡す説明文と戻り先 URL は見ない";

/** 生成の結果（招待状は戻り値、受付は code と url・受領・エラー）を比べる */
function createDiffer(
  i: number,
  law: string,
  outcome: ObservedOutcome | undefined,
  owed: Outcome,
): Verdict | undefined {
  if (owed.kind === "create")
    return differs(`outcome#${i}`, law, outcome, owed);
  if (owed.kind !== "onsiteCreate") return undefined;
  if (outcome?.kind !== "onsiteCreate")
    return violation(
      `outcome#${i}`,
      `決済 QR の結果が無い: ${JSON.stringify(outcome)}`,
      law,
    );
  const seen = outcome.result as { code: string; payment?: ObservedPayment };
  if (owed.result.code !== "paid")
    return differs(`outcome#${i}`, law, seen, owed.result);
  const code = differs(`outcome#${i}`, law, seen.code, "paid");
  if (code) return code;
  const d = paymentDiffer(
    seen.payment,
    "payment" in owed.result ? owed.result.payment : null,
  );
  return d ? violation(`outcome#${i}`, d, law) : undefined;
}

const isCreateStep = (plan: ReceiptPlan, i: number) =>
  i > 0 && plan.steps[i - 1].type === "create";

const unavailable = (o: Outcome) =>
  (o.kind === "create" &&
    "error" in o.result &&
    o.result.error === MSG.unavailable) ||
  (o.kind === "onsiteCreate" &&
    o.result.code === "checkout_unavailable" &&
    "error" in o.result &&
    o.result.error === MSG.unavailable);

/** 前の状態から、行と保存中の ID が変わっていないか */
function keptLedger(
  observations: ReadonlyArray<Observation>,
  i: number,
): string | null {
  const before = stateAt(observations, i - 1);
  const after = stateAt(observations, i);
  const view = (s: ObservedState | undefined) =>
    JSON.stringify([s?.rows, s?.stored]);
  return view(before) === view(after)
    ? null
    : `失敗した操作で台帳か保存中の ID が変わった: ${view(before)} → ${view(after)}`;
}

// ============================================================
// 法則
// ============================================================

oracleProperty({
  ...shared,
  id: "checkout-R4-amount-is-due",
  law: {
    statement:
      "作るセッションの額は差額（請求 − 取り消していない行の和）で、招待の支払い方法（prepaid／onsite）によらない。明細は受領 0 なら参加費と懇親会費（単価か数量が 0 の行は除く）、受領ありなら差額 1 行。Stripe 無効・無効化・公開中か開催中でない・差額 0（受領ありならすでにお支払い済み、無ければお支払いいただく金額はありません）・50 円未満・決済 QR で出席でない招待は、決まったエラーで断り、セッションを作らない",
    authority: `src/lib/stripe-checkout.ts createInvitationCheckoutSession の JSDoc とコメント（差額だけを請求する、受領ありなら差額 1 行、Stripe の最低請求額 50 円）、reception/_actions.ts createOnsiteCheckoutSession（出席の招待だけ）。支払い方法によらないのは、消した create-checkout-session.test.ts「payment_method が onsite でも生成できる（当日支払いの廃止前に回答した招待の救済）」と、2026-12-06 の masahiro mitsuhashi の決定（残した単体テストを法則に広げて置き換える）。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/lib/stripe-checkout.ts#createInvitationCheckoutSession",
    "src/app/i/[token]/_actions.ts#createCheckoutSession",
    "src/app/(main)/events/[eventId]/(fullscreen)/reception/_actions.ts#createOnsiteCheckoutSession",
  ],
  histories: histories([
    "createBreakdown",
    "createDueLine",
    "createOnsite",
    "createOnsiteMethod",
    "createAtMinimum",
    "createBelowMinimum",
    "createGuarded",
    "createNothingDue",
    "onsiteNotAccepted",
  ]),
  check: (plan, observations, expected) =>
    eachStep(expected.length, observations, "R4", (i) => {
      if (!isCreateStep(plan, i)) return undefined;
      const owed = expected[i];
      const outcome = createDiffer(
        i,
        "R4",
        outcomeAt(observations, i),
        owed.outcome,
      );
      if (outcome) return outcome;
      const state = stateAt(observations, i);
      const count = differs(
        `state#${i}`,
        "R4",
        state?.sessions.length,
        owed.sessions.length,
      );
      if (count) return count;
      if (owed.sessions.length > expected[i - 1].sessions.length) {
        const made = owed.sessions[owed.sessions.length - 1];
        const seen = state?.sessions[state.sessions.length - 1];
        const d = differs(
          `state#${i}`,
          "R4",
          seen && { amount: seen.amount, lines: seen.lines },
          { amount: made.amount, lines: made.lines },
        );
        if (d) return d;
      }
      return differs(`state#${i}`, "R4", state?.stored, owed.stored);
    }),
  calibrations: [
    {
      name: "受領 0 のセッションを、明細でなく合計 1 行で作る",
      law: "R4",
      history: { constructed: CONSTRUCTED.createBreakdown.name },
      corrupt: (trace) =>
        corruptLast(trace, "state#", (v) => {
          const s = v as ObservedState;
          return {
            ...s,
            sessions: s.sessions.map((x, k) =>
              k === s.sessions.length - 1
                ? { ...x, lines: [{ unitAmount: x.amount, quantity: 1 }] }
                : x,
            ),
          };
        }),
    },
    {
      name: "差額 40 円でもセッションを作る",
      law: "R4",
      history: { constructed: CONSTRUCTED.createBelowMinimum.name },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "outcome#3"
            ? {
                ...o,
                value: {
                  kind: "create",
                  result: { url: "https://checkout.stripe.test/cs_9" },
                },
              }
            : o,
        ),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "checkout-R5-one-payable-session",
  law: {
    statement:
      "支払えるセッションは招待 1 件に 1 つ。保存中で未記録のセッションが open なら失効させてから作る。失効済み（失効させようとして失効済みと返った場合も）・Stripe に無いなら、そのまま作る。払い済みなら受領を記録して paid を返し、新しく作らない。確定待ち（complete・unpaid）なら処理中のエラーで断る。記録済みのセッションは問い合わせも失効もしない。ほかの招待の保存中のセッション ID は変えない",
    authority: `src/lib/stripe-checkout.ts createInvitationCheckoutSession のコメント（前のセッションを失効させてから作る、確定待ちは二重決済を避けて断る、resource_missing と失効済みは無視する、有効なセッションは常に 1 本のみ）。${AUTHORITY_DECISION}。${AUTHORITY_SCOPE}`,
    limits: LIMITS,
  },
  owns: [
    "src/lib/stripe-checkout.ts#createInvitationCheckoutSession",
    "src/app/(main)/events/[eventId]/(fullscreen)/reception/_actions.ts#createOnsiteCheckoutSession",
  ],
  histories: histories([
    "expireOpen",
    "recoverPaid",
    "completeUnpaid",
    "missingProceeds",
    "expiredProceeds",
    "expireAlready",
  ]),
  check: (plan, observations, expected) =>
    eachStep(expected.length, observations, "R5", (i) => {
      const owed = expected[i];
      const state = stateAt(observations, i);
      const sessions = sessionsDiffer(state?.sessions, owed.sessions);
      if (sessions) return violation(`state#${i}`, sessions, "R5");
      const rows = rowsDiffer(state?.rows, owed.rows, { voided: true });
      if (rows) return violation(`state#${i}`, rows, "R5");
      const stored = differs(`state#${i}`, "R5", state?.stored, owed.stored);
      if (stored) return stored;
      const other = differs(
        `state#${i}`,
        "R5",
        state?.other.stored,
        owed.other.stored,
      );
      if (other) return other;
      return isCreateStep(plan, i)
        ? createDiffer(i, "R5", outcomeAt(observations, i), owed.outcome)
        : undefined;
    }),
  calibrations: [
    {
      name: "前の open のセッションを失効させずに作る",
      law: "R5",
      history: { constructed: CONSTRUCTED.expireOpen.name },
      corrupt: (trace) =>
        corruptLast(trace, "state#", (v) => {
          const s = v as ObservedState;
          return {
            ...s,
            sessions: s.sessions.map((x) =>
              x.status === "expired" ? { ...x, status: "open" } : x,
            ),
          };
        }),
    },
    {
      name: "生成が、ほかの招待の保存中のセッション ID も書き換える",
      law: "R5",
      history: { constructed: CONSTRUCTED.expireOpen.name },
      corrupt: (trace) =>
        corruptLast(trace, "state#", (v) => {
          const s = v as ObservedState;
          return { ...s, other: { ...s.other, stored: s.stored } };
        }),
    },
    {
      name: "確定待ちのセッションがあるのに新しく作る",
      law: "R5",
      history: { constructed: CONSTRUCTED.completeUnpaid.name },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "outcome#3"
            ? {
                ...o,
                value: {
                  kind: "create",
                  result: { url: "https://checkout.stripe.test/cs_2" },
                },
              }
            : o,
        ),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "checkout-R6-failure-keeps-ledger",
  law: {
    statement:
      "生成の途中で Stripe への問い合わせ・失効・生成のどれかが失敗したら、決済ページを開けないエラー（受付は checkout_unavailable）を返し、保存中のセッション ID と台帳を変えない。失効まで進んだセッションは失効したまま。招待状の確認で問い合わせに失敗したら paid: false を返し、何も記録しない",
    authority: `src/lib/stripe-checkout.ts createInvitationCheckoutSession のコメント（Stripe API の失敗は利用者向けの文に置き換える、生成に失敗したら保存中の ID を書き換えない）、syncCheckoutPayment の JSDoc。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/lib/stripe-checkout.ts#createInvitationCheckoutSession",
    "src/app/(main)/events/[eventId]/(fullscreen)/reception/_actions.ts#createOnsiteCheckoutSession",
    "src/lib/stripe-checkout.ts#syncCheckoutPayment",
  ],
  histories: histories([
    "retrieveFailed",
    "expireFailed",
    "createFailed",
    "confirmRetrieveFailed",
  ]),
  check: (_plan, observations, expected) =>
    eachStep(expected.length, observations, "R6", (i) => {
      if (i === 0) return undefined;
      const owed = expected[i];
      const outcome = outcomeAt(observations, i);
      const failedConfirm =
        owed.outcome.kind === "confirm" &&
        !owed.outcome.paid &&
        expected[i - 1].rows.length === owed.rows.length;
      if (!unavailable(owed.outcome) && !failedConfirm) return undefined;
      const result = failedConfirm
        ? differs(`outcome#${i}`, "R6", outcome, owed.outcome)
        : createDiffer(i, "R6", outcome, owed.outcome);
      if (result) return result;
      const kept = keptLedger(observations, i);
      if (kept) return violation(`state#${i}`, kept, "R6");
      const sessions = sessionsDiffer(
        stateAt(observations, i)?.sessions,
        owed.sessions,
      );
      return sessions ? violation(`state#${i}`, sessions, "R6") : undefined;
    }),
  calibrations: [
    {
      name: "問い合わせに失敗した生成が、保存中のセッション ID を消す",
      law: "R6",
      history: { constructed: CONSTRUCTED.retrieveFailed.name },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "state#3"
            ? { ...o, value: { ...(o.value as ObservedState), stored: null } }
            : o,
        ),
    },
    {
      name: "生成に失敗しても、決済ページの URL を返す",
      law: "R6",
      history: { constructed: CONSTRUCTED.createFailed.name },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "outcome#2"
            ? {
                ...o,
                value: {
                  kind: "create",
                  result: { url: "https://checkout.stripe.test/cs_1" },
                },
              }
            : o,
        ),
    },
  ],
});
