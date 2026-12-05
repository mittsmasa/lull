import { describe, expect, it } from "vite-plus/test";
import { db } from "@/db";
import { invitations } from "@/db/schema";
import {
  addCompanion,
  addEventMember,
  addInvitation,
  createEvent,
  createUser,
} from "../../../tests/db/factories";
import {
  countInvitationsIssuedBy,
  getCheckInSummary,
  getConsumedSeats,
  getInvitationByToken,
  getInvitationForAdmin,
  getInvitationsByEventId,
  getPaymentSummary,
  getReceptionRoster,
  getSeatSummary,
} from "./invitations";

describe("getConsumedSeats", () => {
  it("accepted の guest と companion を合算する。pending / declined は数えない", async () => {
    const event = await createEvent();
    const accepted = await addInvitation({
      eventId: event.id,
      status: "accepted",
    });
    await addCompanion({ invitationId: accepted.id });
    await addCompanion({ invitationId: accepted.id });
    await addInvitation({ eventId: event.id, status: "pending" });
    const declined = await addInvitation({
      eventId: event.id,
      status: "declined",
    });
    // declined に紐づく companion はカウントされない（実運用上は削除される想定だが念のため）
    await addCompanion({ invitationId: declined.id });

    const consumed = await getConsumedSeats(event.id);

    expect(consumed).toBe(1 + 2); // accepted guest + companions
  });

  it("他イベントの招待を含めない", async () => {
    const event = await createEvent();
    const other = await createEvent();
    await addInvitation({ eventId: other.id, status: "accepted" });

    expect(await getConsumedSeats(event.id)).toBe(0);
  });

  it("transaction を渡すと、その transaction 内でまだ commit していない出席も数える", async () => {
    const event = await createEvent();

    const consumed = await db.transaction(async (tx) => {
      await tx.insert(invitations).values({
        id: "inv-in-tx",
        token: "token-in-tx",
        eventId: event.id,
        status: "accepted",
        inviterDisplayName: "主催者",
      });
      return getConsumedSeats(event.id, tx);
    });

    expect(consumed).toBe(1);
  });
});

describe("getSeatSummary", () => {
  it("totalSeats から consumed を引いた値を remaining に返す", async () => {
    const event = await createEvent({ totalSeats: 10 });
    await addInvitation({ eventId: event.id, status: "accepted" });

    const summary = await getSeatSummary(event.id, 10);
    expect(summary).toEqual({ totalSeats: 10, consumed: 1, remaining: 9 });
  });

  it("totalSeats が null（無制限）のときは remaining = null", async () => {
    const event = await createEvent({ totalSeats: null });
    await addInvitation({ eventId: event.id, status: "accepted" });

    const summary = await getSeatSummary(event.id, null);
    expect(summary).toEqual({ totalSeats: null, consumed: 1, remaining: null });
  });
});

describe("getCheckInSummary", () => {
  it("accepted のみ集計、guest / companion の checkedIn を分けて返す", async () => {
    const event = await createEvent();
    const accepted1 = await addInvitation({
      eventId: event.id,
      status: "accepted",
      checkedIn: true,
      checkedInAt: 1000,
    });
    await addCompanion({
      invitationId: accepted1.id,
      checkedIn: true,
      checkedInAt: 1100,
    });
    await addCompanion({ invitationId: accepted1.id });
    const accepted2 = await addInvitation({
      eventId: event.id,
      status: "accepted",
    });
    await addCompanion({ invitationId: accepted2.id });
    // pending / declined は集計対象外
    await addInvitation({ eventId: event.id, status: "pending" });
    await addInvitation({ eventId: event.id, status: "declined" });

    const summary = await getCheckInSummary(event.id);
    expect(summary).toEqual({
      totalAccepted: 2,
      totalCompanions: 3,
      checkedInGuests: 1,
      checkedInCompanions: 1,
    });
  });
});

describe("getReceptionRoster: 発行者名", () => {
  it("inviterDisplayName は現在のメンバー名、削除済みならスナップショット名 + サフィックス", async () => {
    const user = await createUser();
    const event = await createEvent();
    const memberId = await addEventMember({
      eventId: event.id,
      userId: user.id,
      displayName: "現在の名前",
    });
    const active = await addInvitation({
      eventId: event.id,
      status: "accepted",
      memberId,
      inviterDisplayName: "発行時の名前",
    });
    const orphaned = await addInvitation({
      eventId: event.id,
      status: "accepted",
      memberId: null,
      inviterDisplayName: "削除された人",
    });

    const list = await getReceptionRoster(event.id, { scope: "all" });
    expect(list.find((r) => r.id === active.id)?.inviterDisplayName).toBe(
      "現在の名前",
    );
    expect(list.find((r) => r.id === orphaned.id)?.inviterDisplayName).toBe(
      "削除された人（削除済み）",
    );
  });
});

