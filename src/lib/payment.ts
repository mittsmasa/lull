import type {
  AfterPartyAttendance,
  InvitationStatus,
  PaidMethod,
} from "@/db/schema";

// ============================================================
// 請求額算出
// ============================================================

/**
 * イベント側の料金設定（events テーブルの該当カラム）
 */
export type FeeSettings = {
  attendanceFee: number;
  afterPartyEnabled: boolean;
  afterPartyFee: number;
};

/**
 * 招待側の回答状況（invitations + companions の該当カラム）
 */
export type BillingAnswer = {
  status: InvitationStatus;
  companionCount: number;
  afterPartyAttendance: AfterPartyAttendance | null;
  /** 懇親会に参加する同伴者の数 */
  afterPartyCompanionCount: number;
};

/**
 * 請求額の内訳。金額はすべて円の整数値。
 * JPY は Stripe のゼロ小数通貨のため、この値をそのまま unit_amount に渡す（100 倍しない）
 */
export type Billing = {
  attendanceFee: number;
  attendeeCount: number;
  attendanceSubtotal: number;
  afterPartyFee: number;
  afterPartyCount: number;
  afterPartySubtotal: number;
  total: number;
};

/**
 * 懇親会に参加する人数（本人 + 参加する同伴者）。請求・ホームの集計・最近の回答で同じ数を使う。
 * - 出席でなければ 0
 * - 懇親会が無効なら、回答が残っていても 0（後から無効にした場合も含む）
 * - 本人が参加でないとき、同伴者だけの参加はない（action 側でも強制するが二重に防ぐ）
 */
export function countAfterPartyHeads(
  settings: Pick<FeeSettings, "afterPartyEnabled">,
  answer: Pick<
    BillingAnswer,
    "status" | "afterPartyAttendance" | "afterPartyCompanionCount"
  >,
): number {
  if (answer.status !== "accepted" || !settings.afterPartyEnabled) return 0;
  return answer.afterPartyAttendance === "attending"
    ? 1 + answer.afterPartyCompanionCount
    : 0;
}

/**
 * 現在の設定と回答から請求額を算出する。
 * 請求額は保存せず、常にこの関数で動的に計算する（受領記録とは非対称）。
 *
 * 請求額 = 参加費 × 出席人数（本人 + 同伴者）
 *        + 懇親会費 × 懇親会参加人数（本人 + 参加する同伴者）
 */
export function calcBilling(
  settings: FeeSettings,
  answer: BillingAnswer,
): Billing {
  // 出席していなければ請求は発生しない（pending / declined）
  if (answer.status !== "accepted") {
    return {
      attendanceFee: settings.attendanceFee,
      attendeeCount: 0,
      attendanceSubtotal: 0,
      afterPartyFee: settings.afterPartyFee,
      afterPartyCount: 0,
      afterPartySubtotal: 0,
      total: 0,
    };
  }

  const attendeeCount = 1 + answer.companionCount;
  const attendanceSubtotal = settings.attendanceFee * attendeeCount;

  const afterPartyCount = countAfterPartyHeads(settings, answer);
  const afterPartySubtotal = settings.afterPartyFee * afterPartyCount;

  return {
    attendanceFee: settings.attendanceFee,
    attendeeCount,
    attendanceSubtotal,
    afterPartyFee: settings.afterPartyFee,
    afterPartyCount,
    afterPartySubtotal,
    total: attendanceSubtotal + afterPartySubtotal,
  };
}

// ============================================================
// オンライン決済の最低金額
// ============================================================

/**
 * Stripe Checkout (JPY) が受け付ける最低請求額。
 * 合計がこれ未満（1〜49 円）だと checkout.sessions.create が拒否される
 */
export const STRIPE_MIN_AMOUNT_JPY = 50;

