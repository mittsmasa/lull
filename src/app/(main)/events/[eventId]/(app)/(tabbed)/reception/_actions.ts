"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import {
  companions,
  eventMembers,
  events,
  type InvitationStatus,
  invitations,
  type PaidMethod,
  type PaymentMethod,
} from "@/db/schema";
import { canCheckIn, canReceivePayment } from "@/lib/event-status";
import { type Billing, calcBilling } from "@/lib/payment";
import {
  type CheckInSummary,
  getCheckInSummary,
  resolveInviterDisplayName,
} from "@/lib/queries/invitations";
import { requireSession } from "@/lib/session";
import {
  createInvitationCheckoutSession,
  syncCheckoutPayment,
} from "@/lib/stripe-checkout";
import { isCheckoutSessionSettled } from "@/lib/stripe-payment";

export type LookupPayment = {
  /** 現在の設定・回答から算出した請求内訳 */
  billing: Billing;
  paymentMethod: "prepaid" | "onsite" | null;
  paidAt: number | null;
  paidMethod: PaidMethod | null;
  paidAmount: number | null;
};

export type LookupInvitation = {
  id: string;
  guestName: string | null;
  guestEmail: string | null;
  /** 招待した出演者の表示名（発行時点のスナップショット） */
  inviterDisplayName: string;
  checkedIn: boolean;
  checkedInAt: number | null;
  afterPartyAttendance: "attending" | "declined" | null;
  afterPartyCount: number;
  payment: LookupPayment;
  companions: {
    id: string;
    name: string;
    checkedIn: boolean;
    checkedInAt: number | null;
  }[];
};

export type LookupResult = { error: string } | { invitation: LookupInvitation };

/** QR コード読み取り後、トークンから招待情報を検索 */
export async function lookupInvitationByToken(
  eventId: string,
  token: string,
): Promise<LookupResult> {
  const session = await requireSession();

  // メンバー権限チェック
  const member = await db.query.eventMembers.findFirst({
    where: and(
      eq(eventMembers.eventId, eventId),
      eq(eventMembers.userId, session.user.id),
    ),
  });
  if (!member) return { error: "権限がありません" };

  // イベントステータスチェック（開催中 / 終了後）
  const event = await db.query.events.findFirst({
    where: eq(events.id, eventId),
  });
  if (!event || !canCheckIn(event.status)) {
    return { error: "チェックインはイベントの開催を開始してから利用できます" };
  }

  // トークンで招待を検索
  const invitation = await db.query.invitations.findFirst({
    where: eq(invitations.token, token),
    with: {
      member: { columns: { displayName: true } },
      companions: {
        columns: {
          id: true,
          name: true,
          checkedIn: true,
          checkedInAt: true,
          afterPartyAttending: true,
        },
      },
    },
  });

  if (!invitation) return { error: "無効な QR コードです" };

  // 別イベントのQRコードチェック
  if (invitation.eventId !== eventId) {
    return { error: "この QR コードは別のイベントのものです" };
  }

  // 無効化チェック
  if (invitation.invalidatedAt) {
    return { error: "この招待は無効化されています" };
  }

  // ステータスチェック
  if (invitation.status === "pending") {
    return { error: "この招待はまだ出欠回答されていません" };
  }
  if (invitation.status === "declined") {
    return { error: "この招待は辞退されています" };
  }

  // 請求額は常に現在の設定・回答から算出
  const afterPartyCompanionCount = invitation.companions.filter(
    (c) => c.afterPartyAttending,
  ).length;
  const billing = calcBilling(
    {
      attendanceFee: event.attendanceFee,
      afterPartyEnabled: event.afterPartyEnabled,
      afterPartyFee: event.afterPartyFee,
    },
    {
      status: invitation.status,
      companionCount: invitation.companions.length,
      afterPartyAttendance: invitation.afterPartyAttendance,
      afterPartyCompanionCount,
    },
  );

  // accepted → 招待情報を返す
  return {
    invitation: {
      id: invitation.id,
      guestName: invitation.guestName,
      guestEmail: invitation.guestEmail,
      inviterDisplayName: resolveInviterDisplayName(
        invitation.member,
        invitation.inviterDisplayName,
      ),
      checkedIn: invitation.checkedIn,
      checkedInAt: invitation.checkedInAt,
      afterPartyAttendance: invitation.afterPartyAttendance,
      afterPartyCount:
        invitation.afterPartyAttendance === "attending"
          ? 1 + afterPartyCompanionCount
          : 0,
      payment: {
        billing,
        paymentMethod: invitation.paymentMethod,
        paidAt: invitation.paidAt,
        paidMethod: invitation.paidMethod,
        paidAmount: invitation.paidAmount,
      },
      companions: invitation.companions.map((c) => ({
        id: c.id,
        name: c.name,
        checkedIn: c.checkedIn,
        checkedInAt: c.checkedInAt,
      })),
    },
  };
}

