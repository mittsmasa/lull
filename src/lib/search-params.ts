/**
 * 画面の中の状態（編集パネルの開閉、絞り込み）を URL の検索部分に置く。
 * サーバーを呼ばずに URL だけを変える（Next.js の useSearchParams は history の変更に追従する）
 */

/** いまの検索部分に update を重ねた文字列（先頭の ? 付き、空なら ""）。null は消す */
export function mergeSearch(
  current: string,
  update: Record<string, string | null>,
): string {
  const params = new URLSearchParams(current);
  for (const [key, value] of Object.entries(update)) {
    if (value === null || value === "") params.delete(key);
    else params.set(key, value);
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

/** URL の検索部分だけを書き換える。開くは push（戻るで閉じる）、閉じる・絞り込みは replace */
export function setSearchParams(
  update: Record<string, string | null>,
  mode: "push" | "replace" = "replace",
): void {
  const search = mergeSearch(window.location.search, update);
  const url = `${window.location.pathname}${search}${window.location.hash}`;
  if (mode === "push") window.history.pushState(null, "", url);
  else window.history.replaceState(null, "", url);
}
