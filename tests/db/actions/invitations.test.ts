import { eq } from "drizzle-orm";
import { describe, expect, it } from "vite-plus/test";
import {
  createGuestInvitation,
  deleteInvitation,
  invalidateInvitation,
  markInvitationPaid,
  proxyChangeStatus,
  unmarkInvitationPaid,
} from "@/app/(main)/events/[eventId]/(app)/(tabbed)/invitations/_actions";
import { db } from "@/db";
import { companions, invitations } from "@/db/schema";
import {
  addCompanion,
  addEventMember,
  addInvitation,
  addPayment,
  createEvent,
  createUser,
  getPaymentRecord,
  listPayments,
} from "../factories";
import { loginAs } from "../helpers/auth";

async function setupOrganizer(
  eventOverrides: {
    totalSeats?: number | null;
    status?: "draft" | "published" | "ongoing" | "finished";
    attendanceFee?: number;
  } = {},
) {
  const user = await createUser();
  const event = await createEvent({
    status: "published",
    totalSeats: 10,
    ...eventOverrides,
  });
  const memberId = await addEventMember({
    eventId: event.id,
    userId: user.id,
    role: "organizer",
  });
  loginAs(user);
  return { user, event, memberId };
}

describe("createGuestInvitation", () => {
  it("token を発行し、memberId 紐付けで invitations に INSERT する", async () => {
    const { event, memberId } = await setupOrganizer();

    const result = await createGuestInvitation(event.id, "ゲスト太郎");
    expect(result).toEqual({ token: expect.any(String) });

    const rows = await db.query.invitations.findMany({
      where: eq(invitations.eventId, event.id),
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      memberId,
      guestName: "ゲスト太郎",
      status: "pending",
    });
  });

  it("draft イベントには発行できない", async () => {
    const { event } = await setupOrganizer({ status: "draft" });
    const result = await createGuestInvitation(event.id);
    expect(result).toEqual({ error: expect.any(String) });
  });

  it("非メンバーは発行不可", async () => {
    const event = await createEvent({ status: "published" });
    const stranger = await createUser();
    loginAs(stranger);
    const result = await createGuestInvitation(event.id);
    expect(result).toEqual({ error: "権限がありません" });
  });
});

describe("invalidateInvitation", () => {
  it("pending → invalidatedAt のみセット、座席は変わらない", async () => {
    const { event, memberId } = await setupOrganizer();
    const inv = await addInvitation({
      eventId: event.id,
      memberId,
      status: "pending",
    });

    const result = await invalidateInvitation(event.id, inv.id);
    expect(result).toBeUndefined();

    const after = await db.query.invitations.findFirst({
      where: eq(invitations.id, inv.id),
    });
    expect(after?.invalidatedAt).toBeTruthy();
    expect(after?.status).toBe("pending");
  });

  it("accepted → status=declined + companions 全削除で座席が解放される", async () => {
    const { event, memberId } = await setupOrganizer();
    const inv = await addInvitation({
      eventId: event.id,
      memberId,
      status: "accepted",
      checkedIn: true,
      checkedInAt: 1234,
    });
    await addCompanion({ invitationId: inv.id });
    await addCompanion({ invitationId: inv.id });

    const result = await invalidateInvitation(event.id, inv.id);
    expect(result).toBeUndefined();

    const after = await db.query.invitations.findFirst({
      where: eq(invitations.id, inv.id),
    });
    expect(after).toMatchObject({
      status: "declined",
      checkedIn: false,
      checkedInAt: null,
    });
    expect(after?.invalidatedAt).toBeTruthy();

    const remainingCompanions = await db
      .select()
      .from(companions)
      .where(eq(companions.invitationId, inv.id));
    expect(remainingCompanions).toHaveLength(0);
  });

  it("既に無効化されているとエラー", async () => {
    const { event, memberId } = await setupOrganizer();
    const inv = await addInvitation({
      eventId: event.id,
      memberId,
      status: "pending",
      invalidatedAt: 1,
    });
    const result = await invalidateInvitation(event.id, inv.id);
    expect(result).toEqual({ error: expect.stringContaining("無効化") });
  });

  it("出演者は他人が発行した招待を無効化できない", async () => {
    const { event } = await setupOrganizer();
    const performerUser = await createUser();
    await addEventMember({
      eventId: event.id,
      userId: performerUser.id,
      role: "performer",
    });
    const otherUser = await createUser();
    const otherMemberId = await addEventMember({
      eventId: event.id,
      userId: otherUser.id,
      role: "performer",
    });
    const inv = await addInvitation({
      eventId: event.id,
      memberId: otherMemberId,
      status: "pending",
    });
    // 出演者本人としてログイン
    loginAs(performerUser);
    const result = await invalidateInvitation(event.id, inv.id);
    expect(result).toEqual({ error: "権限がありません" });
  });
});