/** 決済系 action が招待から参照するフィールド */
type PayableInvitation = {
  invitation: {
    id: string;
    token: string;
    status: InvitationStatus;
    paymentMethod: PaymentMethod | null;
    paidAt: number | null;
    paidMethod: PaidMethod | null;
    paidAmount: number | null;
    stripeCheckoutSessionId: string | null;
    settledCheckoutSessionIds: string | null;
  };
  billing: Billing;
};

/**
 * 受付の決済系 action が共通で行う検証。
 * member 権限（主催者 or 出演者）→ 開催中 → 招待の有効性の順に確認する
 */
async function loadPayableInvitation(
  eventId: string,
  invitationId: string,
): Promise<{ error: string } | PayableInvitation> {
  const session = await requireSession();

  const member = await db.query.eventMembers.findFirst({
    where: and(
      eq(eventMembers.eventId, eventId),
      eq(eventMembers.userId, session.user.id),
    ),
  });
  if (!member) return { error: "権限がありません" };

  const event = await db.query.events.findFirst({
    where: eq(events.id, eventId),
  });
  if (!event || !canReceivePayment(event.status)) {
    return { error: "会費の受領は開催中のイベントでのみ記録できます" };
  }

  const invitation = await db.query.invitations.findFirst({
    where: and(
      eq(invitations.id, invitationId),
      eq(invitations.eventId, eventId),
    ),
    with: { companions: { columns: { afterPartyAttending: true } } },
  });
  if (!invitation) return { error: "招待が見つかりません" };
  if (invitation.invalidatedAt) {
    return { error: "この招待は無効化されています" };
  }

  // 請求額は常に現在の設定・回答から算出（保存値を信用しない）
  const billing = calcBilling(
    {
      attendanceFee: event.attendanceFee,
      afterPartyEnabled: event.afterPartyEnabled,
      afterPartyFee: event.afterPartyFee,
    },
    {
      status: invitation.status,
      companionCount: invitation.companions.length,
      afterPartyAttendance: invitation.afterPartyAttendance,
      afterPartyCompanionCount: invitation.companions.filter(
        (c) => c.afterPartyAttending,
      ).length,
    },
  );

  return { invitation, billing };
}

/**
 * 当日の会費受領を記録する。
 *
 * 記録できる手段は電子決済のみ — 現金は取り扱わない。会費は招待状からの
 * オンライン決済（受付が提示する決済 QR を含む）で回収し、この action は
 * Stripe が使えない場合のフォールバックとして残している。
 * 取消は招待管理画面の「入金済み解除」のみ。
 */
