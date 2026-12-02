import { authClient } from "@/lib/auth-client";

/**
 * ログアウトしてトップへ戻る。
 * セッションは `use cache: private` でブラウザに保持されるため、soft navigation だと
 * 残ったセッションが読まれうる。リロードを挟んで確実に捨てる。
 */
export async function signOutAndReload() {
  await authClient.signOut();
  window.location.href = "/";
}
