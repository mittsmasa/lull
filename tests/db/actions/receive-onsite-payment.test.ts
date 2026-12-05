import { eq } from "drizzle-orm";
import { describe, expect, it } from "vite-plus/test";
import {
  lookupInvitationByToken,
  receiveOnsitePayment,
} from "@/app/(main)/events/[eventId]/(fullscreen)/reception/_actions";
import { db } from "@/db";
import { invitations } from "@/db/schema";
import {
  addCompanion,
  addEventMember,
  addInvitation,
  createEvent,
  createUser,
  listPayments,
} from "../factories";
import { loginAs, logout } from "../helpers/auth";

async function setupMember(
  eventOverrides: Record<string, unknown> = {},
  role: "organizer" | "performer" = "performer",
) {
  const user = await createUser();
  const event = await createEvent({
    status: "ongoing",
    totalSeats: 10,
    attendanceFee: 500,
    afterPartyEnabled: true,
    afterPartyFee: 1000,
    ...eventOverrides,
  });
  const memberId = await addEventMember({
    eventId: event.id,
    userId: user.id,
    role,
  });
  loginAs(user);
  return { user, event, memberId };
}

describe("receiveOnsitePayment", () => {
  it("未払いの招待に電子決済の受領を記録できる（member 権限）", async () => {
    const { event, memberId } = await setupMember();
    const inv = await addInvitation({
      eventId: event.id,
      memberId,
      status: "accepted",
      afterPartyAttendance: "attending",
      paymentMethod: "onsite",
    });
    await addCompanion({ invitationId: inv.id, afterPartyAttending: true });

    const result = await receiveOnsitePayment(event.id, inv.id);
    if (!result.ok) throw new Error(result.error);
    // 参加費 500×2 + 懇親会 1000×2 = 3000
    expect(result.payment.paidAmount).toBe(3000);
    // 現金は取り扱わないため、受領記録は常に電子決済
    expect(result.payment.receipts).toEqual([
      expect.objectContaining({ amount: 3000, method: "electronic" }),
    ]);

    const rows = await listPayments(inv.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].receivedAt).toBeTruthy();
    expect(rows[0]).toMatchObject({
      amount: 3000,
      method: "electronic",
      checkoutSessionId: null,
      voidedAt: null,
    });
  });

  it("全額受領済みなら二重受領を拒否する", async () => {
    const { event, memberId } = await setupMember();
    const inv = await addInvitation({
      eventId: event.id,
      memberId,
      status: "accepted",
      afterPartyAttendance: "declined",
      paymentMethod: "onsite",
      payments: [{ amount: 500, method: "cash", receivedAt: 1000 }],
    });

    const result = await receiveOnsitePayment(event.id, inv.id);
    expect(result).toMatchObject({ ok: false, code: "already_paid" });
    // 行は増えない
    expect(await listPayments(inv.id)).toHaveLength(1);
  });

  it("全額受領したあとの 2 回目の受領は行を足さず already_paid を返す", async () => {
    const { event, memberId } = await setupMember();
    const inv = await addInvitation({
      eventId: event.id,
      memberId,
      status: "accepted",
      afterPartyAttendance: "declined",
      paymentMethod: "onsite",
    });

    const first = await receiveOnsitePayment(event.id, inv.id);
    if (!first.ok) throw new Error(first.error);
    expect(first.payment.paidAmount).toBe(500);

    const second = await receiveOnsitePayment(event.id, inv.id);
    expect(second).toMatchObject({ ok: false, code: "already_paid" });

    const rows = await listPayments(inv.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ amount: 500, method: "electronic" });
  });

  it("差額あり（受領額 < 現請求額）なら差額を電子決済の行として足し、Stripe の行はそのまま残す", async () => {
    const { event, memberId } = await setupMember();
    // Stripe で ¥500 支払い後に懇親会参加へ変更 → 現請求 ¥1,500
    const inv = await addInvitation({
      eventId: event.id,
      memberId,
      status: "accepted",
      afterPartyAttendance: "attending",
      paymentMethod: "prepaid",
      stripeCheckoutSessionId: "cs_test_audit",
      payments: [
        { amount: 500, receivedAt: 1000, checkoutSessionId: "cs_test_audit" },
      ],
    });

    const result = await receiveOnsitePayment(event.id, inv.id);
    if (!result.ok) throw new Error(result.error);
    expect(result.payment.paidAmount).toBe(1500);
    // 一部 Stripe 決済済みの事実は、受領の内訳として残る
    expect(result.payment.receipts).toEqual([
      expect.objectContaining({ amount: 500, method: "stripe" }),
      expect.objectContaining({ amount: 1000, method: "electronic" }),
    ]);

    const rows = await listPayments(inv.id);
    expect(rows).toHaveLength(2);
    // Stripe の行は変わらない
    expect(rows[0]).toMatchObject({
      amount: 500,
      method: "stripe",
      receivedAt: 1000,
      checkoutSessionId: "cs_test_audit",
      voidedAt: null,
    });
    // 差額だけを電子決済として足す
    expect(rows[1]).toMatchObject({
      amount: 1000,
      method: "electronic",
      checkoutSessionId: null,
      voidedAt: null,
    });

    const after = await db.query.invitations.findFirst({
      where: eq(invitations.id, inv.id),
    });
    // セッション ID は監査用に保持
    expect(after?.stripeCheckoutSessionId).toBe("cs_test_audit");
  });

  it("ongoing 以外のイベントでは記録できない", async () => {
    const { event, memberId } = await setupMember({ status: "published" });
    const inv = await addInvitation({
      eventId: event.id,
      memberId,
      status: "accepted",
      afterPartyAttendance: "declined",
      paymentMethod: "onsite",
    });

    const result = await receiveOnsitePayment(event.id, inv.id);
    expect(result).toMatchObject({ ok: false, code: "not_receivable" });
  });

  it("イベントメンバーでなければ拒否される", async () => {
    const { event, memberId } = await setupMember();
    const inv = await addInvitation({
      eventId: event.id,
      memberId,
      status: "accepted",
      afterPartyAttendance: "declined",
      paymentMethod: "onsite",
    });
    // 別ユーザー（非メンバー）でログイン
    const outsider = await createUser();
    loginAs(outsider);

    const result = await receiveOnsitePayment(event.id, inv.id);
    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    logout();
  });

  it("請求額 0 の招待では受領できない", async () => {
    const { event, memberId } = await setupMember({
      attendanceFee: 0,
      afterPartyEnabled: false,
      afterPartyFee: 0,
    });
    const inv = await addInvitation({
      eventId: event.id,
      memberId,
      status: "accepted",
    });

    const result = await receiveOnsitePayment(event.id, inv.id);
    expect(result).toMatchObject({ ok: false, code: "nothing_to_receive" });
  });
});

describe("lookupInvitationByToken - 支払い情報", () => {
  it("lookup 結果に懇親会・請求・支払い情報が含まれる", async () => {
    const { event, memberId } = await setupMember();
    const inv = await addInvitation({
      eventId: event.id,
      memberId,
      status: "accepted",
      token: "tok-payment",
      afterPartyAttendance: "attending",
      paymentMethod: "onsite",
    });
    await addCompanion({ invitationId: inv.id, afterPartyAttending: true });
    await addCompanion({ invitationId: inv.id, afterPartyAttending: false });

    const result = await lookupInvitationByToken(event.id, "tok-payment");
    if (!result.ok) throw new Error(result.error);
    expect(result.invitation.afterPartyAttendance).toBe("attending");
    expect(result.invitation.afterPartyCount).toBe(2);
    // 参加費 500×3 + 懇親会 1000×2 = 3500
    expect(result.invitation.payment.billing.total).toBe(3500);
    expect(result.invitation.payment.paidAmount).toBe(0);
    expect(result.invitation.payment.receipts).toEqual([]);
    expect(result.invitation.payment.paymentMethod).toBe("onsite");
  });
});
