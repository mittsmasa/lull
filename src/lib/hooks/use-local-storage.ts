"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { StorageKey } from "@/lib/hooks/storage-keys";

/**
 * localStorage を型安全に管理するカスタムフック。useSessionStorage の localStorage 版
 *
 * - キーは `localStorageKeys` のファクトリ関数から取得する（plain string は渡せない）
 * - useSyncExternalStore で SSR 安全に読み取る。別タブの変更は storage イベントで反映する
 */
export function useLocalStorage<T>(
  key: StorageKey<T>,
  fallback: T,
): [T, (value: T) => void, () => void] {
  const storage = typeof window !== "undefined" ? localStorage : null;
  const keyStr = key as string;

  const subscribe = useCallback((onChange: () => void) => {
    window.addEventListener("storage", onChange);
    return () => window.removeEventListener("storage", onChange);
  }, []);

  const getSnapshot = useCallback(
    () => storage?.getItem(keyStr) ?? null,
    [storage, keyStr],
  );
  const getServerSnapshot = useCallback(() => null, []);

  const raw = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const value = (raw ?? fallback) as T;

  const setValue = useCallback(
    (v: T) => storage?.setItem(keyStr, String(v)),
    [storage, keyStr],
  );
  const removeValue = useCallback(
    () => storage?.removeItem(keyStr),
    [storage, keyStr],
  );

  return [value, setValue, removeValue];
}
