import { describe, expect, it } from "vite-plus/test";
import { db } from "@/db";
import { invitations } from "@/db/schema";
import {
  addCompanion,
  addInvitation,
  createEvent,
} from "../../../tests/db/factories";
import { getConsumedSeats } from "./invitations";

// 集計・行の写し・見られる範囲は tests/oracles/queries.oracle.db.test.ts の法則 R1〜R5 が見る。
// ここには、座席の oracle（seats.oracle.db.test.ts）が owns する getConsumedSeats の、
// tx を executor に渡す経路と、同伴者の数え方を見るテストだけを残す。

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
