"use client";

import { useEffect } from "react";

const STORAGE_KEY = "lull-guest-token";

/** 同じタブで token を忘れたときに、トップの表示を描き直すための購読者 */
const listeners = new Set<() => void>();

export function SaveGuestToken({ token }: { token: string }) {
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, token);
    } catch {
      // 保存できない環境ではトップの導線が出ないだけで済む
    }
  }, [token]);

  return null;
}

export function getGuestToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

/**
 * 端末に覚えている token を忘れる。保存中の値が token と同じときだけ消す
 * （古い token への応答で、あとから保存した別の token を消さないため）
 */
export function forgetGuestToken(token: string): void {
  try {
    if (localStorage.getItem(STORAGE_KEY) !== token) return;
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    return;
  }
  for (const listener of listeners) listener();
}

/** useSyncExternalStore 用。forgetGuestToken で変わったことを知らせる */
export function subscribeGuestToken(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