/**
 * オンライン決済が有効なイベントで設定可能な料金か。
 * 0 円は無料（line_items から除外される）として許容し、
 * 1〜49 円は請求額が最低請求額を下回り得るため不可とする。
 * 料金は「料金 × 人数（適用時は 1 以上）」の和で請求されるため、
 * 各料金がこの条件を満たせば合計も必ず 0 円または 50 円以上になる
 */
export function isValidOnlineFee(fee: number): boolean {
  return fee === 0 || fee >= STRIPE_MIN_AMOUNT_JPY;
}

// ============================================================
// 支払い状態
// ============================================================

/** 受領 1 回分（取消されていない payments の行） */
export type Receipt = {
  id: string;
  amount: number;
  method: PaidMethod;
  receivedAt: number;
  /** Stripe の受領なら Checkout セッション ID */
  checkoutSessionId: string | null;
};

/** payments の行のうち、受領の集計に使う列 */
export type PaymentRow = Receipt & { voidedAt: number | null };

/**
 * 招待 1 件の受領。paidAmount は receipts の合計（受領なしは 0）
 */
export type PaymentRecord = {
  paidAmount: number;
  /** 受領の古い順 */
  receipts: Receipt[];
};

/**
 * payments の行から受領をまとめる。
 * 取消済み（主催者が解除した行・移行で作った冪等性キーの行）はここで除く。
 * 受領の合計・一覧はすべてこの関数を通す
 */
export function toPaymentRecord(rows: readonly PaymentRow[]): PaymentRecord {
  const receipts = rows
    .filter((row) => row.voidedAt === null)
    .map(({ id, amount, method, receivedAt, checkoutSessionId }) => ({
      id,
      amount,
      method,
      receivedAt,
      checkoutSessionId,
    }))
    .sort((a, b) => a.receivedAt - b.receivedAt);
  return {
    paidAmount: receipts.reduce((sum, receipt) => sum + receipt.amount, 0),
    receipts,
  };
}

/**
 * 受領額と現請求額の差額。
 * 正 = 不足（追加受領が必要）、負 = 過受領（返金対応が必要）、0 = 一致
 */
export function calcShortfall(
  record: Pick<PaymentRecord, "paidAmount">,
  billingTotal: number,
): number {
  return billingTotal - record.paidAmount;
}

/**
 * 未受領の請求額（差額決済で回収する額）。過受領時は 0 とする
 */
export function calcDue(
  record: Pick<PaymentRecord, "paidAmount">,
  billingTotal: number,
): number {
  return Math.max(0, calcShortfall(record, billingTotal));
}

/**
 * 未受領の残額があるか（請求額 > 受領額）。
 * 請求 0 円と過受領はいずれも false になる。
 * 一覧の未払い判定・セクション分割はすべてこの述語を通す
 */
export function isUnderpaid(
  record: Pick<PaymentRecord, "paidAmount">,
  billingTotal: number,
): boolean {
  return calcDue(record, billingTotal) > 0;
}

/**
 * ゲスト自身の回答変更で下回れない請求額。
 *
 * 増額方向（差額決済で解消できる）は許可し、減額方向は許可しない。
 * 減額は返金・キャンセル対応を伴うため、主催者への問い合わせ / 当日相談に倒す。
 * 現請求額と受領額の大きい方を下限にすることで、一部受領済み（差額あり）でも
 * 「今の請求額より安くなる変更」を防ぐ
 */
export function calcChangeFloor(
  record: Pick<PaymentRecord, "paidAmount">,
  currentBillingTotal: number,
): number {
  return Math.max(currentBillingTotal, record.paidAmount);
}

/** 減額方向の変更を断るときの案内文（サーバー・フォームで共有） */
export const BILLING_REDUCTION_BLOCKED_MESSAGE =
  "ご請求額が減る変更は、こちらの画面では承れません。恐れ入りますが招待者・主催者へお問い合わせいただくか、当日受付でご相談ください";

/** 入金記録があるか（取消されていない受領が 1 回以上ある） */
export function isPaid(record: Pick<PaymentRecord, "receipts">): boolean {
  return record.receipts.length > 0;
}

