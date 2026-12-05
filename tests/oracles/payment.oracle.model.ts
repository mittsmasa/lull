// payment.oracle.test.ts のモデル。本番コード（src/）を import しない。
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
function billing(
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
