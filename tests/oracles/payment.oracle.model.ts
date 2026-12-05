// payment.oracle.test.ts と payment-summary.oracle.test.ts のモデル。本番コード（src/）を import しない。
// 型も本番から借りず、法則が語る形だけをここで定義する（禁止パターン B4）。
// 用語は本番に合わせる（billing、receipts、paidAmount）。

export type ModelSettings = {
  attendanceFee: number;
  afterPartyEnabled: boolean;
  afterPartyFee: number;
};

export type ModelAnswer = {
  status: "pending" | "accepted" | "declined";
  companionCount: number;
  afterPartyAttendance: "attending" | "declined" | null;
  afterPartyCompanionCount: number;
};

/** payments の 1 行。行の並びは記録された順 */
export type ModelRow = {
  id: string;
  amount: number;
  method: "stripe" | "cash" | "electronic" | "manual";
  receivedAt: number;
  checkoutSessionId: string | null;
  voidedAt: number | null;
};

/** 1 ステップ時点の招待 1 件の状態 */
export type Snapshot = {
  settings: ModelSettings;
  answer: ModelAnswer;
  rows: ReadonlyArray<ModelRow>;
};

export type PaymentPlan = {
  steps: ReadonlyArray<Snapshot>;
  /** L7 の有効判定だけに使う料金。負数や小数も含む */
  extraFee: number;
};

export type ModelReceipt = Omit<ModelRow, "voidedAt">;

export type StepExpectation = {
  billing: {
    attendanceFee: number;
    attendeeCount: number;
    attendanceSubtotal: number;
    afterPartyFee: number;
    afterPartyCount: number;
    afterPartySubtotal: number;
    total: number;
  };
  heads: number;
  record: { paidAmount: number; receipts: ReadonlyArray<ModelReceipt> };
  due: number;
  underpaid: boolean;
  fullyPaid: boolean;
  /** L8: 回答の変更で下回れない請求額 */
  changeFloor: number;
  /** L9: 返金待ちか */
  refundPending: boolean;
  /** [参加費, 懇親会費] がそれぞれオンライン決済で設定できる料金か */
  validFees: readonly [boolean, boolean];
};

export type PaymentExpectation = {
  steps: ReadonlyArray<StepExpectation>;
  extraFeeValid: boolean;
};

/** L3: 出席で、懇親会が有効で、本人が懇親会に参加するときだけ 1 + 参加する同伴者数 */
function afterPartyHeads(settings: ModelSettings, answer: ModelAnswer): number {
  const joins =
    answer.status === "accepted" &&
    settings.afterPartyEnabled &&
    answer.afterPartyAttendance === "attending";
  return joins ? 1 + answer.afterPartyCompanionCount : 0;
}

/** L1 / L2: 出席でなければ人数も小計も 0。出席なら単価 × 人数の和 */
export function billing(
  settings: ModelSettings,
  answer: ModelAnswer,
): StepExpectation["billing"] {
  const attendees =
    answer.status === "accepted" ? 1 + answer.companionCount : 0;
  const partyHeads = afterPartyHeads(settings, answer);
  const attendanceSubtotal =
    attendees === 0 ? 0 : settings.attendanceFee * attendees;
  const afterPartySubtotal =
    partyHeads === 0 ? 0 : settings.afterPartyFee * partyHeads;
  return {
    attendanceFee: settings.attendanceFee,
    attendeeCount: attendees,
    attendanceSubtotal,
    afterPartyFee: settings.afterPartyFee,
    afterPartyCount: partyHeads,
    afterPartySubtotal,
    total: attendanceSubtotal + afterPartySubtotal,
  };
}

/**
 * L4: 取消されていない行だけを、受領日時の古い順に並べた台帳。
 * 記録順に 1 行ずつ、日時が後ろの受領より前へ差し込む（同時刻は記録順のまま）
 */
