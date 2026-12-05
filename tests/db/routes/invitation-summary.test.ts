// 要約 API の返す中身は tests/oracles/invitation-summary.oracle.db.test.ts（法則 S1）が
// 守る。ここに残すのは、どの法則も見ていない Cache-Control ヘッダーだけ
import { describe, expect, it } from "vite-plus/test";
import { invitationsRoute } from "@/server/routes/invitations";
import {
  addEventMember,
  addInvitation,
  createEvent,
  createUser,
} from "../factories";

describe("GET /invitations/:token/summary", () => {
  it("名前・日時の変更や無効化をすぐ反映させるため、キャッシュさせない", async () => {
    const user = await createUser();
    const event = await createEvent({ status: "published" });
    const memberId = await addEventMember({
      eventId: event.id,
      userId: user.id,
      role: "organizer",
    });
    const inv = await addInvitation({ eventId: event.id, memberId });

    const res = await invitationsRoute.request(`/${inv.token}/summary`);

    expect(res.headers.get("Cache-Control")).toContain("no-store");
  });
});
