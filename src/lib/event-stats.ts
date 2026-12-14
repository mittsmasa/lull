import type { AfterPartyAttendance, InvitationStatus } from "@/db/schema";
import { isInvalidated } from "./invitation-admin";
import {
  type BillingSummaryInput,
  countAfterPartyHeads,
  type FeeSettings,
  type MoneySummary,
  type PaymentRow,
  summarizeMoney,
  toPaymentRecord,
} from "./payment";

/** getEventStats が招待ごとに読む行（招待 + 同伴者） */
export type GuestRow = {
  status: InvitationStatus;
  invalidatedAt: number | null;
  checkedIn: boolean;
  afterPartyAttendance: AfterPartyAttendance | null;
  /** 取消済みを含む受領の行（集計は toPaymentRecord を通す） */
  payments: PaymentRow[];
  companions: { checkedIn: boolean; afterPartyAttending: boolean }[];
};

export type GuestSummary = {
  /** 懇親会に参加する人数（countAfterPartyHeads の合計） */
  afterPartyAttendees: number;
  /** 本人か同伴者のだれかがまだ来場していない出席の組数 */
  notArrivedGroupCount: number;
  money: MoneySummary;
};

/**
 * 出席で、無効化されていない招待か。出席人数・来場・懇親会はこの招待の本人 + 同伴者を数える。
 * 一覧カード（getEventsByUserId の cardFigures）と getEventStats の SQL、座席の
 * getConsumedSeats、受付の getCheckInSummary と getReceptionRoster
 * （queries/invitations.ts の attending）も同じ条件
 * （status = 'accepted' AND invalidated_at IS NULL）で選ぶ
 */
function isActiveAttendance(row: GuestRow): boolean {
  return row.status === "accepted" && !isInvalidated(row);
}

/**
 * お金の集計に渡す行。出席で無効化されたものだけ外す。
 * 欠席・未回答は、無効化されていても受領が残れば返金待ちに数えるため残す
 */
export function toBillingRows(rows: GuestRow[]): BillingSummaryInput[] {
  return rows
    .filter((r) => !(r.status === "accepted" && isInvalidated(r)))
    .map((r) => ({
      status: r.status,
      companionCount: r.companions.length,
      afterPartyAttendance: r.afterPartyAttendance,
      afterPartyCompanionCount: r.companions.filter(
        (c) => c.afterPartyAttending,
      ).length,
      ...toPaymentRecord(r.payments),
    }));
}

/** 招待ごとの行から、ホームの懇親会・来場待ち・お金の数を出す */
export function summarizeGuestRows(
  rows: GuestRow[],
  fees: FeeSettings,
): GuestSummary {
  const billingRows = toBillingRows(rows);
  const afterPartyAttendees = billingRows.reduce(
    (sum, r) => sum + countAfterPartyHeads(fees, r),
    0,
  );
  const notArrivedGroupCount = rows.filter(
    (r) =>
      isActiveAttendance(r) &&
      (!r.checkedIn || r.companions.some((c) => !c.checkedIn)),
  ).length;
  return {
    afterPartyAttendees,
    notArrivedGroupCount,
    money: summarizeMoney(billingRows, fees),
  };
}
