import { describe, expect, it } from "vite-plus/test";
import { eventPath, eventTabOfSegment } from "./event-routes";

describe("eventPath", () => {
  it("ホームは /events/:id", () => {
    expect(eventPath("e1")).toBe("/events/e1");
    expect(eventPath("e1", "home")).toBe("/events/e1");
  });

  it("タブと設定は直下のセグメント", () => {
    expect(eventPath("e1", "program")).toBe("/events/e1/program");
    expect(eventPath("e1", "reception")).toBe("/events/e1/reception");
    expect(eventPath("e1", "settings")).toBe("/events/e1/settings");
  });

  it("query を付けられる", () => {
    expect(eventPath("e1", "invitations", "filter=unpaid")).toBe(
      "/events/e1/invitations?filter=unpaid",
    );
  });
});

describe("eventTabOfSegment", () => {
  it("セグメントが無ければホーム", () => {
    expect(eventTabOfSegment(null)).toBe("home");
  });

  it("タブのセグメントからタブを引く", () => {
    expect(eventTabOfSegment("invitations")).toBe("invitations");
  });

  it("設定や知らないセグメントはタブではない", () => {
    expect(eventTabOfSegment("settings")).toBeNull();
    expect(eventTabOfSegment("unknown")).toBeNull();
  });
});
