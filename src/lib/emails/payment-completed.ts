import type { PaidMethod } from "@/db/schema";
import { formatEpochDatetime, formatYenJa } from "@/lib/format";
import { type Billing, PAID_METHOD_LABELS } from "@/lib/payment";

export type PaymentCompletedMailInput = {
  eventName: string;
  guestName: string;
  /** 今回受領した金額（payments の 1 行） */
  receivedAmount: number;
  /** 今回を含む受領の合計。差額決済で 2 回目以降なら receivedAmount より大きい */
  paidAmount: number;
  paidMethod: PaidMethod;
  /** 受領日時（epoch ミリ秒） */
  paidAt: number;
  invitationUrl: string;
  /**
   * 受領時点の請求内訳。受領の合計と一致する場合のみ本文に載せる。
   * 決済後に回答が変更されると現請求額は動くため、控えとして正しいのは受領額の方
   */
  billing?: Billing | null;
};

export type PaymentCompletedMail = {
  subject: string;
  text: string;
};

export function buildPaymentCompletedMail(
  input: PaymentCompletedMailInput,
): PaymentCompletedMail {
  const {
    eventName,
    guestName,
    receivedAmount,
    paidAmount,
    paidMethod,
    paidAt,
    invitationUrl,
    billing = null,
  } = input;

  // subject ヘッダのヘッダーインジェクション対策と、本文中の表示崩れ防止を
  // 兼ねて event 名から CR/LF/Tab を除去する
  const safeEventName = eventName.replace(/[\r\n\t]+/g, " ").trim();

  const subject = `[Lull]「${safeEventName}」のお支払いを承りました`;

  // 内訳は受領の合計と一致するときだけ。ズレたまま並べるとどちらが請求なのか
  // 読み手に判断させることになる
  const breakdownLines: string[] = [];
  if (billing && billing.total === paidAmount) {
    const rows: string[] = [];
    if (billing.attendanceSubtotal > 0) {
      rows.push(
        `- 参加費: ${formatYenJa(billing.attendanceFee)} × ${billing.attendeeCount}名 = ${formatYenJa(billing.attendanceSubtotal)}`,
      );
    }
    if (billing.afterPartySubtotal > 0) {
      rows.push(
        `- 懇親会費: ${formatYenJa(billing.afterPartyFee)} × ${billing.afterPartyCount}名 = ${formatYenJa(billing.afterPartySubtotal)}`,
      );
    }
    // 内訳が 1 行だけなら受領額の再掲にしかならないので出さない
    if (rows.length > 1) {
      breakdownLines.push("", "■ 内訳", ...rows);
    }
  }

  const text = [
    `${guestName} 様`,
    "",
    `「${safeEventName}」のお支払いを承りました。`,
    "",
    "■ お支払い",
    `- 受領額: ${formatYenJa(receivedAmount)}`,
    `- お支払い方法: ${PAID_METHOD_LABELS[paidMethod]}`,
    `- 受領日時: ${formatEpochDatetime(paidAt)}`,
    // 差額のお支払いでは、これまでの分を含めた合計も添える
    ...(paidAmount !== receivedAmount
      ? [`- 受領済みの合計: ${formatYenJa(paidAmount)}`]
      : []),
    ...breakdownLines,
    "",
    "■ 招待状",
    invitationUrl,
    "",
    "当日の受付は、招待状ページの QR コードで行います。",
    "",
    "— Lull",
  ].join("\n");

  return { subject, text };
}
