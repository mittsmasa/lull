import { describe, expect, it } from "vite-plus/test";
import type { GuestPaymentState } from "@/lib/invitation-view";
import { POLL_MAX_COUNT, selectPaymentPhase } from "./payment-phase";

const due: GuestPaymentState = {
  kind: "due",
  due: 6000,
  billingTotal: 6000,
  paidAmount: 0,
  receipts: [],
  online: true,
};
const paid: GuestPaymentState = {
  kind: "paid",
  billingTotal: 6000,
  paidAmount: 6000,
  receipts: [
    {
      id: "r1",
      amount: 6000,
      method: "stripe",
      receivedAt: 1,
      checkoutSessionId: "cs_1",
    },
  ],
};
const base = {
  state: due,
  paymentQuery: null,
  pollCount: 0,
  starting: false,
  error: null,
} as const;

describe("selectPaymentPhase", () => {
  describe("決済から戻った直後（success）", () => {
    it("受領が DB に載っていれば completed", () => {
      expect(
        selectPaymentPhase({ ...base, state: paid, paymentQuery: "success" }),
      ).toEqual({ kind: "completed" });
    });

    it("未払いのまま上限前なら confirming", () => {
      expect(
        selectPaymentPhase({
          ...base,
          paymentQuery: "success",
          pollCount: POLL_MAX_COUNT - 1,
        }),
      ).toEqual({ kind: "confirming" });
    });

    it("再取得が上限に達しても未払いなら unconfirmed", () => {
      expect(
        selectPaymentPhase({
          ...base,
          paymentQuery: "success",
          pollCount: POLL_MAX_COUNT,
        }),
      ).toEqual({ kind: "unconfirmed" });
    });

    it("上限に達したあとで受領が載れば completed", () => {
      expect(
        selectPaymentPhase({
          ...base,
          state: paid,
          paymentQuery: "success",
          pollCount: POLL_MAX_COUNT,
        }),
      ).toEqual({ kind: "completed" });
    });
  });

  describe("それ以外（idle）", () => {
    it("クエリが無ければ取り消し表示なし・決済画面を開ける", () => {
      expect(selectPaymentPhase(base)).toEqual({
        kind: "idle",
        cancelled: false,
        checkout: { status: "ready" },
      });
    });

    it("取り消して戻ったら cancelled", () => {
      expect(
        selectPaymentPhase({ ...base, paymentQuery: "cancelled" }),
      ).toMatchObject({ kind: "idle", cancelled: true });
    });

    it("決済画面を開いている途中は starting", () => {
      expect(selectPaymentPhase({ ...base, starting: true })).toMatchObject({
        checkout: { status: "starting" },
      });
    });

    it("開けなかったら理由を持って failed", () => {
      expect(
        selectPaymentPhase({ ...base, error: "前の手続きが残っています" }),
      ).toMatchObject({
        checkout: { status: "failed", message: "前の手続きが残っています" },
      });
    });

    it("取り消し後に開き直している途中は、取り消しと starting が両方立つ", () => {
      expect(
        selectPaymentPhase({
          ...base,
          paymentQuery: "cancelled",
          starting: true,
        }),
      ).toEqual({
        kind: "idle",
        cancelled: true,
        checkout: { status: "starting" },
      });
    });
  });
});
