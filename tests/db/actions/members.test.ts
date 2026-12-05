import { describe, expect, it } from "vite-plus/test";
import { createPerformerInvitation } from "@/app/(main)/events/[eventId]/(app)/(tabbed)/performers/_actions";
import { addEventMember, createEvent, createUser } from "../factories";
import { loginAs } from "../helpers/auth";

// 段階・権限・効果は tests/oracles/guards.oracle.db.test.ts（G1〜G4）が見る。
// guards oracle は空の表示名を生成しないので、表示名の検証だけここに残す

describe("createPerformerInvitation", () => {
  it("displayName が空ならバリデーションエラー", async () => {
    const user = await createUser();
    const event = await createEvent({ status: "published" });
    await addEventMember({
      eventId: event.id,
      userId: user.id,
      role: "organizer",
      displayName: "主催者",
    });
    loginAs(user);
    const form = new FormData();
    form.set("displayName", "  ");
    const result = await createPerformerInvitation(event.id, null, form);
    expect(result).toMatchObject({
      error: expect.stringContaining("表示名"),
      fields: { displayName: "  " },
    });
  });
});