describe("getInvitationByToken / getInvitationsByEventId", () => {
  it("member 削除済みの招待は inviterDisplayName にスナップショット名 + サフィックスが入る", async () => {
    const user = await createUser();
    const event = await createEvent();
    const memberId = await addEventMember({
      eventId: event.id,
      userId: user.id,
      displayName: "現在の名前",
    });
    const inv = await addInvitation({
      eventId: event.id,
      memberId,
      inviterDisplayName: "発行時の名前",
    });

    // 現在のメンバー名で表示される
    const got1 = await getInvitationByToken(inv.token);
    expect(got1?.inviterDisplayName).toBe("現在の名前");

    // memberId を null（削除済み相当）にすると、スナップショット名 + サフィックス
    const inv2 = await addInvitation({
      eventId: event.id,
      memberId: null,
      inviterDisplayName: "削除された人",
    });
    const got2 = await getInvitationByToken(inv2.token);
    expect(got2?.inviterDisplayName).toBe("削除された人（削除済み）");

    const list = await getInvitationsByEventId(event.id);
    const found = list.find((r) => r.id === inv2.id);
    expect(found?.inviterDisplayName).toBe("削除された人（削除済み）");
  });

  it("getInvitationByToken: token が一致しなければ undefined", async () => {
    const got = await getInvitationByToken("nonexistent-token");
    expect(got).toBeUndefined();
  });
});

describe("getPaymentSummary", () => {
  it("懇親会参加人数（本人 + 同伴者）を集計する", async () => {
    const event = await createEvent({
      attendanceFee: 500,
      afterPartyEnabled: true,
      afterPartyFee: 1000,
    });
    // 本人参加 + 同伴者 1 名参加・1 名不参加、Stripe で ¥3,000 入金済み
    const inv1 = await addInvitation({
      eventId: event.id,
      status: "accepted",
      afterPartyAttendance: "attending",
      payments: [{ amount: 3000, receivedAt: 1000 }],
    });
    await addCompanion({ invitationId: inv1.id, afterPartyAttending: true });
    await addCompanion({ invitationId: inv1.id, afterPartyAttending: false });
    // 本人不参加（同伴者の参加フラグが残っていても数えない）、現金 ¥500 入金済み
    const inv2 = await addInvitation({
      eventId: event.id,
      status: "accepted",
      afterPartyAttendance: "declined",
      payments: [{ amount: 500, method: "cash", receivedAt: 2000 }],
    });
    await addCompanion({ invitationId: inv2.id, afterPartyAttending: true });
    // 未回答・未払い
    await addInvitation({ eventId: event.id, status: "pending" });
    // declined（懇親会回答が残っていても数えない）
    await addInvitation({
      eventId: event.id,
      status: "declined",
      afterPartyAttendance: "attending",
    });

    const summary = await getPaymentSummary(event.id);
    expect(summary).toEqual({
      afterPartyGuestCount: 1,
      afterPartyCompanionCount: 1,
      afterPartyTotalCount: 2,
    });
  });

  it("該当なしならすべて 0", async () => {
    const event = await createEvent();
    const summary = await getPaymentSummary(event.id);
    expect(summary).toEqual({
      afterPartyGuestCount: 0,
      afterPartyCompanionCount: 0,
      afterPartyTotalCount: 0,
    });
  });
});

describe("getInvitationForAdmin", () => {
  async function setup() {
    const event = await createEvent();
    const organizer = await createUser();
    const issuer = await createUser();
    const otherPerformer = await createUser();
    await addEventMember({
      eventId: event.id,
      userId: organizer.id,
      role: "organizer",
    });
    const issuerMemberId = await addEventMember({
      eventId: event.id,
      userId: issuer.id,
      role: "performer",
    });
    await addEventMember({
      eventId: event.id,
      userId: otherPerformer.id,
      role: "performer",
    });
    const invitation = await addInvitation({
      eventId: event.id,
      memberId: issuerMemberId,
      status: "accepted",
      guestName: "山田 太郎",
      checkedIn: true,
      checkedInAt: 1000,
    });
    await addCompanion({
      invitationId: invitation.id,
      name: "山田 花子",
      afterPartyAttending: true,
    });
    return { event, organizer, issuer, otherPerformer, invitation };
  }

  it("主催者は同じイベントの招待を来場状況と同伴者つきで開ける", async () => {
    const { event, organizer, invitation } = await setup();
    const detail = await getInvitationForAdmin({
      eventId: event.id,
      invitationId: invitation.id,
      userId: organizer.id,
    });
    expect(detail).toMatchObject({
      id: invitation.id,
      guestName: "山田 太郎",
      checkedIn: true,
      checkedInAt: 1000,
      companionCount: 1,
      afterPartyCompanionCount: 1,
      companions: [
        expect.objectContaining({
          name: "山田 花子",
          afterPartyAttending: true,
        }),
      ],
    });
  });

  it("発行した出演者は自分の招待を開ける", async () => {
    const { event, issuer, invitation } = await setup();
    const detail = await getInvitationForAdmin({
      eventId: event.id,
      invitationId: invitation.id,
      userId: issuer.id,
    });
    expect(detail?.id).toBe(invitation.id);
  });

  it("同じイベントのほかの出演者が発行した招待は null", async () => {
    const { event, otherPerformer, invitation } = await setup();
    expect(
      await getInvitationForAdmin({
        eventId: event.id,
        invitationId: invitation.id,
        userId: otherPerformer.id,
      }),
    ).toBeNull();
  });

  it("別イベントの invitationId は null（URL の eventId と合わない）", async () => {
    const { organizer, invitation } = await setup();
    const otherEvent = await createEvent();
    await addEventMember({
      eventId: otherEvent.id,
      userId: organizer.id,
      role: "organizer",
    });
    expect(
      await getInvitationForAdmin({
        eventId: otherEvent.id,
        invitationId: invitation.id,
        userId: organizer.id,
      }),
    ).toBeNull();
  });

  it("メンバーでない人は null", async () => {
    const { event, invitation } = await setup();
    const stranger = await createUser();
    expect(
      await getInvitationForAdmin({
        eventId: event.id,
        invitationId: invitation.id,
        userId: stranger.id,
      }),
    ).toBeNull();
  });
});

