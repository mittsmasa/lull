import type { JoinFormStatus } from "./join-form-view";

export const NAME_REQUIRED = "表示名を入力してください。";
export const NETWORK_FAILURE =
  "通信できませんでした。電波のよい場所で、もう一度参加してください。";

/** 表示名の入力を確かめる。前後の空白は落とす */
export function parseDisplayName(
  raw: string,
): { ok: true; name: string } | { ok: false; error: string } {
  const name = raw.trim();
  return name ? { ok: true, name } : { ok: false, error: NAME_REQUIRED };
}

/**
 * Google から戻った直後に自動で参加するか。
 * ログイン済みで、戻る前に参加待ちの印（"true"）を残したときだけ送る
 */
export function decideAutoJoin(input: {
  signedIn: boolean;
  pendingFlag: string;
  savedDisplayName: string;
}):
  | { kind: "none" }
  | { kind: "nameRequired"; error: string }
  | { kind: "join"; name: string } {
  if (!input.signedIn || input.pendingFlag !== "true") return { kind: "none" };
  const parsed = parseDisplayName(input.savedDisplayName);
  return parsed.ok
    ? { kind: "join", name: parsed.name }
    : { kind: "nameRequired", error: parsed.error };
}

/** 送信中、Google へ移動中、失敗の順に優先する */
export function selectJoinFormStatus(input: {
  isPending: boolean;
  redirecting: boolean;
  failure: string | undefined;
}): JoinFormStatus {
  if (input.isPending) return "joining";
  if (input.redirecting) return "redirecting";
  return input.failure ? "failed" : "idle";
}
