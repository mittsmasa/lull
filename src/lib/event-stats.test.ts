import { describe, expect, it } from "vite-plus/test";
import {
  type GuestRow,
  summarizeGuestRows,
  toBillingRows,
} from "./event-stats";

const fees = {
  attendanceFee: 3000,
  afterPartyEnabled: true,
  afterPartyFee: 5000,
};

function row(overrides: Partial<GuestRow> = {}): GuestRow {
  return {
    status: "accepted",
    invalidatedAt: null,
    checkedIn: false,
    afterPartyAttendance: null,
    payments: [],
    companions: [],
    ...overrides,
  };
}

/** 受領 1 回分の payments の行（取消されていない） */
const paymentRow = (amount: number) => ({
  id: `p-${amount}`,
  amount,
  method: "stripe" as const,
  receivedAt: 1,
  checkoutSessionId: null,
  voidedAt: null,
});

const companion = (checkedIn: boolean, afterPartyAttending = false) => ({
  checkedIn,
  afterPartyAttending,
});

describe("toBillingRows", () => {
  it("出席で無効化された招待だけを外す", () => {
    const rows = toBillingRows([
      row(),
      row({ invalidatedAt: 1 }),
      row({
        status: "declined",
        invalidatedAt: 1,
        payments: [paymentRow(3000)],
      }),
    ]);
    expect(rows.map((r) => r.status)).toEqual(["accepted", "declined"]);
  });

  it("同伴者の数と懇親会に参加する同伴者の数を数える", () => {
    const [r] = toBillingRows([
      row({ companions: [companion(false, true), companion(false, false)] }),
    ]);
    expect(r).toMatchObject({ companionCount: 2, afterPartyCompanionCount: 1 });
  });
});

describe("summarizeGuestRows", () => {
  describe("懇親会の人数", () => {
    it("出席して参加する本人と、参加する同伴者を数える", () => {
      const { afterPartyAttendees } = summarizeGuestRows(
        [
          row({
            afterPartyAttendance: "attending",
            companions: [companion(false, true), companion(false, false)],
          }),
          row({ afterPartyAttendance: "declined" }),
        ],
        fees,
      );
      expect(afterPartyAttendees).toBe(2);
    });

    it("懇親会を無効にしたら、回答が残っていても 0 で、懇親会費も請求しない", () => {
      const { afterPartyAttendees, money } = summarizeGuestRows(
        [
          row({
            afterPartyAttendance: "attending",
            companions: [companion(false, true)],
          }),
        ],
        { ...fees, afterPartyEnabled: false },
      );
      expect(afterPartyAttendees).toBe(0);
      // 参加費 3000 × 2 名だけ
      expect(money.billingTotal).toBe(6000);
    });

    it("欠席・無効化された出席は数えない", () => {
      const { afterPartyAttendees } = summarizeGuestRows(
        [
          row({ status: "declined", afterPartyAttendance: "attending" }),
          row({ invalidatedAt: 1, afterPartyAttendance: "attending" }),
        ],
        fees,
      );
      expect(afterPartyAttendees).toBe(0);
    });
  });

  describe("来場していない組", () => {
    it("本人は来場して同伴者がまだの組を数える", () => {
      const { notArrivedGroupCount } = summarizeGuestRows(
        [row({ checkedIn: true, companions: [companion(false)] })],
        fees,
      );
      expect(notArrivedGroupCount).toBe(1);
    });

    it("全員が来場した組と、欠席・無効化された組は数えない", () => {
      const { notArrivedGroupCount } = summarizeGuestRows(
        [
          row({ checkedIn: true, companions: [companion(true)] }),
          row({ status: "declined" }),
          row({ invalidatedAt: 1 }),
          row({ checkedIn: false }),
        ],
        fees,
      );
      expect(notArrivedGroupCount).toBe(1);
    });
  });

  it("欠席に残った受領は返金待ち、出席の未払いは当日の受け取りに数える", () => {
    const { money } = summarizeGuestRows(
      [row({ status: "declined", payments: [paymentRow(3000)] }), row()],
      fees,
    );
    expect(money).toMatchObject({
      refundPendingCount: 1,
      refundPendingAmount: 3000,
      unpaidCount: 1,
      dueTotal: 3000,
    });
  });
});