function ledger(rows: ReadonlyArray<ModelRow>): StepExpectation["record"] {
  const receipts: Array<ModelReceipt> = [];
  let paidAmount = 0;
  for (const row of rows) {
    if (row.voidedAt !== null) continue;
    let slot = receipts.length;
    while (slot > 0 && receipts[slot - 1].receivedAt > row.receivedAt) slot--;
    receipts.splice(slot, 0, {
      id: row.id,
      amount: row.amount,
      method: row.method,
      receivedAt: row.receivedAt,
      checkoutSessionId: row.checkoutSessionId,
    });
    paidAmount += row.amount;
  }
  return { paidAmount, receipts };
}

/** L9: 出席でなく、受領合計が 0 円より大きい招待だけが返金待ち */
export function refundPending(
  status: ModelAnswer["status"],
  paidAmount: number,
): boolean {
  return status !== "accepted" && paidAmount > 0;
}

/** L7: 0 円か 50 円以上の料金だけがオンライン決済で設定できる */
export function validOnlineFee(fee: number): boolean {
  return fee === 0 || fee >= 50;
}

function step(snapshot: Snapshot): StepExpectation {
  const bill = billing(snapshot.settings, snapshot.answer);
  const record = ledger(snapshot.rows);
  // L5: 受領が請求に届いていない分だけが未受領額
  const due =
    record.paidAmount >= bill.total ? 0 : bill.total - record.paidAmount;
  return {
    billing: bill,
    heads: afterPartyHeads(snapshot.settings, snapshot.answer),
    record,
    due,
    underpaid: due > 0,
    // L6: 受領が 1 件以上あり、受領合計が請求額以上
    fullyPaid: record.receipts.length > 0 && record.paidAmount >= bill.total,
    // L8: 現請求額と受領合計の大きい方
    changeFloor:
      record.paidAmount > bill.total ? record.paidAmount : bill.total,
    refundPending: refundPending(snapshot.answer.status, record.paidAmount),
    validFees: [
      validOnlineFee(snapshot.settings.attendanceFee),
      validOnlineFee(snapshot.settings.afterPartyFee),
    ],
  };
}

export function expectedPayments(plan: PaymentPlan): PaymentExpectation {
  return {
    steps: plan.steps.map(step),
    extraFeeValid: validOnlineFee(plan.extraFee),
  };
}

// ============================================================
// 集計（payment-summary.oracle.test.ts）
// ============================================================

/** 集計対象の招待 1 件。受領は合計額だけを持つ */
export type ModelSummaryInvitation = ModelAnswer & { paidAmount: number };

export type SummaryPlan = {
  settings: ModelSettings;
  invitations: ReadonlyArray<ModelSummaryInvitation>;
};

export type SummaryExpectation = {
  /** S1 */
  billingTotal: number;
  paidTotal: number;
  /** S2 */
  unpaidCount: number;
  dueTotal: number;
  /** S3 */
  refundPendingCount: number;
  refundPendingAmount: number;
};

export function expectedSummary(plan: SummaryPlan): SummaryExpectation {
  const expectation: SummaryExpectation = {
    billingTotal: 0,
    paidTotal: 0,
    unpaidCount: 0,
    dueTotal: 0,
    refundPendingCount: 0,
    refundPendingAmount: 0,
  };
  for (const invitation of plan.invitations) {
    // S1: 出席の招待だけが総額に入る。辞退者に残る受領は数えない
    if (invitation.status === "accepted") {
      const owed = billing(plan.settings, invitation).total;
      expectation.billingTotal += owed;
      expectation.paidTotal += invitation.paidAmount;
      // S2: 受領が請求に届いていない出席だけが未払い。過受領は足さない
      if (invitation.paidAmount < owed) {
        expectation.unpaidCount += 1;
        expectation.dueTotal += owed - invitation.paidAmount;
      }
    }
    // S3: L9 の返金待ちに当たる招待の数と受領額
    if (refundPending(invitation.status, invitation.paidAmount)) {
      expectation.refundPendingCount += 1;
      expectation.refundPendingAmount += invitation.paidAmount;
    }
  }
  return expectation;
}
