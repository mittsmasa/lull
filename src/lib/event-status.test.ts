import { describe, expect, it } from "vite-plus/test";
import type { EventStatus } from "@/db/schema";
import {
  canCheckIn,
  canDeleteEvent,
  canEditEvent,
  canReceivePayment,
  type EventTab,
  selectEventTabState,
} from "./event-status";

describe("段階ごとに受け付ける操作", () => {
  // 段階名で引く。EVENT_STATUSES の並び順には依存しない
  it.each<[EventStatus, boolean, boolean, boolean, boolean]>([
    // status, checkIn, receivePayment, edit, delete
    ["draft", false, false, true, true],
    ["published", false, false, true, false],
    ["ongoing", true, true, false, false],
    ["finished", true, false, false, true],
  ])(
    "%s: 受付 %s / 会費受領 %s / 編集 %s / 削除 %s",
    (status, checkIn, receivePayment, edit, del) => {
      expect(canCheckIn(status)).toBe(checkIn);
      expect(canReceivePayment(status)).toBe(receivePayment);
      expect(canEditEvent(status)).toBe(edit);
      expect(canDeleteEvent(status)).toBe(del);
    },
  );
});

describe("selectEventTabState", () => {
  it.each<[EventTab, EventStatus, ReturnType<typeof selectEventTabState>]>([
    [
      "invitations",
      "draft",
      {
        kind: "locked",
        hint: "公開後",
        reason: "招待状を公開すると、ゲストの招待を作れます。",
      },
    ],
    ["invitations", "published", { kind: "open" }],
    ["invitations", "ongoing", { kind: "open" }],
    ["invitations", "finished", { kind: "open" }],
    [
      "reception",
      "draft",
      {
        kind: "locked",
        hint: "当日",
        reason: "開催を始めると、受付を開けます。",
      },
    ],
    [
      "reception",
      "published",
      {
        kind: "locked",
        hint: "当日",
        reason: "開催を始めると、受付を開けます。",
      },
    ],
    ["reception", "ongoing", { kind: "open", note: "開催中" }],
    ["reception", "finished", { kind: "open", note: "後追い" }],
  ])("%s タブ × %s", (tab, status, expected) => {
    expect(selectEventTabState(tab, status)).toEqual(expected);
  });

  it.each<[EventTab, EventStatus]>([
    ["home", "draft"],
    ["home", "finished"],
    ["program", "draft"],
    ["program", "ongoing"],
    ["performers", "draft"],
    ["performers", "finished"],
  ])("%s タブは %s でも押せる", (tab, status) => {
    expect(selectEventTabState(tab, status)).toEqual({ kind: "open" });
  });
});
