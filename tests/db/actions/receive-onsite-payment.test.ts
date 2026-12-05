import { describe, expect, it } from "vite-plus/test";
import { lookupInvitationByToken } from "@/app/(main)/events/[eventId]/(fullscreen)/reception/_actions";
import {
  addCompanion,
  addEventMember,
  addInvitation,
  createEvent,
  createUser,
} from "../factories";
import { loginAs } from "../helpers/auth";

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
