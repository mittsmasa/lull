import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { createCheckoutSession } from "@/app/i/[token]/_actions";
import {
  addEventMember,
  addInvitation,
  createEvent,
  createUser,
} from "../factories";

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
        retrieve: vi.fn().mockResolvedValue({ status: "open" }),
        expire: vi.fn().mockResolvedValue({}),
        create: vi.fn().mockResolvedValue({
          id: "cs_test_new",
          url: "https://checkout.stripe.com/test",
        }),
      },
    },
  };
  (globalThis as { __mockStripe?: unknown }).__mockStripe = mock;
  return mock;
}

afterEach(() => {
  delete (globalThis as { __mockStripe?: unknown }).__mockStripe;
});

/** payment_method が onsite の、出席済みの招待（参加費 500・懇親会 1000） */
async function setupOnsiteInvitation() {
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
  return addInvitation({
    eventId: event.id,
    memberId,
    status: "accepted",
    afterPartyAttendance: "attending",
    paymentMethod: "onsite",
  });
}

describe("createCheckoutSession - 支払い方法", () => {
  it("payment_method が onsite でも生成できる（当日支払いの廃止前に回答した招待の救済）", async () => {
    const mock = enableStripe();
    const inv = await setupOnsiteInvitation();
    const res = await createCheckoutSession(inv.token);
    expect(res).toEqual({ url: "https://checkout.stripe.com/test" });
    expect(mock.checkout.sessions.create).toHaveBeenCalledTimes(1);
  });
});
