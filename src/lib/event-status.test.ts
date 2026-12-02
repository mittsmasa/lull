import { describe, expect, it } from "vitest";
import { EVENT_STATUSES } from "@/db/schema";
import {
  canCheckIn,
  canDeleteEvent,
  canEditEvent,
  canReceivePayment,
  eventTabState,
} from "./event-status";

describe("canCheckIn", () => {
  it("ongoing と finished で true を返す", () => {
    expect(canCheckIn("ongoing")).toBe(true);
    expect(canCheckIn("finished")).toBe(true);
  });

  it("draft と published で false を返す", () => {
    expect(canCheckIn("draft")).toBe(false);
    expect(canCheckIn("published")).toBe(false);
  });

  it("全ステータスを網羅している", () => {
    expect(EVENT_STATUSES.map(canCheckIn)).toEqual([false, false, true, true]);
  });
});

describe("canReceivePayment", () => {
  it("ongoing でのみ true を返す", () => {
    expect(canReceivePayment("ongoing")).toBe(true);
  });

  it("finished では false を返す（会計は終了とともに締める）", () => {
    expect(canReceivePayment("finished")).toBe(false);
  });

  it("draft と published で false を返す", () => {
    expect(canReceivePayment("draft")).toBe(false);
    expect(canReceivePayment("published")).toBe(false);
  });
});

describe("canEditEvent / canDeleteEvent", () => {
  it("編集は下書きと公開中、削除は下書きと終了だけ", () => {
    expect(EVENT_STATUSES.map(canEditEvent)).toEqual([
      true,
      true,
      false,
      false,
    ]);
    expect(EVENT_STATUSES.map(canDeleteEvent)).toEqual([
      true,
      false,
      false,
      true,
    ]);
  });
});

describe("eventTabState", () => {
  it("下書きでは招待と受付が押せず、理由を返す", () => {
    expect(eventTabState("invitations", "draft")).toMatchObject({
      kind: "locked",
      hint: "公開後",
    });
    expect(eventTabState("reception", "draft")).toMatchObject({
      kind: "locked",
      hint: "当日",
    });
  });

  it("公開中は招待が押せ、受付はまだ押せない", () => {
    expect(eventTabState("invitations", "published")).toEqual({
      kind: "open",
    });
    expect(eventTabState("reception", "published").kind).toBe("locked");
  });

  it("開催中と終了の受付は押せ、段階の印を付ける", () => {
    expect(eventTabState("reception", "ongoing")).toEqual({
      kind: "open",
      note: "開催中",
    });
    expect(eventTabState("reception", "finished")).toEqual({
      kind: "open",
      note: "後追い",
    });
  });

  it("ホーム・プログラム・出演者はどの段階でも押せる", () => {
    for (const tab of ["home", "program", "performers"] as const) {
      for (const status of EVENT_STATUSES) {
        expect(eventTabState(tab, status)).toEqual({ kind: "open" });
      }
    }
  });
});
