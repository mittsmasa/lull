import { eq } from "drizzle-orm";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { unmarkInvitationPaid } from "@/app/(main)/events/[eventId]/(app)/(tabbed)/invitations/_actions";
import { db } from "@/db";
import { invitations } from "@/db/schema";
import { stripeWebhookRoute } from "@/server/routes/stripe-webhook";
import {
  addCompanion,
  addEventMember,
  addInvitation,
  createEvent,
  createUser,
  getPaymentRecord,
  listPayments,
} from "../factories";
import { clearAfterTasks, flushAfter } from "../helpers/after";
import { loginAs, logout } from "../helpers/auth";
import { clearSentMails, sentMails } from "../helpers/mail";

type MockStripe = {
  webhooks: { constructEventAsync: ReturnType<typeof vi.fn> };
};

function enableStripe(): MockStripe {
  const mock: MockStripe = {
    webhooks: { constructEventAsync: vi.fn() },
  };
  (globalThis as { __mockStripe?: unknown }).__mockStripe = mock;
  return mock;
}

beforeEach(() => {
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
  // 直前のテストの積み残しを持ち込まない
  clearAfterTasks();
  clearSentMails();
});

afterEach(() => {
  logout();
  delete process.env.STRIPE_WEBHOOK_SECRET;
  delete (globalThis as { __mockStripe?: unknown }).__mockStripe;
});

function postWebhook(body = "{}", signature: string | null = "sig") {
  return stripeWebhookRoute.request("/webhook", {
    method: "POST",
    headers: signature ? { "stripe-signature": signature } : {},
    body,
  });
}

function completedEvent(overrides: Record<string, unknown> = {}) {
  return {
    type: "checkout.session.completed",
    data: {
      object: {
        id: "cs_test_paid",
        payment_status: "paid",
        amount_total: 3000,
        metadata: {},
        ...overrides,
      },
    },
  };
}

async function setupInvitation(
  invitationOverrides: Record<string, unknown> = {},
) {
  const user = await createUser();
  const event = await createEvent({
    status: "published",
    totalSeats: 10,
    attendanceFee: 500,
    afterPartyEnabled: true,
    afterPartyFee: 1000,
  });
  const memberId = await addEventMember({
    eventId: event.id,
    userId: user.id,
    role: "organizer",
  });
  const inv = await addInvitation({
    eventId: event.id,
    memberId,
    status: "accepted",
    afterPartyAttendance: "attending",
    paymentMethod: "prepaid",
    ...invitationOverrides,
  });
  return { user, event, inv };
}

