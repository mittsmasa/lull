import { describe, expect, it } from "vite-plus/test";
import { invitationsRoute } from "@/server/routes/invitations";
import {
  addEventMember,
  addInvitation,
  createEvent,
  createUser,
} from "../factories";

async function setupInvitation(opts: {
  eventStatus: "draft" | "published" | "ongoing" | "finished";
  invitationStatus: "pending" | "accepted" | "declined";
  invalidated?: boolean;
}) {
  const user = await createUser();
  const event = await createEvent({
    status: opts.eventStatus,
    name: "酒気帯びピアノの会",
    startDatetime: "2027-02-13T19:00",
  });
  const memberId = await addEventMember({
    eventId: event.id,
    userId: user.id,
    role: "organizer",
  });
  return addInvitation({
    eventId: event.id,
    memberId,
    status: opts.invitationStatus,
    invalidatedAt: opts.invalidated ? 1 : undefined,
  });
}

function getSummary(token: string) {
  return invitationsRoute.request(`/${token}/summary`);
}

describe("GET /invitations/:token/summary", () => {
  it("公開中の未回答の招待: イベント名と開演日時を返し、キャッシュさせない", async () => {
    const inv = await setupInvitation({
      eventStatus: "published",
      invitationStatus: "pending",
    });

    const res = await getSummary(inv.token);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      eventName: "酒気帯びピアノの会",
      startDatetime: "2027-02-13T19:00",
    });
    expect(res.headers.get("Cache-Control")).toContain("no-store");
  });

  // 招待状ページがイベント名と日時を出している招待は、どちらも返す
  it.each([
    ["終了 × 出席", "finished", "accepted", false],
    ["無効化 × 出席", "published", "accepted", true],
  ] as const)(
    "%s: 名前と日時を返す",
    async (_, eventStatus, invitationStatus, invalidated) => {
      const inv = await setupInvitation({
        eventStatus,
        invitationStatus,
        invalidated,
      });

      const res = await getSummary(inv.token);

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        eventName: "酒気帯びピアノの会",
        startDatetime: "2027-02-13T19:00",
      });
    },
  );

  // 下書きの招待状ページ（準備中）は名前だけを出し、日時は出さない
  it("下書き: 名前だけを返し、日時は null にする", async () => {
    const inv = await setupInvitation({
      eventStatus: "draft",
      invitationStatus: "pending",
    });

    const res = await getSummary(inv.token);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      eventName: "酒気帯びピアノの会",
      startDatetime: null,
    });
  });

  // 招待状ページが「無効」（イベント名を出さない）を出す招待は返さない
  it.each([
    ["無効化 × 未回答", "pending"],
    ["無効化 × 欠席", "declined"],
  ] as const)("%s: 404 を返す", async (_, invitationStatus) => {
    const inv = await setupInvitation({
      eventStatus: "published",
      invitationStatus,
      invalidated: true,
    });

    const res = await getSummary(inv.token);

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });

  it("存在しない token: 404 を返す", async () => {
    const res = await getSummary("no-such-token");

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });
});