export async function recordOnsitePayment(
  eventId: string,
  invitationId: string,
): Promise<{ error: string } | { payment: LookupPayment }> {
  const loaded = await loadPayableInvitation(eventId, invitationId);
  if ("error" in loaded) return loaded;
  const { invitation, billing } = loaded;

  if (billing.total <= 0) {
    return { error: "受領する金額がありません" };
  }
  // 全額受領済み（受領額 ≥ 現請求額）なら二重受領を防ぐ。
  // 受領額 < 現請求額（差額あり）の場合は受領を許可する
  if (
    invitation.paidAt !== null &&
    (invitation.paidAmount ?? 0) >= billing.total
  ) {
    return { error: "すでに全額受領済みです" };
  }

  // 受領額を現請求額に更新。既存の paid_method が "stripe" の場合は
  // 上書きしない（一部 Stripe 決済済みという内訳を記録に残す）。
  // stripe_checkout_session_id は常に監査用に保持する
  const paidMethod: PaidMethod =
    invitation.paidMethod === "stripe" ? "stripe" : "electronic";
  await db
    .update(invitations)
    .set({
      paidAt: Date.now(),
      paidMethod,
      paidAmount: billing.total,
    })
    .where(
      and(eq(invitations.id, invitationId), eq(invitations.eventId, eventId)),
    );

  revalidatePath(`/events/${eventId}/reception`);
  revalidatePath(`/events/${eventId}/invitations`);
  revalidatePath(`/i/${invitation.token}`);

  const updated = await db.query.invitations.findFirst({
    where: eq(invitations.id, invitationId),
  });
  return {
    payment: {
      billing,
      paymentMethod: updated?.paymentMethod ?? invitation.paymentMethod,
      paidAt: updated?.paidAt ?? null,
      paidMethod: updated?.paidMethod ?? null,
      paidAmount: updated?.paidAmount ?? null,
    },
  };
}

// ============================================================
// 決済 QR（受付が提示し、ゲストのスマートフォンで読み取ってもらう）
// ============================================================

export type OnsiteCheckoutResult =
  | { url: string }
  /** すでに支払い済みだった（入金記録を反映済み） */
  | { paid: true; payment: LookupPayment }
  | { error: string };

/**
 * 受付で提示する決済 QR 用の Checkout セッションを生成する。
 * QR には返された URL をそのまま埋め、ゲストは読み取った時点で決済画面に着く。
 */
export async function createOnsiteCheckoutSession(
  eventId: string,
  invitationId: string,
): Promise<OnsiteCheckoutResult> {
  const loaded = await loadPayableInvitation(eventId, invitationId);
  if ("error" in loaded) return loaded;
  const { invitation, billing } = loaded;

  if (invitation.status !== "accepted") {
    return { error: "出席が確定していない招待では決済できません" };
  }

  const result = await createInvitationCheckoutSession(invitation.token);

  if ("paid" in result) {
    revalidatePath(`/events/${eventId}/reception`);
    revalidatePath(`/events/${eventId}/invitations`);
    revalidatePath(`/i/${invitation.token}`);
    const updated = await db.query.invitations.findFirst({
      where: eq(invitations.id, invitationId),
    });
    return {
      paid: true,
      payment: {
        billing,
        paymentMethod: updated?.paymentMethod ?? invitation.paymentMethod,
        paidAt: updated?.paidAt ?? null,
        paidMethod: updated?.paidMethod ?? null,
        paidAmount: updated?.paidAmount ?? null,
      },
    };
  }

  return result;
}

/**
 * 決済 QR を提示している間の入金確認。
 *
 * webhook を待たず、保存済みの Checkout セッションを Stripe に直接問い合わせて
 * 入金を記録する。当日 webhook が遅延・不達でも受付の画面だけで完結させる。
 */
export async function getInvitationPaymentStatus(
  eventId: string,
  invitationId: string,
): Promise<{ error: string } | { payment: LookupPayment }> {
  const loaded = await loadPayableInvitation(eventId, invitationId);
  if ("error" in loaded) return loaded;
  const { invitation, billing } = loaded;

  // 「支払済みか」ではなく「保存中のセッションを記録済みか」で判定する
  // （差額決済では受領記録がある状態で次のセッションを提示している）
  if (
    invitation.stripeCheckoutSessionId &&
    !isCheckoutSessionSettled(
      invitation.settledCheckoutSessionIds,
      invitation.stripeCheckoutSessionId,
    )
  ) {
    const paid = await syncCheckoutPayment(
      invitation.id,
      invitation.stripeCheckoutSessionId,
    );
    if (paid) {
      revalidatePath(`/events/${eventId}/reception`);
      revalidatePath(`/events/${eventId}/invitations`);
      revalidatePath(`/i/${invitation.token}`);
    }
  }

  const current = await db.query.invitations.findFirst({
    where: eq(invitations.id, invitationId),
  });
  return {
    payment: {
      billing,
      paymentMethod: current?.paymentMethod ?? invitation.paymentMethod,
      paidAt: current?.paidAt ?? null,
      paidMethod: current?.paidMethod ?? null,
      paidAmount: current?.paidAmount ?? null,
    },
  };
}