describe("proxyChangeStatus", () => {
  it("declined → accepted: 空きあり時は成功、座席消費数が増える", async () => {
    const { event, memberId } = await setupOrganizer({ totalSeats: 5 });
    const inv = await addInvitation({
      eventId: event.id,
      memberId,
      status: "declined",
    });

    const result = await proxyChangeStatus(event.id, inv.id, "accepted");
    expect(result).toBeUndefined();

    const after = await db.query.invitations.findFirst({
      where: eq(invitations.id, inv.id),
    });
    expect(after?.status).toBe("accepted");
    expect(after?.respondedAt).toBeTruthy();
  });

  it("declined → accepted: 座席が無制限（null）なら、出席が何件あっても成功する", async () => {
    const { event, memberId } = await setupOrganizer({ totalSeats: null });
    for (let i = 0; i < 3; i++) {
      await addInvitation({ eventId: event.id, memberId, status: "accepted" });
    }
    const target = await addInvitation({
      eventId: event.id,
      memberId,
      status: "declined",
    });

    const result = await proxyChangeStatus(event.id, target.id, "accepted");
    expect(result).toBeUndefined();

    const after = await db.query.invitations.findFirst({
      where: eq(invitations.id, target.id),
    });
    expect(after?.status).toBe("accepted");
  });

  it("declined → accepted: 満席時はエラー", async () => {
    const { event, memberId } = await setupOrganizer({ totalSeats: 1 });
    // 既に満席
    await addInvitation({
      eventId: event.id,
      memberId,
      status: "accepted",
    });
    const target = await addInvitation({
      eventId: event.id,
      memberId,
      status: "declined",
    });

    const result = await proxyChangeStatus(event.id, target.id, "accepted");
    expect(result).toEqual({ error: expect.stringContaining("満席") });

    const after = await db.query.invitations.findFirst({
      where: eq(invitations.id, target.id),
    });
    expect(after?.status).toBe("declined");
  });

  it("accepted → declined: companions 削除 + checkedIn リセット", async () => {
    const { event, memberId } = await setupOrganizer();
    const inv = await addInvitation({
      eventId: event.id,
      memberId,
      status: "accepted",
      checkedIn: true,
      checkedInAt: 1000,
    });
    await addCompanion({ invitationId: inv.id });

    const result = await proxyChangeStatus(event.id, inv.id, "declined");
    expect(result).toBeUndefined();

    const after = await db.query.invitations.findFirst({
      where: eq(invitations.id, inv.id),
    });
    expect(after).toMatchObject({
      status: "declined",
      checkedIn: false,
      checkedInAt: null,
    });
    const comps = await db
      .select()
      .from(companions)
      .where(eq(companions.invitationId, inv.id));
    expect(comps).toHaveLength(0);
  });

  it("pending には適用不可", async () => {
    const { event, memberId } = await setupOrganizer();
    const inv = await addInvitation({
      eventId: event.id,
      memberId,
      status: "pending",
    });
    const result = await proxyChangeStatus(event.id, inv.id, "accepted");
    expect(result).toEqual({ error: expect.any(String) });
  });

  it("無効化済みの招待には適用不可（declined のまま、座席を消費しない）", async () => {
    const { event, memberId } = await setupOrganizer();
    const inv = await addInvitation({
      eventId: event.id,
      memberId,
      status: "declined",
      invalidatedAt: 1,
    });

    const result = await proxyChangeStatus(event.id, inv.id, "accepted");
    expect(result).toEqual({ error: expect.any(String) });

    const after = await db.query.invitations.findFirst({
      where: eq(invitations.id, inv.id),
    });
    expect(after?.status).toBe("declined");
  });

  it("organizer 以外は不可", async () => {
    const { event, memberId } = await setupOrganizer();
    const inv = await addInvitation({
      eventId: event.id,
      memberId,
      status: "declined",
    });
    const performer = await createUser();
    await addEventMember({
      eventId: event.id,
      userId: performer.id,
      role: "performer",
    });
    loginAs(performer);
    const result = await proxyChangeStatus(event.id, inv.id, "accepted");
    expect(result).toEqual({ error: "権限がありません" });
  });
});

