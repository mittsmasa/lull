import { describe, expect, it } from "vite-plus/test";
import {
  type BillingSummaryInput,
  calcBilling,
  calcChangeFloor,
  calcDue,
  calcShortfall,
  countAfterPartyHeads,
  isFullyPaid,
  isPaid,
  isRefundPending,
  isUnderpaid,
  type PaymentRecord,
  type PaymentRow,
  summarizeBilling,
  summarizeMoney,
  toPaymentRecord,
} from "./payment";

const settings = {
  attendanceFee: 500,
  afterPartyEnabled: true,
  afterPartyFee: 1000,
};

describe("countAfterPartyHeads", () => {
  const on = { afterPartyEnabled: true };
  it("出席して参加する本人と、参加する同伴者を数える", () => {
    expect(
      countAfterPartyHeads(on, {
        status: "accepted",
        afterPartyAttendance: "attending",
        afterPartyCompanionCount: 2,
      }),
    ).toBe(3);
  });

  it("本人が不参加なら同伴者だけの参加は数えない", () => {
    expect(
      countAfterPartyHeads(on, {
        status: "accepted",
        afterPartyAttendance: "declined",
        afterPartyCompanionCount: 1,
      }),
    ).toBe(0);
  });
});

describe("calcBilling", () => {
  it("参加費 + 懇親会費: 本人 + 同伴者 1、全員懇親会参加 → 500×2 + 1000×2 = 3000", () => {
    const billing = calcBilling(settings, {
      status: "accepted",
      companionCount: 1,
      afterPartyAttendance: "attending",
      afterPartyCompanionCount: 1,
    });
    expect(billing).toEqual({
      attendanceFee: 500,
      attendeeCount: 2,
      attendanceSubtotal: 1000,
      afterPartyFee: 1000,
      afterPartyCount: 2,
      afterPartySubtotal: 2000,
      total: 3000,
    });
  });

  it("欠席なら請求 0", () => {
    const billing = calcBilling(settings, {
      status: "declined",
      companionCount: 2,
      afterPartyAttendance: "attending",
      afterPartyCompanionCount: 2,
    });
    expect(billing.total).toBe(0);
  });
});

describe("支払い状態", () => {
  const unpaid: PaymentRecord = { paidAmount: 0, receipts: [] };
  const paid3000: PaymentRecord = {
    paidAmount: 3000,
    receipts: [
      {
        id: "p1",
        amount: 3000,
        method: "stripe",
        receivedAt: 1000,
        checkoutSessionId: "cs_1",
      },
    ],
  };

  it("isPaid は取消されていない受領があるかで判定", () => {
    expect(isPaid(unpaid)).toBe(false);
    expect(isPaid(paid3000)).toBe(true);
  });

  it("isFullyPaid: 受領額が現請求額に届けば true", () => {
    expect(isFullyPaid(paid3000, 3000)).toBe(true);
  });

  it("isFullyPaid: 受領が無ければ請求 0 円でも false", () => {
    expect(isFullyPaid(unpaid, 0)).toBe(false);
  });

  it("calcShortfall: 正 = 不足、負 = 過受領", () => {
    expect(calcShortfall(paid3000, 4500)).toBe(1500);
    expect(calcShortfall(paid3000, 2000)).toBe(-1000);
    expect(calcShortfall(paid3000, 3000)).toBe(0);
  });

  it("calcDue: 差額決済で回収する額。過受領は 0", () => {
    expect(calcDue(paid3000, 4500)).toBe(1500);
    expect(calcDue(paid3000, 2000)).toBe(0);
  });

  it("isUnderpaid: 一部受領で差額があれば true", () => {
    expect(isUnderpaid(paid3000, 4500)).toBe(true);
  });

  it("isUnderpaid: 過受領は返金対応であって未払いではない", () => {
    expect(isUnderpaid(paid3000, 2000)).toBe(false);
  });

  it("calcChangeFloor: 一部受領済みなら現請求額が下限", () => {
    expect(calcChangeFloor(paid3000, 4500)).toBe(4500);
  });

  it("calcChangeFloor: 過受領なら受領額が下限（これ以上返金額を増やさない）", () => {
    expect(calcChangeFloor(paid3000, 2000)).toBe(3000);
  });
});

