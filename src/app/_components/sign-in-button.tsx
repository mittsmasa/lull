"use client";

import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

type SignInButtonProps = {
  callbackURL?: string;
  /** 招待状の券がある画面（G5）では副ボタンにする */
  variant?: "default" | "outline";
};

export function SignInButton({
  callbackURL,
  variant = "default",
}: SignInButtonProps) {
  const handleSignIn = () => {
    authClient.signIn.social({
      provider: "google",
      callbackURL: callbackURL ?? "/dashboard",
    });
  };

  return (
    <Button
      onClick={handleSignIn}
      size="lg"
      variant={variant}
      className="w-full"
    >
      Google でログイン
    </Button>
  );
}
