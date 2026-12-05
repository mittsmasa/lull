import { describe, expect, it } from "vite-plus/test";
import { db } from "@/db";
import { invitations } from "@/db/schema";
import { createEvent } from "../../../tests/db/factories";
import { getConsumedSeats } from "./invitations";

// 集計・行の写し・見られる範囲は tests/oracles/queries.oracle.db.test.ts の法則 R1〜R5 が見る。
// ここには、座席の oracle（seats.oracle.db.test.ts）が owns する getConsumedSeats の、
// tx を executor に渡す経路を見るテストだけを残す（法則の履歴は tx を通らないため）。

describe("getConsumedSeats", () => {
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
