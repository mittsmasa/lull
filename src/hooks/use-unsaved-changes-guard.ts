"use client";

import { useEffect } from "react";

export const UNSAVED_CHANGES_MESSAGE =
  "保存していない変更があります。このページを離れると変更は失われます。離れますか？";

/**
 * 未保存の変更があるまま画面を離れようとしたら知らせる。
 * - タブを閉じる・再読み込み・外へ移る: beforeunload（文言はブラウザが決める）
 * - アプリ内のリンク: クリックを capture で受け、確認で「キャンセル」なら移動を止める
 *
 * App Router には遷移を止める API が無いため、リンクのクリックで止める。
 * router.push など、リンクを介さない移動は止めない。
 */
export function useUnsavedChangesGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // 古いブラウザは returnValue が要る
      event.returnValue = "";
    };

    const onClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const anchor = (event.target as Element | null)?.closest?.("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      const url = new URL(anchor.href, window.location.href);
      // 外へ移るときは beforeunload が知らせる
      if (url.origin !== window.location.origin) return;
      if (
        url.pathname === window.location.pathname &&
        url.search === window.location.search
      ) {
        return;
      }
      if (!window.confirm(UNSAVED_CHANGES_MESSAGE)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty]);
}
