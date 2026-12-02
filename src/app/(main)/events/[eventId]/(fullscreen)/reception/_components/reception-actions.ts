import type {
  BulkCheckInResult,
  CheckInResult,
  LookupResult,
  OnsiteCheckoutResult,
  PaymentResult,
  UndoCheckInResult,
} from "../_actions";

/**
 * 受付の画面が呼ぶ操作。本番はサーバー action（eventId を束ねたもの）、
 * Storybook では偽物を渡す。画面のコンポーネントは _actions.ts を import しない。
 * どの結果も ok で成否を分け、失敗は ReceptionError（code で文言を引く）
 */
export type ReceptionActions = {
  /** QR の token から招待を照会する */
  lookup: (token: string) => Promise<LookupResult>;
  /** 1 人の来場を記録する。すでに来場済みなら updated: false */
  checkIn: (
    invitationId: string,
    targetType: "guest" | "companion",
    targetId?: string,
  ) => Promise<CheckInResult>;
  /** 招待の未来場の全員をまとめて記録する */
  bulkCheckIn: (invitationId: string) => Promise<BulkCheckInResult>;
  /** 1 人の来場の記録を取り消す */
  undoCheckIn: (
    invitationId: string,
    targetType: "guest" | "companion",
    targetId?: string,
  ) => Promise<UndoCheckInResult>;
  /** 決済 QR 用の Checkout を作る */
  createCheckout: (invitationId: string) => Promise<OnsiteCheckoutResult>;
  /** 決済 QR を出している間、入金を確かめる */
  checkPayment: (invitationId: string) => Promise<PaymentResult>;
  /** 電子決済で受け取ったことにする（受付では取り消せない） */
  receivePayment: (invitationId: string) => Promise<PaymentResult>;
};
