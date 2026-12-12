/*
 * この oracle は、招待 1 件の受領の台帳（payments の行）が、Stripe の決済・手動記録・当日受領・
 * 解除をどの順で重ねても崩れないことを保証する。観測するのは各操作の戻り値、payments の行、
 * 保存中のセッション ID、決済完了メール、webhook の応答コード。対象は stripe-payment.ts、
 * receive-due.ts、webhook のルート、入金記録・解除の action、受付の当日受領と確認。
 *
 * ```ts
 * POST /api/stripe/webhook（completed、paid なセッション）を何度送っても
 *   // → payments に { amount: amount_total, method: "stripe", checkoutSessionId } が 1 行だけ
 * await markInvitationPaid(eventId, id)   // → 残額ちょうどの manual の行。満額なら「すでに全額受領済み」
 * await receiveOnsitePayment(eventId, id) // → 残額ちょうどの electronic の行。満額なら already_paid
 * await unmarkInvitationPaid(eventId, id) // → 有効な行すべてに voidedAt。同じセッションの再送でも復活しない
 * 新しく記録した Stripe の行ごとに        // → 決済完了メールが 1 通（受領額はその行の金額）
 * ```
 *
 * 間違えやすいのは、解除したあとに同じセッションの webhook が届く場合。「この招待は支払済みか」
 * で冪等性を取ると、解除で受領が 0 円に戻った招待に同じ決済がもう一度記録される。台帳は
 * 「このセッションの行があるか」で判定し、取り消した行もその行として数える。
 *
 * 動く部品は 3 つある。payments の行の並びである台帳。差額（請求 − 取り消していない行の和）。
 * Stripe 側のセッションの表（open・expired・complete と、確定したか）。
 *
 * 法則は 7 つ。
 * R1：paid なセッションは、webhook・招待状の確認・受付の確認・生成時の回収のどれで何度届いても、
 *     最初の 1 回だけ額面どおりの stripe の行を足す。取り消したあとも足さない。同時に届いても
 *     1 行。unpaid、別の招待のセッション、存在しない招待のセッションは足さない（別の招待の
 *     webhook はその招待に記録する）。記録したら保存中のセッション ID はそのセッション。請求を
 *     超えても額面どおり記録する。
 * R2：手動記録と当日受領は、請求 > 0 かつ差額 > 0 のとき差額ちょうどの行を 1 つ足し、そうでなければ
 *     断る。同時に押しても足すのは 1 行。
 * R3：解除はその招待の有効な行すべてに取消時刻を付け、行は残す。前に取り消した行の時刻も、ほかの
 *     招待の受領も変えない。有効な行が無ければ「入金記録がありません」。受付が返す受領の合計と
 *     一覧に、取り消した行は入らない。
 * R7：メールアドレスがあれば、新しく足した stripe の行ごとに決済完了メールを 1 通送る。受領額は
 *     その行、受領済みの合計は今回を含む有効な行の和（今回だけなら出さない）、内訳は合計が請求と
 *     一致し参加費と懇親会費の両方に小計があるときだけ。
 * R8：webhook は、未設定なら 503、署名なし・不正は 400、それ以外は 200。
 * R9：手動記録と解除は主催者だけ、受付の action はメンバーだけで開催中だけ、受付の決済 QR は出席
 *     だけ。どれも、この会の招待でなければ見つからないものとして断る。断った操作は台帳も保存中の
 *     ID もセッションの表も変えず、メールも送らない。
 * R10：受付の QR 検索は、メンバーでなければ forbidden、開催中か終了後でなければ not_started、
 *     無効化なら invalidated、未回答なら pending、欠席なら declined で断る。通れば found で、
 *     受領（請求額・取り消していない行の和と一覧・招待の支払い方法）と懇親会（参加・人数）を返す。
 *     受付が返す受領には、どの action でも招待の支払い方法（prepaid／onsite）が入る。
 * 法則が破れると、二重課金の記録、取り消した受領の復活、ゲストへの重複メールが起きる。
 *
 * 履歴（receipts.oracle.histories.ts）は、料金設定・最初の回答・会の段階・無効化・メールアドレス・
 * Stripe の有無に、回答の変更、生成、Stripe での支払い、受領の配達、手動記録、当日受領、解除、
 * Stripe の失敗の指示、同時押しを 8 件まで並べたもの。記録・解除と受付の操作は、8 回に 1 回、
 * 別の会の招待を指す。別の会はこの会より先に、開催中かどうかを逆にして作り、部外者をその主催者に
 * する。この会にはもう 1 つ、受領のある招待を置く。会や招待で絞らない検索は結果が変わる。
 * 回答の変更は driver が DB を直に書く（請求が受領を下回る状態も作る）。モデル（receipts.oracle.model.ts）は台帳・保存中の ID・
 * セッションの表から各操作の結果と状態を出し、請求は payment.oracle.model.ts の billing で出す。
 * Driver（receipts.oracle.driver.ts）は本物の action と webhook を呼び、Stripe はセッションの表を
 * 持つモックに置き換え、各操作のあとに payments を足した順に読む。
 *
 * 限界：amount_total が null のセッション（0 円の行になる）は作らない。招待状の確認は、解除した
 * セッションにも paid: true を返す（R1 は返り値の paid を記録済みとみなせるかとして読む）。
 * 同時押しは当日受領と手動記録、webhook と確認の 2 通りだけ。メール本文の文言と日時は
 * emails のテストが持つ。Checkout セッションの生成は checkout.oracle.db.test.ts が持つ。
 */