describe("countInvitationsIssuedBy", () => {
  it("その出演者が発行した招待を無効化も含めて数える。ほかの人と別イベントは数えない", async () => {
    const event = await createEvent();
    const other = await createEvent();
    const u1 = await createUser();
    const u2 = await createUser();
    const mine = await addEventMember({ eventId: event.id, userId: u1.id });
    const theirs = await addEventMember({ eventId: event.id, userId: u2.id });
    await addInvitation({ eventId: event.id, memberId: mine });
    await addInvitation({
      eventId: event.id,
      memberId: mine,
      invalidatedAt: 1,
    });
    await addInvitation({ eventId: event.id, memberId: theirs });
    await addInvitation({ eventId: other.id, memberId: mine });

    expect(await countInvitationsIssuedBy(event.id, mine)).toBe(2);
  });
});

describe("getReceptionRoster", () => {
  it("欠席・未回答・無効化も status と invalidated 付きで返し、他イベントは含めない", async () => {
    const event = await createEvent();
    const other = await createEvent();
    const accepted = await addInvitation({
      eventId: event.id,
      status: "accepted",
      guestName: "山田 太郎",
    });
    await addCompanion({
      invitationId: accepted.id,
      name: "山田 花子",
      afterPartyAttending: true,
    });
    const pending = await addInvitation({
      eventId: event.id,
      status: "pending",
    });
    const declined = await addInvitation({
      eventId: event.id,
      status: "declined",
      guestName: "山口 健一",
    });
    const invalidated = await addInvitation({
      eventId: event.id,
      status: "declined",
      invalidatedAt: 1000,
    });
    await addInvitation({ eventId: other.id, status: "accepted" });

    const roster = await getReceptionRoster(event.id, { scope: "all" });

    const byId = new Map(roster.map((r) => [r.id, r]));
    expect(roster).toHaveLength(4);
    expect(byId.get(accepted.id)).toMatchObject({
      status: "accepted",
      invalidated: false,
      companions: [{ name: "山田 花子", afterPartyAttending: true }],
    });
    expect(byId.get(pending.id)).toMatchObject({
      status: "pending",
      invalidated: false,
    });
    expect(byId.get(declined.id)).toMatchObject({
      status: "declined",
      invalidated: false,
    });
    expect(byId.get(invalidated.id)).toMatchObject({
      status: "declined",
      invalidated: true,
    });
  });

  it("own（終了後の出演者）: 出席の招待は全員分、出席以外は自分が発行したものだけ返す", async () => {
    const event = await createEvent({ status: "finished" });
    const me = await addEventMember({
      eventId: event.id,
      userId: (await createUser()).id,
      role: "performer",
    });
    const other = await addEventMember({
      eventId: event.id,
      userId: (await createUser()).id,
      role: "performer",
    });
    const othersAccepted = await addInvitation({
      eventId: event.id,
      memberId: other,
      status: "accepted",
    });
    const myPending = await addInvitation({
      eventId: event.id,
      memberId: me,
      status: "pending",
    });
    const myDeclined = await addInvitation({
      eventId: event.id,
      memberId: me,
      status: "declined",
    });
    // 他の出演者が発行した未回答・欠席・無効は見せない
    await addInvitation({
      eventId: event.id,
      memberId: other,
      status: "pending",
    });
    await addInvitation({
      eventId: event.id,
      memberId: other,
      status: "declined",
      guestName: "他の人の欠席",
    });
    await addInvitation({
      eventId: event.id,
      memberId: other,
      status: "declined",
      invalidatedAt: 1000,
    });

    const roster = await getReceptionRoster(event.id, {
      scope: "own",
      memberId: me,
    });

    expect(roster.map((r) => r.id).sort()).toEqual(
      [othersAccepted.id, myPending.id, myDeclined.id].sort(),
    );
  });
});