/** 全額受領済みか（受領額 ≥ 現請求額）。受付の受領ボタン非活性判定に使う */
export function isFullyPaid(
  record: PaymentRecord,
  billingTotal: number,
): boolean {
  return isPaid(record) && record.paidAmount >= billingTotal;
}

// ============================================================
// イベント全体の集計
// ============================================================

/** 集計対象の招待 1 件分（回答状況 + 受領記録） */
export type BillingSummaryInput = BillingAnswer &
  Pick<PaymentRecord, "paidAmount">;

export type BillingTotals = {
  /** 出席者への請求総額 */
  billingTotal: number;
  /** 出席者からの受領総額 */
  paidTotal: number;
};

/**
 * イベント全体の請求総額・受領総額を集計する。
 *
 * 母集団は accepted のみ。辞退者に入金記録が残る場合（返金対応待ち）は請求も受領も数えない。
 * 受領額を全件から集めると未返金分が受領を膨らませ、回収漏れを隠す方向に働くため。
 *
 * 合算値は概況把握の補助指標であることに注意。過受領と過小受領が別々の招待にあると
 * 相殺されて差がゼロに見える。個別の回収漏れ検知は一覧の未払いセクションが一次手段
 */
export function summarizeBilling(
  invitations: BillingSummaryInput[],
  settings: FeeSettings,
): BillingTotals {
  return invitations.reduce<BillingTotals>(
    (totals, invitation) => {
      if (invitation.status !== "accepted") return totals;
      return {
        billingTotal:
          totals.billingTotal + calcBilling(settings, invitation).total,
        paidTotal: totals.paidTotal + invitation.paidAmount,
      };
    },
    { billingTotal: 0, paidTotal: 0 },
  );
}

// ============================================================
// 返金待ちと、ホームに出すお金の集計
// ============================================================

/**
 * 返金待ちか（出席していないのに受領が残っている招待）。
 * 欠席への変更や、出席招待の無効化（status が declined になる）で起きる。
 * 返金は決済サービスの管理画面で行い、アプリでは入金記録の解除だけを行う
 */
export function isRefundPending(
  status: InvitationStatus,
  record: Pick<PaymentRecord, "paidAmount">,
): boolean {
  return status !== "accepted" && record.paidAmount > 0;
}

export type MoneySummary = BillingTotals & {
  /** 未受領の残額がある出席の組数（isUnderpaid） */
  unpaidCount: number;
  /** 未受領の残額の合計（当日、受付で受け取る額） */
  dueTotal: number;
  /** 返金待ちの組数（isRefundPending） */
  refundPendingCount: number;
  /** 返金待ちの受領額の合計 */
  refundPendingAmount: number;
};

/**
 * イベント全体のお金の集計（ホームの Money / Collect at desk / Refund pending）。
 * 請求・受領は summarizeBilling と同じく出席だけを数え、返金待ちは別の数で出す
 */
export function summarizeMoney(
  invitations: BillingSummaryInput[],
  settings: FeeSettings,
): MoneySummary {
  const totals = summarizeBilling(invitations, settings);
  let unpaidCount = 0;
  let dueTotal = 0;
  let refundPendingCount = 0;
  let refundPendingAmount = 0;
  for (const invitation of invitations) {
    if (invitation.status === "accepted") {
      const billingTotal = calcBilling(settings, invitation).total;
      if (isUnderpaid(invitation, billingTotal)) {
        unpaidCount += 1;
        dueTotal += calcDue(invitation, billingTotal);
      }
    } else if (isRefundPending(invitation.status, invitation)) {
      refundPendingCount += 1;
      refundPendingAmount += invitation.paidAmount;
    }
  }
  return {
    ...totals,
    unpaidCount,
    dueTotal,
    refundPendingCount,
    refundPendingAmount,
  };
}

export const PAID_METHOD_LABELS: Record<PaidMethod, string> = {
  stripe: "カード",
  cash: "現金",
  electronic: "受付で電子決済",
  manual: "振込など",
};