describe("deleteInvitation", () => {
  it("invalidated のみ DELETE 可、それ以外はエラー", async () => {
    const { event, memberId } = await setupOrganizer();

    const active = await addInvitation({
      eventId: event.id,
      memberId,
      status: "pending",
    });
    const fail = await deleteInvitation(event.id, active.id);
    expect(fail).toEqual({ error: expect.any(String) });
    const stillThere = await db.query.invitations.findFirst({
      where: eq(invitations.id, active.id),
    });
    expect(stillThere).toBeDefined();

    const invalidated = await addInvitation({
      eventId: event.id,
      memberId,
      status: "pending",
      invalidatedAt: 1,
    });
    const ok = await deleteInvitation(event.id, invalidated.id);
    expect(ok).toBeUndefined();
    const gone = await db.query.invitations.findFirst({
      where: eq(invitations.id, invalidated.id),
    });
    expect(gone).toBeUndefined();
  });

  it("出演者は他人が発行した招待を削除できない（M8 から呼ぶ削除の権限）", async () => {
    const { event } = await setupOrganizer();
    const performerUser = await createUser();
    await addEventMember({
      eventId: event.id,
      userId: performerUser.id,
      role: "performer",
    });
    const otherUser = await createUser();
    const otherMemberId = await addEventMember({
      eventId: event.id,
      userId: otherUser.id,
      role: "performer",
    });
    const inv = await addInvitation({
      eventId: event.id,
      memberId: otherMemberId,
      status: "pending",
      invalidatedAt: 1,
    });
    loginAs(performerUser);
    const result = await deleteInvitation(event.id, inv.id);
    expect(result).toEqual({ error: "権限がありません" });
    const stillThere = await db.query.invitations.findFirst({
      where: eq(invitations.id, inv.id),
    });
    expect(stillThere).toBeDefined();
  });

  it("返金待ちの受領が残る招待は、無効化済みでも削除できない", async () => {
    const { event, memberId } = await setupOrganizer();
    const inv = await addInvitation({
      eventId: event.id,
      memberId,
      status: "declined",
      invalidatedAt: 1,
      payments: [{ amount: 3000, method: "cash", receivedAt: 1 }],
    });
    const result = await deleteInvitation(event.id, inv.id);
    expect(result).toEqual({
      error:
        "返金待ちの受領が残っているため削除できません。返金してから削除してください。",
    });
    const stillThere = await db.query.invitations.findFirst({
      where: eq(invitations.id, inv.id),
    });
    expect(stillThere).toBeDefined();
  });

  it("出演者は自分が発行した無効化済みの招待を削除できる", async () => {
    const { event } = await setupOrganizer();
    const performerUser = await createUser();
    const performerMemberId = await addEventMember({
      eventId: event.id,
      userId: performerUser.id,
      role: "performer",
    });
    const inv = await addInvitation({
      eventId: event.id,
      memberId: performerMemberId,
      status: "pending",
      invalidatedAt: 1,
    });
    loginAs(performerUser);
    expect(await deleteInvitation(event.id, inv.id)).toBeUndefined();
  });
});

