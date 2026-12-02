import type { CheckInSummary } from "@/lib/queries/invitations";
import type {
  BulkCheckInResult,
  LookupPayment,
  LookupResult,
  OnsiteCheckoutResult,
  ReceptionError,
} from "../_actions";

/**
 * 受付の画面が呼ぶ操作。本番はサーバー action（eventId を束ねたもの）、
 * Storybook では偽物を渡す。画面のコンポーネントは _actions.ts を import しない
 */
export type ReceptionActions = {
  lookup: (token: string) => Promise<LookupResult>;
  checkIn: (
    invitationId: string,
    targetType: "guest" | "companion",
    targetId?: string,
  ) => Promise<
    ReceptionError | { summary: CheckInSummary; checkedInAt: number }
  >;
  bulkCheckIn: (invitationId: string) => Promise<BulkCheckInResult>;
  undo: (
    invitationId: string,
    targetType: "guest" | "companion",
    targetId?: string,
  ) => Promise<ReceptionError | { summary: CheckInSummary }>;
  createCheckout: (invitationId: string) => Promise<OnsiteCheckoutResult>;
  paymentStatus: (
    invitationId: string,
  ) => Promise<{ error: string } | { payment: LookupPayment }>;
  recordPayment: (
    invitationId: string,
  ) => Promise<{ error: string } | { payment: LookupPayment }>;
};
