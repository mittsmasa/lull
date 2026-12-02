"use client";

import { useEffect } from "react";

const STORAGE_KEY = "lull-guest-token";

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
