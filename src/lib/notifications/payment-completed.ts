import "server-only";

import { eq } from "drizzle-orm";
import { db } from "@/db";
import { payments } from "@/db/schema";
import { getBaseUrl } from "@/lib/base-url";
import { buildPaymentCompletedMail } from "@/lib/emails/payment-completed";
import { MailerConfigError, sendMail } from "@/lib/mailer";
import { calcBilling, toPaymentRecord } from "@/lib/payment";

/**
 * 受領 1 回分の記録をゲストに知らせる。
 *
 * 呼び出しは `recordStripeCheckoutPayment` が `"recorded"` を返したときだけ。
 * 記録は payments.checkout_session_id の一意制約で 1 行しか入らないため、
 * webhook と招待状ページからの確認が同時に走っても `"recorded"` はちょうど
 * 1 回しか返らない。
 * 送信回数の制御はその一点に委ね、ここでは送信済みフラグを持たない。
 *
 * 通知は best-effort。招待が引けない等の失敗は入金記録そのものを巻き戻す理由に
 * ならないためログのみで握りつぶす（設定漏れを示す `MailerConfigError` は除く）
 */
export async function sendPaymentCompletedMail(
  paymentId: string,
): Promise<void> {
  try {
    const payment = await db.query.payments.findFirst({
      where: eq(payments.id, paymentId),
      with: {
        invitation: {
          with: { event: true, companions: true, payments: true },
        },
      },
    });

    if (!payment) {
      console.error(`[payment-completed-mail] payment ${paymentId} not found`);
      return;
    }
    const { invitation } = payment;
    if (!invitation.guestEmail) {
      console.warn(
        `[payment-completed-mail] invitation ${invitation.id} has no guest email, skipping`,
      );
      return;
    }

    // 受領の合計と一致する場合のみ本文に内訳が載る（判定は文面組み立て側）
    const billing = calcBilling(
      {
        attendanceFee: invitation.event.attendanceFee,
        afterPartyEnabled: invitation.event.afterPartyEnabled,
        afterPartyFee: invitation.event.afterPartyFee,
      },
      {
        status: invitation.status,
        companionCount: invitation.companions.length,
        afterPartyAttendance: invitation.afterPartyAttendance,
        afterPartyCompanionCount: invitation.companions.filter(
          (companion) => companion.afterPartyAttending,
        ).length,
      },
    );

    const mail = buildPaymentCompletedMail({
      eventName: invitation.event.name,
      guestName: invitation.guestName ?? "ゲスト",
      receivedAmount: payment.amount,
      paidAmount: toPaymentRecord(invitation.payments).paidAmount,
      paidMethod: payment.method,
      paidAt: payment.receivedAt,
      invitationUrl: `${getBaseUrl()}/i/${invitation.token}`,
      billing,
    });

    await sendMail({ to: invitation.guestEmail, ...mail });
  } catch (err) {
    console.error(
      `[payment-completed-mail] failed to send for payment ${paymentId}`,
      err,
    );
    // 設定漏れ系は監視で拾えるよう Next.js runtime に伝播させる
    // （回答メールと同じ扱い）
    if (err instanceof MailerConfigError) {
      throw err;
    }
  }
}
