import { describe, expect, it } from "vite-plus/test";
import type { EventStatus, InvitationStatus } from "@/db/schema";
import type { Receipt } from "@/lib/payment";
import {
  findReceivedAmount,
  type InvitationViewKind,
  selectInvitationView,
  summarizeGuestPayment,
} from "./invitation-view";

type Row = [
  EventStatus,
  InvitationStatus,
  /** 無効化 */ boolean,
  InvitationViewKind,
  /** 回答シートを開けるか */ boolean,
];

/** 受領 1 回分の一覧 */
const receiptsOf = (amount: number): Receipt[] => [
  {
    id: "r1",
    amount,
    method: "stripe",
    receivedAt: 1,
    checkoutSessionId: null,
  },
];

describe("selectInvitationView: 段階 × 回答 × 無効化", () => {
  // 残席あり（無制限）での組み合わせ表
  const table: Row[] = [
    ["draft", "pending", false, "preparing", false],
    ["draft", "accepted", false, "preparing", false],
    ["draft", "declined", false, "preparing", false],
    ["published", "pending", false, "before", true],
    ["published", "accepted", false, "accepted", true],
    ["published", "declined", false, "declined", true],
    ["ongoing", "pending", false, "before", true],
    ["ongoing", "accepted", false, "dayof", false],
    ["ongoing", "declined", false, "declined", false],
    ["finished", "pending", false, "expired", false],
    ["finished", "accepted", false, "memory", false],
    ["finished", "declined", false, "expired", false],
    // 無効化は段階より先に判定する（K4）
    ["draft", "pending", true, "invalid", false],
    ["published", "pending", true, "invalid", false],
    ["published", "declined", true, "invalid", false],
    ["ongoing", "pending", true, "invalid", false],
    ["finished", "pending", true, "invalid", false],
    ["finished", "declined", true, "invalid", false],
    // 無効化 × 出席は中身を出さない（K3）。終了後も思い出より無効が先
    ["draft", "accepted", true, "restricted", false],
    ["published", "accepted", true, "restricted", false],
    ["ongoing", "accepted", true, "restricted", false],
    ["finished", "accepted", true, "restricted", false],
  ];

  it.each(table)(
    "%s × %s × 無効化=%s → %s（回答シート %s）",
    (eventStatus, invitationStatus, isInvalidated, kind, canAnswer) => {
      expect(
        selectInvitationView({
          eventStatus,
          invitationStatus,
          isInvalidated,
          remainingSeats: null,
        }),
      ).toEqual({ kind, canAnswer });
    },
  );
});

describe("selectInvitationView: 残席", () => {
  it("未回答で残席 0 なら満席を出し、欠席の回答はできる", () => {
    expect(
      selectInvitationView({
        eventStatus: "published",
        invitationStatus: "pending",
        isInvalidated: false,
        remainingSeats: 0,
      }),
    ).toEqual({ kind: "full", canAnswer: true });
  });

  it("残席が 1 以上なら回答前の画面", () => {
    expect(
      selectInvitationView({
        eventStatus: "published",
        invitationStatus: "pending",
        isInvalidated: false,
        remainingSeats: 1,
      }).kind,
    ).toBe("before");
  });

  it("出席済みの人には満席を出さない（自分の席は確保済み）", () => {
    expect(
      selectInvitationView({
        eventStatus: "published",
        invitationStatus: "accepted",
        isInvalidated: false,
        remainingSeats: 0,
      }).kind,
    ).toBe("accepted");
  });

  it("無効化された招待は満席より無効が先", () => {
    expect(
      selectInvitationView({
        eventStatus: "published",
        invitationStatus: "pending",
        isInvalidated: true,
        remainingSeats: 0,
      }).kind,
    ).toBe("invalid");
  });
});

describe("summarizeGuestPayment", () => {
  it("請求も受領もなければ none", () => {
    expect(
      summarizeGuestPayment({
        billingTotal: 0,
        paidAmount: 0,
        receipts: [],
        stripeEnabled: true,
      }),
    ).toEqual({ kind: "none" });
  });

  it("未払いがあり Stripe が使えればカードで払える", () => {
    expect(
      summarizeGuestPayment({
        billingTotal: 6000,
        paidAmount: 3000,
        receipts: receiptsOf(3000),
        stripeEnabled: true,
      }),
    ).toEqual({
      kind: "due",
      due: 3000,
      billingTotal: 6000,
      paidAmount: 3000,
      receipts: receiptsOf(3000),
      online: true,
    });
  });

  it("未払いが 50 円未満なら当日受付で払う", () => {
    expect(
      summarizeGuestPayment({
        billingTotal: 1040,
        paidAmount: 1000,
        receipts: receiptsOf(1000),
        stripeEnabled: true,
      }),
    ).toMatchObject({ kind: "due", due: 40, online: false });
  });

  it("未払いがちょうど 50 円ならカードで払える", () => {
    expect(
      summarizeGuestPayment({
        billingTotal: 50,
        paidAmount: 0,
        receipts: [],
        stripeEnabled: true,
      }),
    ).toMatchObject({ kind: "due", due: 50, online: true });
  });

  it("Stripe が使えない環境では当日受付で払う", () => {
    expect(
      summarizeGuestPayment({
        billingTotal: 6000,
        paidAmount: 0,
        receipts: [],
        stripeEnabled: false,
      }),
    ).toMatchObject({ kind: "due", due: 6000, online: false });
  });

  it("請求額ちょうどを受け取っていれば paid", () => {
    expect(
      summarizeGuestPayment({
        billingTotal: 6000,
        paidAmount: 6000,
        receipts: receiptsOf(6000),
        stripeEnabled: true,
      }),
    ).toEqual({
      kind: "paid",
      billingTotal: 6000,
      paidAmount: 6000,
      receipts: receiptsOf(6000),
    });
  });

  it("欠席に変わって請求 0 円でも受領があれば refund", () => {
    expect(
      summarizeGuestPayment({
        billingTotal: 0,
        paidAmount: 3000,
        receipts: receiptsOf(3000),
        stripeEnabled: true,
      }),
    ).toEqual({
      kind: "refund",
      billingTotal: 0,
      paidAmount: 3000,
      receipts: receiptsOf(3000),
    });
  });
});

describe("findReceivedAmount", () => {
  const card: Receipt = {
    id: "card",
    amount: 3000,
    method: "stripe",
    receivedAt: 1,
    checkoutSessionId: "cs_card",
  };
  const desk: Receipt = {
    id: "desk",
    amount: 3000,
    method: "electronic",
    receivedAt: 2,
    checkoutSessionId: null,
  };

  it("session_id に一致する受領の額を返す", () => {
    expect(findReceivedAmount({ receipts: [card, desk] }, "cs_card")).toBe(
      3000,
    );
  });

  it("session_id がなければ額を出さない", () => {
    expect(findReceivedAmount({ receipts: [card] }, null)).toBeUndefined();
  });

  it("この招待の受領に一致しなければ額を出さない（取消済み・他の招待のセッション）", () => {
    // 取消済みの受領は toPaymentRecord で receipts から外れている
    expect(findReceivedAmount({ receipts: [desk] }, "cs_card")).toBeUndefined();
  });

  it("額が 0 の受領なら額を出さない", () => {
    expect(
      findReceivedAmount({ receipts: [{ ...card, amount: 0 }] }, "cs_card"),
    ).toBeUndefined();
  });
});