import {
  differs,
  oracleProperty,
  type Verdict,
  violation,
} from "@tanstack/oracles";
import {
  corruptLast,
  driver,
  eachStep,
  mailsDiffer,
  type ObservedMail,
  type ObservedOutcome,
  type ObservedPayment,
  type ObservedState,
  outcomeAt,
  paymentDiffer,
  rowsDiffer,
  stateAt,
  unchanged,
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
  type ReceiptExpectation,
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
  "直列の履歴と、2 通りの同時押しだけを見る。amount_total が null のセッションは作らない。招待状の確認が解除したセッションに返す paid: true は記録済みとみなすかとして読む。メール本文の文言と日時は見ない。Checkout セッションの生成は checkout.oracle.db.test.ts が持つ";

const stripeOnly = <T extends { method: string }>(rows: ReadonlyArray<T>) =>
  rows.filter((r) => r.method === "stripe");
const notStripe = <T extends { method: string }>(rows: ReadonlyArray<T>) =>
  rows.filter((r) => r.method !== "stripe");

/** 断った操作（R9 のガード）か */
function refusedByGuard(e: ReceiptExpectation): boolean {
  const o = e.outcome;
  if (o.kind === "admin")
    return o.error === MSG.forbidden || o.error === MSG.notFound;
  if (o.kind === "reception")
    return ["forbidden", "not_receivable", "not_found", "invalidated"].includes(
      o.code,
    );
  if (o.kind === "onsiteCreate")
    return [
      "forbidden",
      "not_receivable",
      "not_found",
      "invalidated",
      "not_accepted",
    ].includes(o.result.code);
  return false;
}

/** 受付の action の結果（code と、返した受領）を比べる */
function receptionDiffer(
  i: number,
  law: string,
  outcome: ObservedOutcome | undefined,
  owed: Extract<Outcome, { kind: "reception" }>,
): Verdict | undefined {
  if (outcome?.kind !== "reception")
    return violation(
      `outcome#${i}`,
      `受付の結果が無い: ${JSON.stringify(outcome)}`,
      law,
    );
  const code = differs(`outcome#${i}`, law, outcome.code, owed.code);
  if (code) return code;
  const d = paymentDiffer(outcome.payment, owed.payment);
  return d ? violation(`outcome#${i}`, d, law) : undefined;
}

// ============================================================
// 法則
// ============================================================

oracleProperty({
  ...shared,
  id: "receipts-R1-one-row-per-session",
  law: {
    statement:
      "paid なセッションは、webhook・招待状の確認・受付の確認・生成時の回収のどれで何度届いても、最初の 1 回だけ { 額面 amount_total, stripe, セッション ID } の行を足す。取り消したあとも、同時に届いても足すのは 1 行だけ。unpaid・別の招待・存在しない招待のセッションはこの招待に足さない。記録したら保存中のセッション ID はそのセッションになる。請求を超えても額面どおり記録する",
    authority: `src/lib/stripe-payment.ts recordStripeCheckoutPayment の JSDoc（冪等性は checkout_session_id の一意制約、額面どおり記録）と isCheckoutSessionRecorded の JSDoc（取消済みの行も記録済みとして数える）、stripe-checkout.ts syncCheckoutPayment の JSDoc。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/lib/stripe-payment.ts#recordStripeCheckoutPayment",
    "src/lib/stripe-payment.ts#isCheckoutSessionRecorded",
    "src/lib/stripe-payment.ts#isPaymentSettled",
    "src/lib/stripe-checkout.ts#syncCheckoutPayment",
    "src/server/routes/stripe-webhook.ts",
    "src/app/i/[token]/_actions.ts#confirmCheckoutPayment",
    "src/app/(main)/events/[eventId]/(fullscreen)/reception/_actions.ts#checkInvitationPayment",
  ],
  histories: histories([
    "redeliver",
    "deliverAfterVoid",
    "deliverUnpaid",
    "foreignConfirm",
    "foreignWebhook",
    "raceDeliver",
    "overBilling",
    "recordByCheck",
    "asyncSucceeded",
  ]),
  check: (plan, observations, expected) =>
    eachStep(expected.length, observations, "R1", (i) => {
      const owed = expected[i];
      const state = stateAt(observations, i);
      const rows = rowsDiffer(
        state && stripeOnly(state.rows),
        stripeOnly(owed.rows),
        { voided: false },
      );
      if (rows) return violation(`state#${i}`, rows, "R1");
      const other = differs(`state#${i}`, "R1", state?.other, owed.other);
      if (other) return other;
      if (i === 0) return undefined;
      const step = plan.steps[i - 1];
      if (
        step.type === "deliver" ||
        step.type === "check" ||
        step.type === "race"
      ) {
        const stored = differs(`state#${i}`, "R1", state?.stored, owed.stored);
        if (stored) return stored;
      }
      const outcome = outcomeAt(observations, i);
      if (owed.outcome.kind === "confirm")
        return differs(`outcome#${i}`, "R1", outcome, owed.outcome);
      if (
        owed.outcome.kind === "raceDeliver" &&
        outcome?.kind === "raceDeliver"
      )
        return differs(`outcome#${i}`, "R1", outcome.paid, owed.outcome.paid);
      return undefined;
    }),
  calibrations: [
    {
      name: "解除したセッションの再送で、受領が復活する",
      law: "R1",
      history: { constructed: CONSTRUCTED.deliverAfterVoid.name },
      corrupt: (trace) =>
        corruptLast(trace, "state#", (v) => {
          const s = v as ObservedState;
          return {
            ...s,
            rows: [...s.rows, { ...s.rows[0], voidedAt: null }],
          };
        }),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "receipts-R2-due-exactly",
  law: {
    statement:
      "手動記録と当日受領は、請求 > 0 かつ差額（請求 − 取り消していない行の和）> 0 のとき差額ちょうどの行を 1 つ足す（手動は manual、当日は electronic）。そうでなければ断り（請求なし／全額受領済み／already_paid／nothing_to_receive）、何も足さない。同時に押しても足すのは 1 行で、通らなかったほうは全額受領済みとして断られる",
    authority: `invitations/_actions.ts markInvitationPaid、reception/_actions.ts receiveOnsitePayment のコメント（全額受領済みなら二重受領を防ぐ、差額を受領する）、src/lib/receive-due.ts receiveDue の JSDoc（同時に 2 回押されても後着は何も入れない）。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/lib/receive-due.ts#receiveDue",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/invitations/_actions.ts#markInvitationPaid",
    "src/app/(main)/events/[eventId]/(fullscreen)/reception/_actions.ts#receiveOnsitePayment",
  ],
  histories: histories([
    "markPartial",
    "onsiteSmallDue",
    "markRefusedFull",
    "onsiteRefusedFull",
    "nothingToReceive",
    "raceReceive",
  ]),
  check: (_plan, observations, expected) =>
    eachStep(expected.length, observations, "R2", (i) => {
      const owed = expected[i];
      const state = stateAt(observations, i);
      const rows = rowsDiffer(
        state && notStripe(state.rows),
        notStripe(owed.rows),
        { voided: false },
      );
      if (rows) return violation(`state#${i}`, rows, "R2");
      if (i === 0) return undefined;
      const outcome = outcomeAt(observations, i);
      const o = owed.outcome;
      if (refusedByGuard(owed)) return undefined;
      if (o.kind === "admin") return differs(`outcome#${i}`, "R2", outcome, o);
      if (o.kind === "reception") return receptionDiffer(i, "R2", outcome, o);
      if (o.kind === "raceReceive") {
        if (outcome?.kind !== "raceReceive")
          return violation(`outcome#${i}`, `同時押しの結果が無い`, "R2");
        const match = o.allowed.find(
          (a) => a.onsite === outcome.onsite && a.mark === outcome.mark,
        );
        if (!match)
          return violation(
            `outcome#${i}`,
            `同時押しの結果 ${JSON.stringify(outcome)} は許される組 ${JSON.stringify(o.allowed)} に無い`,
            "R2",
          );
        // 行を足したのは、通ったほうの手段
        const added = state?.rows[state.rows.length - 1];
        if (match.method && added?.method !== match.method)
          return violation(
            `state#${i}`,
            `通ったのは ${match.method} なのに、足した行は ${added?.method}`,
            "R2",
          );
      }
      return undefined;
    }),
  calibrations: [
    {
      name: "Stripe で一部受領済みなのに、手動記録が請求全額を足す",
      law: "R2",
      history: { constructed: CONSTRUCTED.markPartial.name },
      corrupt: (trace) =>
        corruptLast(trace, "state#", (v) => {
          const s = v as ObservedState;
          return {
            ...s,
            rows: s.rows.map((r) =>
              r.method === "manual" ? { ...r, amount: 4500 } : r,
            ),
          };
        }),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "receipts-R3-unmark-voids-live-rows",
  law: {
    statement:
      "解除はその招待の有効な行すべてに取消時刻を付け、行は残す。前に取り消した行の時刻も、ほかの招待の受領も変えない。有効な行が無ければ「入金記録がありません」で何も変えない。受付が返す受領（合計と一覧）に、取り消した行は入らない",
    authority: `invitations/_actions.ts unmarkInvitationPaid（voidedAt が null の行だけを更新）、src/lib/payment.ts toPaymentRecord のコメント（取消済みはここで除く）、reception/_actions.ts readLookupPayment。${AUTHORITY_DECISION}。${AUTHORITY_SCOPE}`,
    limits: LIMITS,
  },
  owns: [
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/invitations/_actions.ts#unmarkInvitationPaid",
    "src/app/(main)/events/[eventId]/(fullscreen)/reception/_actions.ts#readLookupPayment",
  ],
  histories: histories(["unmarkMixed", "unmarkNone", "receiptsAfterVoid"]),
  check: (_plan, observations, expected) =>
    eachStep(expected.length, observations, "R3", (i) => {
      const owed = expected[i];
      const state = stateAt(observations, i);
      const rows = rowsDiffer(state?.rows, owed.rows, { voided: true });
      if (rows) return violation(`state#${i}`, rows, "R3");
      const other = differs(
        `state#${i}`,
        "R3",
        state?.other.receipts,
        owed.other.receipts,
      );
      if (other) return other;
      if (i === 0) return undefined;
      // 一度付いた取消時刻は変わらない
      const before = stateAt(observations, i - 1);
      const moved = before?.rows.findIndex(
        (r, k) =>
          r.voidedAt !== null && state?.rows[k]?.voidedAt !== r.voidedAt,
      );
      if (moved !== undefined && moved >= 0)
        return violation(
          `state#${i}`,
          `行 ${moved} の取消時刻が変わった`,
          "R3",
        );
      const outcome = outcomeAt(observations, i);
      const o = owed.outcome;
      if (o.kind === "admin" && !refusedByGuard(owed))
        return differs(`outcome#${i}`, "R3", outcome, o);
      if (o.kind === "reception" && !refusedByGuard(owed))
        return receptionDiffer(i, "R3", outcome, o);
      if (o.kind === "onsiteCreate" && o.result.code === "paid") {
        const seen =
          outcome?.kind === "onsiteCreate"
            ? (outcome.result as { payment?: ObservedPayment }).payment
            : undefined;
        const d = paymentDiffer(
          seen,
          "payment" in o.result ? o.result.payment : null,
        );
        if (d) return violation(`outcome#${i}`, d, "R3");
      }
      return undefined;
    }),
  calibrations: [
    {
      name: "解除で、前に取り消した行の取消時刻も書き換える",
      law: "R3",
      history: { constructed: CONSTRUCTED.unmarkMixed.name },
      corrupt: (trace) =>
        corruptLast(trace, "state#", (v) => {
          const s = v as ObservedState;
          return {
            ...s,
            rows: s.rows.map((r, k) =>
              k === 0 && r.voidedAt !== null
                ? { ...r, voidedAt: r.voidedAt + 1 }
                : r,
            ),
          };
        }),
    },
    {
      name: "解除が、ほかの招待の受領も取り消す",
      law: "R3",
      history: { constructed: CONSTRUCTED.unmarkMixed.name },
      corrupt: (trace) =>
        corruptLast(trace, "state#", (v) => {
          const s = v as ObservedState;
          return {
            ...s,
            other: {
              ...s.other,
              receipts: s.other.receipts.map((x) => ({ ...x, voided: true })),
            },
          };
        }),
    },
    {
      name: "受付の確認が、取り消した行を受領に数える",
      law: "R3",
      history: { constructed: CONSTRUCTED.unmarkMixed.name },
      corrupt: (trace) =>
        corruptLast(trace, "outcome#", (v) => {
          const o = v as {
            kind: string;
            payment: { paidAmount: number } | null;
          };
          return o.payment
            ? {
                ...o,
                payment: {
                  ...o.payment,
                  paidAmount: o.payment.paidAmount + 3000,
                },
              }
            : o;
        }),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "receipts-R7-one-mail-per-new-row",
  law: {
    statement:
      "メールアドレスがあれば、新しく足した stripe の行ごとに決済完了メールを 1 通送る。受領額はその行の金額、受領済みの合計は今回を含む有効な行の和で今回の行だけなら出さず、内訳は合計が請求と一致し参加費と懇親会費の両方に小計があるときだけ載る。再送・手動記録・当日受領・メールアドレスなしでは送らない",
    authority: `src/lib/stripe-payment.ts recordStripeCheckoutPayment のコメント（"recorded" を返すのは全経路を通じて 1 回だけ）、src/lib/notifications/payment-completed.ts sendPaymentCompletedMail の JSDoc、src/lib/emails/payment-completed.ts の内訳と合計のコメント。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/lib/notifications/payment-completed.ts#sendPaymentCompletedMail",
    "src/lib/stripe-payment.ts#recordStripeCheckoutPayment",
  ],
  histories: histories([
    "mailBreakdown",
    "mailTotal",
    "noEmail",
    "raceDeliver",
  ]),
  check: (_plan, observations, expected) =>
    eachStep(expected.length, observations, "R7", (i) => {
      const d = mailsDiffer(stateAt(observations, i)?.mails, expected[i].mails);
      return d ? violation(`state#${i}`, d, "R7") : undefined;
    }),
  calibrations: [
    {
      name: "差額の受領のメールに、受領済みの合計が無い",
      law: "R7",
      history: { constructed: CONSTRUCTED.mailTotal.name },
      corrupt: (trace) =>
        corruptLast(trace, "state#", (v) => {
          const s = v as ObservedState;
          return {
            ...s,
            mails: s.mails.map((m: ObservedMail) => ({ ...m, total: null })),
          };
        }),
    },
    {
      name: "同時に届いた webhook と確認で、メールを 2 通送る",
      law: "R7",
      history: { constructed: CONSTRUCTED.raceDeliver.name },
      corrupt: (trace) =>
        corruptLast(trace, "state#", (v) => {
          const s = v as ObservedState;
          return {
            ...s,
            mails: [
              ...s.mails,
              {
                to: "guest@example.com",
                amount: 3000,
                total: null,
                breakdown: true,
              },
            ],
          };
        }),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "receipts-R8-webhook-status",
  law: {
    statement:
      "webhook は、STRIPE_WEBHOOK_SECRET か Stripe が未設定なら 503、署名ヘッダなし・署名不正は 400、それ以外（対象外の種類、async_payment_failed、unpaid、招待なしを含む）は 200 を返す",
    authority: `src/server/routes/stripe-webhook.ts の JSDoc「レスポンスコードの方針」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/server/routes/stripe-webhook.ts"],
  histories: histories(["webhookRefused", "stripeOff"]),
  check: (_plan, observations, expected) =>
    eachStep(expected.length, observations, "R8", (i) => {
      if (i === 0) return undefined;
      const o = expected[i].outcome;
      const outcome = outcomeAt(observations, i);
      if (o.kind === "webhook")
        return differs(`outcome#${i}`, "R8", outcome, o);
      if (o.kind === "raceDeliver" && outcome?.kind === "raceDeliver")
        return differs(`outcome#${i}`, "R8", outcome.webhook, o.webhook);
      return undefined;
    }),
  calibrations: [
    {
      name: "署名が不正な webhook に 200 を返す",
      law: "R8",
      history: { constructed: CONSTRUCTED.webhookRefused.name },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "outcome#5"
            ? { ...o, value: { kind: "webhook", status: 200 } }
            : o,
        ),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "receipts-R9-guards-change-nothing",
  law: {
    statement:
      "手動記録と解除は主催者だけ（ほかは「権限がありません」）。受付の当日受領・確認・決済 QR は会のメンバーだけ（forbidden）、開催中だけ（not_receivable）、無効化していない招待だけ（invalidated）。どちらも、招待がこの会のものでなければ断る（記録と解除は「招待が見つかりません」、受付は not_found）。決済 QR は出席の招待だけ（not_accepted）。断った操作は台帳・保存中のセッション ID・セッションの表を変えず、メールも送らない",
    authority: `invitations/_actions.ts requireOrganizerMember、reception/_actions.ts loadPayableInvitation と createOnsiteCheckoutSession、src/lib/event-status.ts canReceivePayment。${AUTHORITY_DECISION}。${AUTHORITY_SCOPE}`,
    limits: LIMITS,
  },
  owns: [
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/invitations/_actions.ts#markInvitationPaid",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/invitations/_actions.ts#unmarkInvitationPaid",
    "src/app/(main)/events/[eventId]/(fullscreen)/reception/_actions.ts#loadPayableInvitation",
    "src/app/(main)/events/[eventId]/(fullscreen)/reception/_actions.ts#createOnsiteCheckoutSession",
  ],
  histories: histories([
    "outsider",
    "performer",
    "foreignInvitation",
    "notReceivable",
    "invalidatedReception",
    "onsiteNotAccepted",
  ]),
  check: (_plan, observations, expected) =>
    eachStep(expected.length, observations, "R9", (i) => {
      if (i === 0 || !refusedByGuard(expected[i])) return undefined;
      const o = expected[i].outcome;
      const outcome = outcomeAt(observations, i);
      const code =
        o.kind === "onsiteCreate"
          ? differs(
              `outcome#${i}`,
              "R9",
              (outcome as { result?: { code?: string } } | undefined)?.result
                ?.code,
              o.result.code,
            )
          : differs(
              `outcome#${i}`,
              "R9",
              outcome && "code" in outcome ? outcome.code : outcome,
              o.kind === "reception" ? o.code : o,
            );
      if (code) return code;
      const d = unchanged(observations, i);
      return d ? violation(`state#${i}`, d, "R9") : undefined;
    }),
  calibrations: [
    {
      name: "別の会の招待の決済 QR を作れる",
      law: "R9",
      history: { constructed: CONSTRUCTED.foreignInvitation.name },
      corrupt: (trace) =>
        corruptLast(trace, "outcome#", () => ({
          kind: "onsiteCreate",
          result: { code: "open", url: "https://checkout.stripe.test/cs_1" },
        })),
    },
    {
      name: "断りながら、別の会の招待の受領を取り消す",
      law: "R9",
      history: { constructed: CONSTRUCTED.foreignInvitation.name },
      corrupt: (trace) =>
        corruptLast(trace, "state#", (v) => {
          const s = v as ObservedState;
          return {
            ...s,
            foreign: {
              ...s.foreign,
              receipts: s.foreign.receipts.map((x) => ({ ...x, voided: true })),
            },
          };
        }),
    },
    {
      name: "部外者の当日受領で行が増える",
      law: "R9",
      history: { constructed: CONSTRUCTED.outsider.name },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "state#3"
            ? {
                ...o,
                value: {
                  ...(o.value as ObservedState),
                  rows: [
                    {
                      amount: 3000,
                      method: "electronic",
                      session: null,
                      voidedAt: null,
                    },
                  ],
                },
              }
            : o,
        ),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "receipts-R10-lookup-payment",
  law: {
    statement:
      "受付の QR 検索は、会のメンバーでなければ forbidden、開催中か終了後でなければ not_started、無効化した招待は invalidated、未回答は pending、欠席は declined で断る。通れば found を返し、受領として請求額・取り消していない行の和と一覧・招待の支払い方法（prepaid／onsite）を、懇親会として参加（attending／declined）と人数（参加なら本人と懇親会に出る同伴者、不参加なら 0。懇親会が無効なら回答が残っていても 0）を返す。検索は台帳もセッションの表も変えない",
    authority: `reception/_actions.ts lookupInvitationByToken のコメント（メンバー権限、開催中 / 終了後、請求額は常に現在の設定・回答から算出）と src/lib/event-status.ts canCheckIn。消した tests/db/actions/receive-onsite-payment.test.ts「lookup 結果に懇親会・請求・支払い情報が含まれる」。Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-06: 残した単体テストを法則に広げて置き換える。懇親会が無効な会の人数は countAfterPartyHeads の JSDoc（請求・集計で同じ数、無効なら 0）に合わせる（masahiro mitsuhashi、2026-12-06、checkin.oracle.db.test.ts の R4 とそろえる決定）`,
    limits: `${LIMITS}。来場済みの招待（already_checked_in）と同伴者の一覧はチェックインの oracle が持つ`,
  },
  owns: [
    "src/app/(main)/events/[eventId]/(fullscreen)/reception/_actions.ts#lookupInvitationByToken",
  ],
  histories: histories([
    "lookupFound",
    "lookupFinished",
    "lookupAnswer",
    "lookupNotStarted",
    "lookupInvalidated",
  ]),
  check: (_plan, observations, expected) =>
    eachStep(expected.length, observations, "R10", (i) => {
      const o = expected[i].outcome;
      if (o.kind !== "lookup") return undefined;
      const outcome = outcomeAt(observations, i);
      if (outcome?.kind !== "lookup")
        return violation(
          `outcome#${i}`,
          `検索の結果が無い: ${JSON.stringify(outcome)}`,
          "R10",
        );
      const code = differs(`outcome#${i}`, "R10", outcome.code, o.code);
      if (code) return code;
      const payment = paymentDiffer(outcome.payment, o.payment);
      if (payment) return violation(`outcome#${i}`, payment, "R10");
      const party = differs(
        `outcome#${i}`,
        "R10",
        outcome.afterParty,
        o.afterParty,
      );
      if (party) return party;
      const d = unchanged(observations, i);
      return d ? violation(`state#${i}`, d, "R10") : undefined;
    }),
  calibrations: [
    {
      name: "検索が招待の支払い方法でなく prepaid を返す",
      law: "R10",
      history: { constructed: CONSTRUCTED.lookupFound.name },
      corrupt: (trace) =>
        corruptLast(trace, "outcome#", (v) => {
          const o = v as Extract<ObservedOutcome, { kind: "lookup" }>;
          return o.payment
            ? { ...o, payment: { ...o.payment, paymentMethod: "prepaid" } }
            : o;
        }),
    },
    {
      name: "検索が懇親会の人数に本人を数えない",
      law: "R10",
      history: { constructed: CONSTRUCTED.lookupFound.name },
      corrupt: (trace) =>
        corruptLast(trace, "outcome#", (v) => {
          const o = v as Extract<ObservedOutcome, { kind: "lookup" }>;
          return o.afterParty
            ? {
                ...o,
                afterParty: { ...o.afterParty, count: o.afterParty.count - 1 },
              }
            : o;
        }),
    },
    {
      name: "終了した会の検索を not_started で断る",
      law: "R10",
      history: { constructed: CONSTRUCTED.lookupFinished.name },
      corrupt: (trace) =>
        corruptLast(trace, "outcome#", () => ({
          kind: "lookup",
          code: "not_started",
          payment: null,
          afterParty: null,
        })),
    },
  ],
});