/** チェックイン実行（ゲスト本人 or 同伴者） */
export async function performCheckIn(
  eventId: string,
  invitationId: string,
  targetType: "guest" | "companion",
  targetId?: string,
): Promise<
  { error: string } | { summary: CheckInSummary; checkedInAt: number }
> {
  const session = await requireSession();

  // 権限チェック（主催者 or 出演者）
  const member = await db.query.eventMembers.findFirst({
    where: and(
      eq(eventMembers.eventId, eventId),
      eq(eventMembers.userId, session.user.id),
    ),
  });
  if (!member) return { error: "権限がありません" };

  // イベントステータスチェック（開催中 / 終了後）
  const event = await db.query.events.findFirst({
    where: eq(events.id, eventId),
  });
  if (!event || !canCheckIn(event.status)) {
    return { error: "チェックインはイベントの開催を開始してから利用できます" };
  }

  const now = Date.now();

  // 招待の存在・ステータス・有効性を検証（トークンも取得して revalidate に使う）
  const inv = await db
    .select({
      checkedIn: invitations.checkedIn,
      checkedInAt: invitations.checkedInAt,
      status: invitations.status,
      invalidatedAt: invitations.invalidatedAt,
      token: invitations.token,
    })
    .from(invitations)
    .where(
      and(eq(invitations.id, invitationId), eq(invitations.eventId, eventId)),
    )
    .get();
  if (!inv) return { error: "招待が見つかりません" };
  if (inv.status !== "accepted") {
    return { error: "出席が確定していない招待にはチェックインできません" };
  }
  if (inv.invalidatedAt) {
    return { error: "この招待は無効化されています" };
  }

  if (targetType === "guest") {
    // 既にチェックイン済みなら DB の時刻をそのまま返す
    if (inv.checkedIn) {
      return {
        summary: await getCheckInSummary(eventId),
        checkedInAt: inv.checkedInAt ?? now,
      };
    }
    await db
      .update(invitations)
      .set({ checkedIn: true, checkedInAt: now })
      .where(
        and(eq(invitations.id, invitationId), eq(invitations.eventId, eventId)),
      );
  } else {
    if (!targetId) return { error: "同伴者IDが必要です" };
    // companions → invitations を JOIN して eventId スコープを担保
    const comp = await db
      .select({
        checkedIn: companions.checkedIn,
        checkedInAt: companions.checkedInAt,
      })
      .from(companions)
      .innerJoin(invitations, eq(companions.invitationId, invitations.id))
      .where(
        and(
          eq(companions.id, targetId),
          eq(companions.invitationId, invitationId),
          eq(invitations.eventId, eventId),
        ),
      )
      .get();
    if (!comp) return { error: "同伴者が見つかりません" };
    // 既にチェックイン済みなら DB の時刻をそのまま返す
    if (comp.checkedIn) {
      return {
        summary: await getCheckInSummary(eventId),
        checkedInAt: comp.checkedInAt ?? now,
      };
    }
    await db
      .update(companions)
      .set({ checkedIn: true, checkedInAt: now })
      .where(
        and(
          eq(companions.id, targetId),
          eq(companions.invitationId, invitationId),
        ),
      );
  }

  revalidatePath(`/events/${eventId}/reception`);
  revalidatePath(`/i/${inv.token}`);

  // 最新サマリーを返してクライアント側で state 更新
  return { summary: await getCheckInSummary(eventId), checkedInAt: now };
}

