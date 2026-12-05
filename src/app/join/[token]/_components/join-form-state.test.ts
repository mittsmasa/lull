import { describe, expect, it } from "vite-plus/test";
import {
  decideAutoJoin,
  NAME_REQUIRED,
  parseDisplayName,
  selectJoinFormStatus,
} from "./join-form-state";

describe("parseDisplayName", () => {
  it("空白だけの名前は入力エラーにする", () => {
    expect(parseDisplayName("  ")).toEqual({ ok: false, error: NAME_REQUIRED });
  });

  it("前後の空白を落とした名前を返す", () => {
    expect(parseDisplayName(" 山田 ")).toEqual({ ok: true, name: "山田" });
  });
});

describe("decideAutoJoin: Google から戻った直後", () => {
  const base = {
    signedIn: true,
    pendingFlag: "true",
    savedDisplayName: "山田",
  };

  it("参加待ちの印があれば、残した名前で参加する", () => {
    expect(decideAutoJoin(base)).toEqual({ kind: "join", name: "山田" });
  });

  it("未ログインなら送らない", () => {
    expect(decideAutoJoin({ ...base, signedIn: false })).toEqual({
      kind: "none",
    });
  });

  it("参加待ちの印がなければ送らない", () => {
    expect(decideAutoJoin({ ...base, pendingFlag: "" })).toEqual({
      kind: "none",
    });
  });

  it("残した名前が空なら送らず入力エラーにする", () => {
    expect(decideAutoJoin({ ...base, savedDisplayName: " " })).toEqual({
      kind: "nameRequired",
      error: NAME_REQUIRED,
    });
  });
});

describe("selectJoinFormStatus", () => {
  it("送信中は失敗の表示より優先する", () => {
    expect(selectJoinFormStatus({ isPending: true, failure: "x" })).toBe(
      "joining",
    );
  });

  it("失敗の理由があれば failed", () => {
    expect(selectJoinFormStatus({ isPending: false, failure: "x" })).toBe(
      "failed",
    );
  });

  it("どちらもなければ idle", () => {
    expect(selectJoinFormStatus({ isPending: false, failure: undefined })).toBe(
      "idle",
    );
  });
});
