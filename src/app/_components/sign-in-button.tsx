"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

type SignInButtonProps = {
  callbackURL?: string;
  /** 招待状の券がある画面（G5）では副ボタンにする */
  variant?: "default" | "outline";
};

/**
 * Google へ移るまで数秒かかることがあるので、押したら移動中の表示にする。
 * 失敗したときは押せる状態に戻す。
 * Google から「戻る」で bfcache から戻ったときも戻す
 */
export function SignInButton({
  callbackURL,
  variant = "default",
}: SignInButtonProps) {
  const [redirecting, setRedirecting] = useState(false);

  useEffect(() => {
    const handlePageShow = (e: PageTransitionEvent) => {
      if (e.persisted) setRedirecting(false);
    };
    window.addEventListener("pageshow", handlePageShow);
    return () => window.removeEventListener("pageshow", handlePageShow);
  }, []);

  const handleSignIn = async () => {
    setRedirecting(true);
    // 成功時は better-auth が location を書き換えるので、戻るのは失敗だけ
    const { error } = await authClient.signIn.social({
      provider: "google",
      callbackURL: callbackURL ?? "/events",
    });
    if (error) setRedirecting(false);
  };

  return (
    <Button
      onClick={handleSignIn}
      size="lg"
      variant={variant}
      className="w-full"
      disabled={redirecting}
      aria-busy={redirecting || undefined}
    >
      {redirecting ? "Google に移動しています…" : "Google でログイン"}
    </Button>
  );
}
