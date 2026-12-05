import { describe, expect, it } from "vite-plus/test";
import { receiveDue } from "@/lib/receive-due";
import {
  addInvitation,
  createEvent,
  getPaymentRecord,
  listPayments,
} from "../factories";

// 手動記録・受付の受領が共通で使う条件付き INSERT。
// action 側の全額判定より後ろで、読み取りと書き込みの間に別の受領が入った場合を守る

async function invitationWithCard(amount: number) {
  const event = await createEvent({ status: "ongoing", attendanceFee: 3000 });
  return addInvitation({
    eventId: event.id,
    status: "accepted",
    payments: [{ amount, method: "stripe", checkoutSessionId: null }],
  });
}

describe("receiveDue", () => {
  it("読み取った受領合計がいまも同じなら、残額を 1 行として足す", async () => {
    const inv = await invitationWithCard(1000);

    const received = await receiveDue({
      invitationId: inv.id,
      expectedPaidAmount: 1000,
      amount: 2000,
      method: "electronic",
    });

    expect(received).toBe(true);
    expect(
      (await listPayments(inv.id)).map((p) => [p.amount, p.method]),
    ).toEqual([
      [1000, "stripe"],
      [2000, "electronic"],
    ]);
  });

  it("読み取りのあとで別の受領が入っていれば、行を足さず false を返す", async () => {
    // 画面を開いた時点では 0 円だったが、その後に Stripe で 1,000 円が入った
    const inv = await invitationWithCard(1000);

    const received = await receiveDue({
      invitationId: inv.id,
      expectedPaidAmount: 0,
      amount: 3000,
      method: "manual",
    });

    expect(received).toBe(false);
    expect(await listPayments(inv.id)).toHaveLength(1);
    expect((await getPaymentRecord(inv.id)).paidAmount).toBe(1000);
  });

  it("取消済みの行は受領合計に数えない", async () => {
    const event = await createEvent({ status: "ongoing", attendanceFee: 3000 });
    const inv = await addInvitation({
      eventId: event.id,
      status: "accepted",
      payments: [{ amount: 3000, method: "manual", voidedAt: 2 }],
    });

    const received = await receiveDue({
      invitationId: inv.id,
      expectedPaidAmount: 0,
      amount: 3000,
      method: "manual",
    });

    expect(received).toBe(true);
    expect((await getPaymentRecord(inv.id)).paidAmount).toBe(3000);
  });
});
