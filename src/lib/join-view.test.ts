import { describe, expect, it } from "vite-plus/test";
import {
  type JoinView,
  type JoinViewInput,
  needsMembership,
  selectJoinBandEyebrow,
  selectJoinView,
} from "./join-view";

const ME = "user-me";
const OTHER = "user-other";

function inv(
  status: "pending" | "accepted" | "invalidated",
  eventStatus: "draft" | "published" | "ongoing" | "finished" = "published",
  acceptedByUserId: string | null = null,
): NonNullable<JoinViewInput["invitation"]> {
  return { status, eventStatus, acceptedByUserId };
}

describe("selectJoinView", () => {
  it.each<[string, JoinViewInput, JoinView]>([
    [
      "存在しないリンクは無効",
      { invitation: null, userId: ME, isMember: false },
      { kind: "invalid" },
    ],
    [
      "無効化されたリンクは無効",
      { invitation: inv("invalidated"), userId: null, isMember: false },
      { kind: "invalid" },
    ],
    [
      "無効化 × 終了は無効が先",
      {
        invitation: inv("invalidated", "finished"),
        userId: ME,
        isMember: true,
      },
      { kind: "invalid" },
    ],
    [
      "終了 × 未使用は期限切れ",
      { invitation: inv("pending", "finished"), userId: null, isMember: false },
      { kind: "expired" },
    ],
    [
      "終了 × 受諾した本人も期限切れ（既存の順を保つ）",
      {
        invitation: inv("accepted", "finished", ME),
        userId: ME,
        isMember: true,
      },
      { kind: "expired" },
    ],
    [
      "使用済み × 未ログインは使用済み",
      {
        invitation: inv("accepted", "published", OTHER),
        userId: null,
        isMember: false,
      },
      { kind: "used" },
    ],
    [
      "使用済み × メンバーでない別人は使用済み",
      {
        invitation: inv("accepted", "published", OTHER),
        userId: ME,
        isMember: false,
      },
      { kind: "used" },
    ],
    [
      "使用済み × 受諾した本人はホームへ",
      {
        invitation: inv("accepted", "published", ME),
        userId: ME,
        isMember: false,
      },
      { kind: "home" },
    ],
    [
      "使用済み × すでにメンバーの別人はホームへ",
      {
        invitation: inv("accepted", "ongoing", OTHER),
        userId: ME,
        isMember: true,
      },
      { kind: "home" },
    ],
    [
      "未使用 × 未ログインはフォーム",
      { invitation: inv("pending", "draft"), userId: null, isMember: false },
      { kind: "form", signedIn: false },
    ],
    [
      "未使用 × ログイン済みはフォーム",
      { invitation: inv("pending"), userId: ME, isMember: false },
      { kind: "form", signedIn: true },
    ],
    [
      "未使用 × すでにメンバーはホームへ",
      { invitation: inv("pending", "ongoing"), userId: ME, isMember: true },
      { kind: "home" },
    ],
  ])("%s", (_, input, expected) => {
    expect(selectJoinView(input)).toEqual(expected);
  });
});

describe("selectJoinBandEyebrow", () => {
  it.each<[string, boolean, string | null, string[]]>([
    [
      "未ログイン × 発行者あり",
      false,
      "森 由紀",
      ["出演者としての招待", "森 由紀さんから"],
    ],
    ["ログイン済み × 発行者あり", true, "森 由紀", ["森 由紀さんから"]],
    ["未ログイン × 発行者なし", false, null, ["出演者としての招待"]],
    ["ログイン済み × 発行者なし", true, null, ["出演者としての招待"]],
  ])("%s", (_, signedIn, inviterDisplayName, expected) => {
    expect(selectJoinBandEyebrow({ signedIn, inviterDisplayName })).toEqual(
      expected,
    );
  });
});

describe("needsMembership", () => {
  it.each<[string, JoinViewInput["invitation"], string | null, boolean]>([
    ["未ログインは引かない", inv("pending"), null, false],
    ["存在しないリンクは引かない", null, ME, false],
    ["無効は引かない", inv("invalidated"), ME, false],
    ["終了は引かない", inv("pending", "finished"), ME, false],
    ["受諾した本人は引かない", inv("accepted", "published", ME), ME, false],
    ["使用済み × 別人は引く", inv("accepted", "published", OTHER), ME, true],
    ["未使用 × ログイン済みは引く", inv("pending"), ME, true],
  ])("%s", (_, invitation, userId, expected) => {
    expect(needsMembership(invitation, userId)).toBe(expected);
  });
});