describe("markInvitationPaid / unmarkInvitationPaid", () => {
  // 参加費 3000 × 2 名（本人 + 同伴 1）= 請求 6000。そのうち 3000 を Stripe で受領済み
  async function setupHalfPaidByStripe() {
    const { event, memberId } = await setupOrganizer({ attendanceFee: 3000 });
    const inv = await addInvitation({
      eventId: event.id,
      memberId,
      status: "accepted",
      paymentMethod: "prepaid",
      stripeCheckoutSessionId: "cs_test_first",
      payments: [
        { amount: 3000, receivedAt: 1000, checkoutSessionId: "cs_test_first" },
      ],
    });
    await addCompanion({ invitationId: inv.id });
    return { event, inv };
  }

  it("Stripe で一部受領済みなら、残額を手動の行として足し、Stripe の行はそのまま残す", async () => {
    const { event, inv } = await setupHalfPaidByStripe();

    expect(await markInvitationPaid(event.id, inv.id)).toBeUndefined();

    const rows = await listPayments(inv.id);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      amount: 3000,
      method: "stripe",
      receivedAt: 1000,
      checkoutSessionId: "cs_test_first",
      voidedAt: null,
    });
    expect(rows[1]).toMatchObject({
      amount: 3000,
      method: "manual",
      checkoutSessionId: null,
      voidedAt: null,
    });
    expect((await getPaymentRecord(inv.id)).paidAmount).toBe(6000);
  });

  it("全額受領後の 2 回目の手動記録は行を足さず、全額受領済みのエラーを返す", async () => {
    const { event, inv } = await setupHalfPaidByStripe();
    await markInvitationPaid(event.id, inv.id);

    expect(await markInvitationPaid(event.id, inv.id)).toEqual({
      error: "すでに全額受領済みです。変更するには先に解除してください",
    });
    expect(await listPayments(inv.id)).toHaveLength(2);
    expect((await getPaymentRecord(inv.id)).paidAmount).toBe(6000);
  });

  it("解除は取消されていない行すべてに voidedAt を付け、行は残す", async () => {
    const { event, inv } = await setupHalfPaidByStripe();
    await markInvitationPaid(event.id, inv.id);
    // 以前に解除済みの行は、取消の日時が変わらない
    await addPayment({
      invitationId: inv.id,
      amount: 500,
      method: "manual",
      receivedAt: 10,
      voidedAt: 20,
    });

    expect(await unmarkInvitationPaid(event.id, inv.id)).toBeUndefined();

    const rows = await listPayments(inv.id);
    expect(rows).toHaveLength(3);
    const previouslyVoided = rows.find((row) => row.receivedAt === 10);
    expect(previouslyVoided?.voidedAt).toBe(20);
    for (const row of rows.filter((row) => row.receivedAt !== 10)) {
      expect(row.voidedAt).toEqual(expect.any(Number));
    }
    // Checkout セッション ID は行に残る（webhook の再送で復活させないため）
    expect(rows.map((row) => row.checkoutSessionId)).toContain("cs_test_first");
    expect(await getPaymentRecord(inv.id)).toEqual({
      paidAmount: 0,
      receipts: [],
    });
  });

  it("取消されていない行がなければ、解除は「入金記録がありません」を返し何も変えない", async () => {
    const { event, inv } = await setupHalfPaidByStripe();
    await unmarkInvitationPaid(event.id, inv.id);
    const before = await listPayments(inv.id);

    expect(await unmarkInvitationPaid(event.id, inv.id)).toEqual({
      error: "入金記録がありません",
    });
    expect(await listPayments(inv.id)).toEqual(before);
  });
});