/** チェックイン取り消し（ゲスト本人 or 同伴者） */
export async function undoCheckIn(
  eventId: string,
  invitationId: string,
  targetType: "guest" | "companion",
  targetId?: string,
): Promise<{ error: string } | { summary: CheckInSummary }> {
  const session = await requireSession();

  const member = await db.query.eventMembers.findFirst({
    where: and(
      eq(eventMembers.eventId, eventId),
      eq(eventMembers.userId, session.user.id),
    ),
  });
  if (!member) return { error: "権限がありません" };

  const event = await db.query.events.findFirst({
    where: eq(events.id, eventId),
  });
  // 取り消しもチェックインと同じ条件（終了後の記録修正を許す）
  if (!event || !canCheckIn(event.status)) {
    return {
      error: "チェックインはイベントの開催を開始してから利用できます",
    };
  }

  // 招待トークンを取得（revalidate 用）
  const inv = await db
    .select({ token: invitations.token })
    .from(invitations)
    .where(
      and(eq(invitations.id, invitationId), eq(invitations.eventId, eventId)),
    )
    .get();
  if (!inv) return { error: "招待が見つかりません" };

  if (targetType === "guest") {
    await db
      .update(invitations)
      .set({ checkedIn: false, checkedInAt: null })
      .where(
        and(eq(invitations.id, invitationId), eq(invitations.eventId, eventId)),
      );
  } else {
    if (!targetId) return { error: "同伴者IDが必要です" };
    // companions → invitations を JOIN して eventId スコープを検証
    const comp = await db
      .select({ id: companions.id })
      .from(companions)
      .innerJoin(invitations, eq(companions.invitationId, invitations.id))
      .where(
        and(
          eq(companions.id, targetId),
          eq(companions.invitationId, invitationId),
          eq(invitations.eventId, eventId),
        ),
      )
      .get();
    if (!comp) return { error: "同伴者が見つかりません" };
    await db
      .update(companions)
      .set({ checkedIn: false, checkedInAt: null })
      .where(
        and(
          eq(companions.id, targetId),
          eq(companions.invitationId, invitationId),
        ),
      );
  }

  revalidatePath(`/events/${eventId}/reception`);
  revalidatePath(`/i/${inv.token}`);

  return { summary: await getCheckInSummary(eventId) };
}

export type BulkCheckInResult =
  | { error: string }
  | {
      summary: CheckInSummary;
      checkedInAt: number;
      guest: { updated: boolean };
      companions: { id: string; updated: boolean }[];
    };

/** 招待単位で本人 + 全同伴者の未チェックインをまとめて更新 */
export async function performBulkCheckIn(
  eventId: string,
  invitationId: string,
): Promise<BulkCheckInResult> {
  const session = await requireSession();

  const member = await db.query.eventMembers.findFirst({
    where: and(
      eq(eventMembers.eventId, eventId),
      eq(eventMembers.userId, session.user.id),
    ),
  });
  if (!member) return { error: "権限がありません" };

  const event = await db.query.events.findFirst({
    where: eq(events.id, eventId),
  });
  if (!event || !canCheckIn(event.status)) {
    return { error: "チェックインはイベントの開催を開始してから利用できます" };
  }

  const now = Date.now();

  const invitation = await db.query.invitations.findFirst({
    where: and(
      eq(invitations.id, invitationId),
      eq(invitations.eventId, eventId),
    ),
    with: {
      companions: {
        columns: { id: true, checkedIn: true },
      },
    },
  });
  if (!invitation) return { error: "招待が見つかりません" };
  if (invitation.status !== "accepted") {
    return { error: "出席が確定していない招待にはチェックインできません" };
  }
  if (invitation.invalidatedAt) {
    return { error: "この招待は無効化されています" };
  }

  const guestUpdated = !invitation.checkedIn;
  const companionResults: { id: string; updated: boolean }[] = [];

  // 本人 + 同伴者の更新は同一トランザクションで（途中失敗時は全ロールバック）
  await db.transaction(async (tx) => {
    if (guestUpdated) {
      await tx
        .update(invitations)
        .set({ checkedIn: true, checkedInAt: now })
        .where(
          and(
            eq(invitations.id, invitationId),
            eq(invitations.eventId, eventId),
          ),
        );
    }
    for (const comp of invitation.companions) {
      if (comp.checkedIn) {
        companionResults.push({ id: comp.id, updated: false });
        continue;
      }
      await tx
        .update(companions)
        .set({ checkedIn: true, checkedInAt: now })
        .where(
          and(
            eq(companions.id, comp.id),
            eq(companions.invitationId, invitationId),
          ),
        );
      companionResults.push({ id: comp.id, updated: true });
    }
  });

  revalidatePath(`/events/${eventId}/reception`);
  revalidatePath(`/i/${invitation.token}`);

  return {
    summary: await getCheckInSummary(eventId),
    checkedInAt: now,
    guest: { updated: guestUpdated },
    companions: companionResults,
  };
}
