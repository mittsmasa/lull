"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { authClient } from "@/lib/auth-client";

/** Google へ移り始めてから、移動が止まったとみなすまでの時間 */
const REDIRECT_TIMEOUT_MS = 10_000;

/**
 * Google ログインを始め、Google へ移る間は redirecting を true にする。
 * 次のときは false に戻し、もう一度押せるようにする。
 * - ログインの開始が error を返したとき、通信が切れて例外になったとき
 * - 移動を始めても、REDIRECT_TIMEOUT_MS のあいだページが残っているとき（中止ボタンなど）
 * - Google から「戻る」で bfcache から戻ったとき
 */
export function useGoogleSignIn(): {
  redirecting: boolean;
  signIn: (callbackURL: string) => Promise<void>;
} {
  const [redirecting, setRedirecting] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  const reset = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    setRedirecting(false);
  }, []);

  useEffect(() => {
    const handlePageShow = (e: PageTransitionEvent) => {
      if (e.persisted) reset();
    };
    window.addEventListener("pageshow", handlePageShow);
    return () => {
      window.removeEventListener("pageshow", handlePageShow);
      window.clearTimeout(timer.current);
    };
  }, [reset]);

  const signIn = useCallback(
    async (callbackURL: string) => {
      window.clearTimeout(timer.current);
      setRedirecting(true);
      try {
        // 成功時は better-auth が location を書き換える。移動が始まらなくても error は返らない
        const { error } = await authClient.signIn.social({
          provider: "google",
          callbackURL,
        });
        if (error) {
          reset();
          return;
        }
        timer.current = window.setTimeout(reset, REDIRECT_TIMEOUT_MS);
      } catch {
        // 通信が切れると better-fetch は error を返さず例外を投げる
        reset();
      }
    },
    [reset],
  );

  return { redirecting, signIn };
}