describe("summarizeBilling", () => {
  const attendee = (
    override: Partial<BillingSummaryInput> = {},
  ): BillingSummaryInput => ({
    status: "accepted",
    companionCount: 0,
    afterPartyAttendance: "declined",
    afterPartyCompanionCount: 0,
    paidAmount: 0,
    ...override,
  });

  it("accepted のみ集計し、辞退者に残る入金記録は含めない", () => {
    const totals = summarizeBilling(
      [
        attendee({ paidAmount: 500 }),
        attendee(),
        // 辞退後も返金対応待ちで入金記録が残るケース
        attendee({
          status: "declined",
          paidAmount: 3000,
        }),
        attendee({ status: "pending" }),
      ],
      settings,
    );
    expect(totals).toEqual({ billingTotal: 1000, paidTotal: 500 });
  });

  it("過受領と過小受領が相殺され、合算差分がゼロになることがある", () => {
    const totals = summarizeBilling(
      [
        attendee({
          afterPartyAttendance: "attending",
          paidAmount: 2500,
        }),
        attendee({
          afterPartyAttendance: "attending",
          paidAmount: 500,
        }),
      ],
      settings,
    );
    // 個別には +1000 / -1000 で両方要対応だが、合算では差が消える。
    // この限界があるため、個別検知は一覧の未払いセクションが担う
    expect(totals).toEqual({ billingTotal: 3000, paidTotal: 3000 });
    expect(totals.billingTotal - totals.paidTotal).toBe(0);
  });
});

describe("isRefundPending", () => {
  it("欠席で受領が残っていれば返金待ち", () => {
    expect(isRefundPending("declined", { paidAmount: 1000 })).toBe(true);
  });

  it("出席は返金待ちにしない（過受領は一覧の差額で扱う）", () => {
    expect(isRefundPending("accepted", { paidAmount: 9000 })).toBe(false);
  });
});

describe("summarizeMoney", () => {
  const row = (
    override: Partial<BillingSummaryInput> = {},
  ): BillingSummaryInput => ({
    status: "accepted",
    companionCount: 0,
    afterPartyAttendance: "declined",
    afterPartyCompanionCount: 0,
    paidAmount: 0,
    ...override,
  });

  it("未払いの組数と残額、返金待ちの組数と額を出す", () => {
    const money = summarizeMoney(
      [
        // 請求 500 + 1000 = 1500、全額受領
        row({
          afterPartyAttendance: "attending",
          paidAmount: 1500,
        }),
        // 請求 500 × 2 = 1000、300 受領 → 残 700
        row({
          companionCount: 1,
          paidAmount: 300,
        }),
        // 請求 500、未受領 → 残 500
        row(),
        // 欠席で 1000 が残る → 返金待ち
        row({
          status: "declined",
          paidAmount: 1000,
        }),
        // 未回答（請求なし・受領なし）は何にも数えない
        row({ status: "pending" }),
      ],
      settings,
    );

    expect(money).toEqual({
      billingTotal: 3000,
      paidTotal: 1800,
      unpaidCount: 2,
      dueTotal: 1200,
      refundPendingCount: 1,
      refundPendingAmount: 1000,
    });
  });
});

describe("toPaymentRecord", () => {
  const row = (override: Partial<PaymentRow>): PaymentRow => ({
    id: "p",
    amount: 0,
    method: "stripe",
    receivedAt: 0,
    checkoutSessionId: null,
    voidedAt: null,
    ...override,
  });

  it("取消済みの行は合計にも一覧にも入れない", () => {
    const record = toPaymentRecord([
      row({ id: "card", amount: 3000, receivedAt: 100 }),
      row({ id: "voided", amount: 2000, receivedAt: 200, voidedAt: 300 }),
    ]);
    expect(record.paidAmount).toBe(3000);
    expect(record.receipts.map((r) => r.id)).toEqual(["card"]);
  });

  it("受領を古い順に並べ、合計する", () => {
    const record = toPaymentRecord([
      row({ id: "desk", amount: 3000, method: "electronic", receivedAt: 200 }),
      row({
        id: "card",
        amount: 3000,
        receivedAt: 100,
        checkoutSessionId: "cs_1",
      }),
    ]);
    expect(record).toEqual({
      paidAmount: 6000,
      receipts: [
        {
          id: "card",
          amount: 3000,
          method: "stripe",
          receivedAt: 100,
          checkoutSessionId: "cs_1",
        },
        {
          id: "desk",
          amount: 3000,
          method: "electronic",
          receivedAt: 200,
          checkoutSessionId: null,
        },
      ],
    });
  });
});
