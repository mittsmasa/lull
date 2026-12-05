import { eq } from "drizzle-orm";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import {
  confirmCheckoutPayment,
  createCheckoutSession,
  respondToInvitation,
} from "@/app/i/[token]/_actions";
import { db } from "@/db";
import { invitations } from "@/db/schema";
import {
  addEventMember,
  addInvitation,
  createEvent,
  createUser,
  getPaymentRecord,
} from "../factories";
import { clearAfterTasks } from "../helpers/after";
import { clearSentMails } from "../helpers/mail";

// 決済後に回答が変わって差額が生まれ、その差額だけを追加決済するまでの通し検証。
// 個々の関数のテストは create-checkout-session / confirm-checkout-payment /
// respond-invitation-payment 側にあり、ここでは経路をつないだときの
// 受領額の積み上がりと二重課金の不在を見る

type MockStripe = {
  checkout: {
    sessions: {
      retrieve: ReturnType<typeof vi.fn>;
      expire: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
    };
  };
};

function enableStripe(): MockStripe {
  const mock: MockStripe = {
    checkout: {
      sessions: {
        retrieve: vi.fn(),
        expire: vi.fn().mockResolvedValue({}),
        create: vi.fn(),
      },
    },
  };
  (globalThis as { __mockStripe?: unknown }).__mockStripe = mock;
  return mock;
}

beforeEach(() => {
  clearAfterTasks();
  clearSentMails();
});

afterEach(() => {
  delete (globalThis as { __mockStripe?: unknown }).__mockStripe;
});

const guest = {
  guestName: "差額太郎",
  guestEmail: "sagaku@example.com",
};

/** 参加費 500 / 懇親会費 1000、懇親会不参加で出席回答済みの招待 */
async function setup() {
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
    guestName: guest.guestName,
    guestEmail: guest.guestEmail,
    afterPartyAttendance: "declined",
    paymentMethod: "prepaid",
  });
  return { event, inv };
}

function paidSession(id: string, amountTotal: number, invitationId: string) {
  return {
    id,
    status: "complete",
    payment_status: "paid",
    amount_total: amountTotal,
    metadata: { invitationId },
  };
}

function readInvitation(id: string) {
  return db.query.invitations.findFirst({ where: eq(invitations.id, id) });
}

/** 懇親会に参加する変更（請求 500 → 1500） */
function joinAfterParty(token: string) {
  return respondToInvitation(token, {
    ...guest,
    attendance: "accepted",
    companions: [],
    afterPartyAttendance: "attending",
    paymentMethod: "prepaid",
  });
}

describe("差額決済の通し検証", () => {
  it("差額が残っている間も減額方向の変更は受け付けない", async () => {
    const stripe = enableStripe();
    const { inv } = await setup();

    stripe.checkout.sessions.create.mockResolvedValueOnce({
      id: "cs_first",
      url: "https://checkout.stripe.com/first",
    });
    await createCheckoutSession(inv.token);
    stripe.checkout.sessions.retrieve.mockResolvedValueOnce(
      paidSession("cs_first", 500, inv.id),
    );
    await confirmCheckoutPayment(inv.token, "cs_first");
    await joinAfterParty(inv.token);

    // 差額 1000 が未決済の状態で懇親会をキャンセルしようとする
    const res = await respondToInvitation(inv.token, {
      ...guest,
      attendance: "accepted",
      companions: [],
      afterPartyAttendance: "declined",
      paymentMethod: "prepaid",
    });
    expect(res?.error).toContain("減る変更");

    expect(await readInvitation(inv.id)).toMatchObject({
      afterPartyAttendance: "attending",
    });
    expect((await getPaymentRecord(inv.id)).paidAmount).toBe(500);
  });
});
