import type { EventStatus, InvitationStatus } from "@/db/schema";
import { STRIPE_MIN_AMOUNT_JPY } from "@/lib/payment";

/**
 * 招待状（/i/:token）でどの画面を出すかの判定。
 *
 * 表示の優先順（K4）: 無効化 → 下書き → 終了 → 回答。
 * 回答 action（respondToInvitation）の判定順（下書き → 終了 → 無効）は変えない。
 * 表示だけ無効を先に見て、無効化された招待で中身を出さないようにする（K3）
 */
export type InvitationViewKind =
  /** 公開中・開催中 × 未回答 */
  | "before"
  /** 公開中・開催中 × 未回答 × 残席 0 */
  | "full"
  /** 公開中 × 出席 */
  | "accepted"
  /** 公開中・開催中 × 欠席 */
  | "declined"
  /** 開催中 × 出席 */
  | "dayof"
  /** 終了 × 出席 */
  | "memory"
  /** 下書き */
  | "preparing"
  /** 終了 × 未回答・欠席 */
  | "expired"
  /** 無効化 × 未回答・欠席 */
  | "invalid"
  /** 無効化 × 出席（中身を出さない） */
  | "restricted";

export type InvitationViewInput = {
  eventStatus: EventStatus;
  invitationStatus: InvitationStatus;
  isInvalidated: boolean;
  /** 残席。座席が無制限なら null */
  remainingSeats: number | null;
};

/**
 * 表示する画面と、回答シート（?answer）を開けるか。
 * canAnswer は回答 action の受け付け条件と同じ（未回答は公開中・開催中、回答済みは公開中だけ）。
 * 欠席だけは同じ画面のまま、公開中は変更でき開催中はできないので boolean になる。
 * ほかの画面では kind から決まるので、型でリテラルに固定する
 */
export type InvitationView =
  | { kind: "before" | "full" | "accepted"; canAnswer: true }
  | { kind: "declined"; canAnswer: boolean }
  | {
      kind: Exclude<
        InvitationViewKind,
        "before" | "full" | "accepted" | "declined"
      >;
      canAnswer: false;
    };

/** 残席が 0 以下か。座席が無制限（null）なら満席にならない */
export function isSeatFull(remainingSeats: number | null): boolean {
  return remainingSeats !== null && remainingSeats <= 0;
}

export function selectInvitationView(
  input: InvitationViewInput,
): InvitationView {
  const { eventStatus, invitationStatus, isInvalidated, remainingSeats } =
    input;
  const closed = { canAnswer: false } as const;

  if (isInvalidated) {
    return invitationStatus === "accepted"
      ? { kind: "restricted", ...closed }
      : { kind: "invalid", ...closed };
  }
  if (eventStatus === "draft") return { kind: "preparing", ...closed };
  if (eventStatus === "finished") {
    return invitationStatus === "accepted"
      ? { kind: "memory", ...closed }
      : { kind: "expired", ...closed };
  }

  // ここから公開中・開催中
  if (invitationStatus === "pending") {
    return {
      kind: isSeatFull(remainingSeats) ? "full" : "before",
      canAnswer: true,
    };
  }
  const canChange = eventStatus === "published";
  if (invitationStatus === "declined") {
    return { kind: "declined", canAnswer: canChange };
  }
  return canChange
    ? { kind: "accepted", canAnswer: true }
    : { kind: "dayof", canAnswer: false };
}

/**
 * 招待状の「お支払い」欄の状態。
 * - none: 請求も受領もない
 * - due: 未払いがある。online はカードで払えるか（Stripe 有効かつ 50 円以上）
 * - paid: 請求額ちょうどを受け取った
 * - refund: 請求額より多く受け取っている（欠席に変わった、主催者が減らした等）
 */
export type GuestPaymentState =
  | { kind: "none" }
  | {
      kind: "due";
      due: number;
      billingTotal: number;
      paidAmount: number;
      online: boolean;
    }
  | { kind: "paid"; billingTotal: number; paidAmount: number }
  | { kind: "refund"; billingTotal: number; paidAmount: number };

export function summarizeGuestPayment(input: {
  billingTotal: number;
  paidAmount: number | null;
  stripeEnabled: boolean;
}): GuestPaymentState {
  const paidAmount = input.paidAmount ?? 0;
  const { billingTotal } = input;
  if (billingTotal === 0 && paidAmount === 0) return { kind: "none" };
  if (paidAmount > billingTotal) {
    return { kind: "refund", billingTotal, paidAmount };
  }
  const due = billingTotal - paidAmount;
  if (due === 0) return { kind: "paid", billingTotal, paidAmount };
  return {
    kind: "due",
    due,
    billingTotal,
    paidAmount,
    // Stripe は 50 円未満のセッションを作れない。少額は当日受付で受け取る
    online: input.stripeEnabled && due >= STRIPE_MIN_AMOUNT_JPY,
  };
}