describe("stripe webhook", () => {
  it("STRIPE_WEBHOOK_SECRET 未設定なら body をパースせず 503", async () => {
    const stripe = enableStripe();
    delete process.env.STRIPE_WEBHOOK_SECRET;

    const res = await postWebhook("not-even-json");
    expect(res.status).toBe(503);
    expect(stripe.webhooks.constructEventAsync).not.toHaveBeenCalled();
  });

  it("署名ヘッダなし・署名検証失敗は 400", async () => {
    const stripe = enableStripe();
    stripe.webhooks.constructEventAsync.mockRejectedValue(
      new Error("bad signature"),
    );

    const noHeader = await postWebhook("{}", null);
    expect(noHeader.status).toBe(400);

    const badSig = await postWebhook();
    expect(badSig.status).toBe(400);
  });

  it("checkout.session.completed 以外のイベントは 200 で無視", async () => {
    const stripe = enableStripe();
    stripe.webhooks.constructEventAsync.mockResolvedValue({
      type: "payment_intent.succeeded",
      data: { object: {} },
    });

    const res = await postWebhook();
    expect(res.status).toBe(200);
  });

  it("payment_status !== paid は記録せず 200", async () => {
    const stripe = enableStripe();
    const { inv } = await setupInvitation();
    stripe.webhooks.constructEventAsync.mockResolvedValue(
      completedEvent({
        payment_status: "unpaid",
        metadata: { invitationId: inv.id },
      }),
    );

    const res = await postWebhook();
    expect(res.status).toBe(200);

    expect(await listPayments(inv.id)).toEqual([]);
  });

  it("async_payment_succeeded は completed と同様に支払記録する", async () => {
    const stripe = enableStripe();
    const { inv } = await setupInvitation();
    await addCompanion({ invitationId: inv.id, afterPartyAttending: true });
    stripe.webhooks.constructEventAsync.mockResolvedValue({
      type: "checkout.session.async_payment_succeeded",
      data: {
        object: {
          id: "cs_test_paid",
          payment_status: "paid",
          amount_total: 3000,
          metadata: { invitationId: inv.id },
        },
      },
    });

    const res = await postWebhook();
    expect(res.status).toBe(200);

    const rows = await listPayments(inv.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].receivedAt).toBeTruthy();
    expect(rows[0]).toMatchObject({
      amount: 3000,
      method: "stripe",
      checkoutSessionId: "cs_test_paid",
      voidedAt: null,
    });
  });

  it("async_payment_failed は記録せず 200 + 警告ログ", async () => {
    const stripe = enableStripe();
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { inv } = await setupInvitation();
    stripe.webhooks.constructEventAsync.mockResolvedValue({
      type: "checkout.session.async_payment_failed",
      data: {
        object: {
          id: "cs_test_failed",
          payment_status: "unpaid",
          amount_total: 3000,
          metadata: { invitationId: inv.id },
        },
      },
    });

    const res = await postWebhook();
    expect(res.status).toBe(200);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("async payment failed"),
    );
    warnSpy.mockRestore();

    expect(await listPayments(inv.id)).toEqual([]);
  });

  it("招待が見つからない場合は 200 + 記録なし", async () => {
    const stripe = enableStripe();
    stripe.webhooks.constructEventAsync.mockResolvedValue(
      completedEvent({ metadata: { invitationId: "no-such-invitation" } }),
    );

    const res = await postWebhook();
    expect(res.status).toBe(200);
  });

  it("正常記録: payments に method=stripe / amount=amount_total（円の整数値そのまま）/ セッション ID の行を足す", async () => {
    const stripe = enableStripe();
    // 参加費 500×2 + 懇親会 1000×2 = 3000
    const { inv } = await setupInvitation();
    await addCompanion({ invitationId: inv.id, afterPartyAttending: true });
    stripe.webhooks.constructEventAsync.mockResolvedValue(
      completedEvent({ metadata: { invitationId: inv.id } }),
    );

    const res = await postWebhook();
    expect(res.status).toBe(200);

    const rows = await listPayments(inv.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].receivedAt).toBeTruthy();
    expect(rows[0].method).toBe("stripe");
    // JPY はゼロ小数通貨: amount_total の 3000 がそのまま入る（30 や 300000 ではない）
    expect(rows[0].amount).toBe(3000);
    expect(rows[0].checkoutSessionId).toBe("cs_test_paid");
  });

  it("同一セッション ID の再送は冪等（記録が変化しない）", async () => {
    const stripe = enableStripe();
    const { inv } = await setupInvitation({
      stripeCheckoutSessionId: "cs_test_paid",
      payments: [
        { amount: 3000, receivedAt: 11111, checkoutSessionId: "cs_test_paid" },
      ],
    });
    stripe.webhooks.constructEventAsync.mockResolvedValue(
      completedEvent({ metadata: { invitationId: inv.id } }),
    );

    const res = await postWebhook();
    expect(res.status).toBe(200);

    const rows = await listPayments(inv.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ amount: 3000, receivedAt: 11111 });
    expect((await getPaymentRecord(inv.id)).paidAmount).toBe(3000);
  });

  it("受領済みの招待への別セッション completed は差額として加算する", async () => {
    const stripe = enableStripe();
    const { inv } = await setupInvitation({
      stripeCheckoutSessionId: "cs_test_first",
      payments: [
        { amount: 2000, receivedAt: 11111, checkoutSessionId: "cs_test_first" },
      ],
    });
    stripe.webhooks.constructEventAsync.mockResolvedValue(
      completedEvent({
        id: "cs_test_second",
        amount_total: 1000,
        metadata: { invitationId: inv.id },
      }),
    );

    const res = await postWebhook();
    expect(res.status).toBe(200);

    const after = await db.query.invitations.findFirst({
      where: eq(invitations.id, inv.id),
    });
    // 受領は 1 回ごとの行として積み上がる。1 回目の行はそのまま
    const rows = await listPayments(inv.id);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      amount: 2000,
      receivedAt: 11111,
      checkoutSessionId: "cs_test_first",
    });
    expect(rows[1]).toMatchObject({
      amount: 1000,
      method: "stripe",
      checkoutSessionId: "cs_test_second",
      voidedAt: null,
    });
    expect(rows[1].receivedAt).toBeGreaterThan(11111);
    expect((await getPaymentRecord(inv.id)).paidAmount).toBe(3000);
    expect(after?.stripeCheckoutSessionId).toBe("cs_test_second");
  });

  it("記録できたときだけゲストに決済完了メールを送る", async () => {
    const stripe = enableStripe();
    // 参加費 500×2 + 懇親会 1000×2 = 3000（amount_total と一致 → 内訳を載せる）
    const { inv } = await setupInvitation({
      guestName: "山田花子",
      guestEmail: "hanako@example.com",
    });
    await addCompanion({ invitationId: inv.id, afterPartyAttending: true });
    stripe.webhooks.constructEventAsync.mockResolvedValue(
      completedEvent({ metadata: { invitationId: inv.id } }),
    );

    const res = await postWebhook();
    expect(res.status).toBe(200);

    // 送信は after() 経由でレスポンス後に走るため、完了を待ってから検証する
    await flushAfter();
    expect(sentMails()).toHaveLength(1);
    const mail = sentMails()[0];
    expect(mail.to).toBe("hanako@example.com");
    expect(mail.subject).toContain("お支払いを承りました");
    expect(mail.text).toContain("- 受領額: 3,000 円");
    expect(mail.text).toContain("- お支払い方法: カード");
    // 1 回で全額なので合計の行は出さない
    expect(mail.text).not.toContain("受領済みの合計");
    expect(mail.text).toContain("■ 内訳");
  });

  it("同一セッションの再送ではメールを送らない", async () => {
    const stripe = enableStripe();
    const { inv } = await setupInvitation({
      guestName: "山田花子",
      guestEmail: "hanako@example.com",
      stripeCheckoutSessionId: "cs_test_paid",
      payments: [
        { amount: 3000, receivedAt: 11111, checkoutSessionId: "cs_test_paid" },
      ],
    });
    stripe.webhooks.constructEventAsync.mockResolvedValue(
      completedEvent({ metadata: { invitationId: inv.id } }),
    );

    const res = await postWebhook();
    expect(res.status).toBe(200);

    // 記録済み（already_recorded）なので通知もしない
    await flushAfter();
    expect(sentMails()).toHaveLength(0);
  });

  it("主催者が入金記録を解除したあとの再送では、受領を復活させずメールも送らない", async () => {
    const stripe = enableStripe();
    const { user, event, inv } = await setupInvitation({
      guestName: "山田花子",
      guestEmail: "hanako@example.com",
      stripeCheckoutSessionId: "cs_test_paid",
    });
    await addCompanion({ invitationId: inv.id, afterPartyAttending: true });
    stripe.webhooks.constructEventAsync.mockResolvedValue(
      completedEvent({ metadata: { invitationId: inv.id } }),
    );
    // 1 回目の webhook で記録し、主催者が（返金後に）解除する
    expect((await postWebhook()).status).toBe(200);
    await flushAfter();
    clearSentMails();
    loginAs(user);
    expect(await unmarkInvitationPaid(event.id, inv.id)).toBeUndefined();

    // 同じセッションの webhook が再送される
    const res = await postWebhook();
    expect(res.status).toBe(200);

    // 行は増えず、取消のまま。受領の合計は 0 のまま
    const rows = await listPayments(inv.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].checkoutSessionId).toBe("cs_test_paid");
    expect(rows[0].voidedAt).toEqual(expect.any(Number));
    expect((await getPaymentRecord(inv.id)).paidAmount).toBe(0);
    await flushAfter();
    expect(sentMails()).toHaveLength(0);
  });

  it("メールアドレス未登録の招待では送信をスキップする（記録は行う）", async () => {
    const stripe = enableStripe();
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { inv } = await setupInvitation({ guestEmail: null });
    stripe.webhooks.constructEventAsync.mockResolvedValue(
      completedEvent({ metadata: { invitationId: inv.id } }),
    );

    const res = await postWebhook();
    expect(res.status).toBe(200);

    await flushAfter();
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("has no guest email"),
    );
    warnSpy.mockRestore();
    expect(sentMails()).toHaveLength(0);

    expect(await listPayments(inv.id)).toEqual([
      expect.objectContaining({ amount: 3000, method: "stripe" }),
    ]);
  });

  it("amount_total が現請求額と不一致でも額面どおり記録し警告ログを残す", async () => {
    const stripe = enableStripe();
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    // 現請求額は 500（本人のみ・懇親会不参加）だが、決済額は 3000（決済後に回答が変わった想定）
    const { inv } = await setupInvitation({
      afterPartyAttendance: "declined",
    });
    stripe.webhooks.constructEventAsync.mockResolvedValue(
      completedEvent({ metadata: { invitationId: inv.id } }),
    );

    const res = await postWebhook();
    expect(res.status).toBe(200);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("amount mismatch"),
    );
    warnSpy.mockRestore();

    expect((await getPaymentRecord(inv.id)).paidAmount).toBe(3000);
    expect(await listPayments(inv.id)).toEqual([
      expect.objectContaining({
        amount: 3000,
        checkoutSessionId: "cs_test_paid",
      }),
    ]);
  });
});
