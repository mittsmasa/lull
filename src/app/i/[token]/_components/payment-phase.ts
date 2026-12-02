import type { GuestPaymentState } from "@/lib/invitation-view";

/** 決済から戻った直後に、受領の反映を待って再取得する回数の上限（約 1 分） */
export const POLL_MAX_COUNT = 20;

/** 決済画面を開く操作の状態。開いている途中と失敗は同時に起きない */
export type CheckoutStart =
  | { status: "ready" }
  | { status: "starting" }
  /** 決済画面を開けなかった（前の手続きが残っている等）。message は画面に出す理由 */
  | { status: "failed"; message: string };

/**
 * 招待状の「お支払い」欄の段階。
 * - idle: いまの支払い状態を出す。cancelled は決済画面で取り消して戻ってきたこと
 * - confirming / unconfirmed / completed: 決済画面から戻った直後（G3）
 */
export type PaymentPhase =
  | { kind: "idle"; cancelled: boolean; checkout: CheckoutStart }
  | { kind: "confirming" }
  | { kind: "unconfirmed" }
  | { kind: "completed" };

export type PaymentPhaseInput = {
  state: GuestPaymentState;
  /** URL の ?payment=。表示の出し分けにだけ使う（支払済みかは state で決める） */
  paymentQuery: "success" | "cancelled" | null;
  /** 戻った直後から再取得した回数 */
  pollCount: number;
  starting: boolean;
  error: string | null;
};

/**
 * お支払い欄の段階を決める。
 * 決済から戻った直後（success）は、DB に受領が載れば completed、
 * 再取得が上限に達するまでは confirming、達したら unconfirmed
 */
export function selectPaymentPhase(input: PaymentPhaseInput): PaymentPhase {
  if (input.paymentQuery === "success") {
    if (input.state.kind !== "due") return { kind: "completed" };
    return input.pollCount < POLL_MAX_COUNT
      ? { kind: "confirming" }
      : { kind: "unconfirmed" };
  }
  const checkout: CheckoutStart = input.starting
    ? { status: "starting" }
    : input.error
      ? { status: "failed", message: input.error }
      : { status: "ready" };
  return {
    kind: "idle",
    cancelled: input.paymentQuery === "cancelled",
    checkout,
  };
}
