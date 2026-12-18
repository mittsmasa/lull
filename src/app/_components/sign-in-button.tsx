"use client";

import { Button } from "@/components/ui/button";
import { useGoogleSignIn } from "@/lib/hooks/use-google-sign-in";

type SignInButtonProps = {
  callbackURL?: string;
  /** 招待状の券がある画面（G5）では副ボタンにする */
  variant?: "default" | "outline";
};

/** Google へ移るまで数秒かかることがあるので、押したら移動中の表示にする */
export function SignInButton({
  callbackURL,
  variant = "default",
}: SignInButtonProps) {
  const { redirecting, signIn } = useGoogleSignIn();

  return (
    <Button
      onClick={() => signIn(callbackURL ?? "/events")}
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
