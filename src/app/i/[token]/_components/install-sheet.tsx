"use client";

import { useEffect, useState } from "react";
import { HandArt } from "@/components/lull/hand-art";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { useIsIos } from "@/hooks/use-is-ios";
import { useMediaQuery } from "@/hooks/use-media-query";
import { usePwaInstall } from "@/hooks/use-pwa-install";
import { InviteTab, inviteLinkClass } from "./invite-parts";

/** 初回の回答直後かどうか（回答シートを閉じて招待状に戻ったあとに読む） */
const JUST_ANSWERED_KEY = "lull-just-answered";
/** 断ったら二度と自動では出さない（旧バナーと同じキー） */
const DISMISS_KEY = "lull-pwa-dismissed-guest";

function safeGet(storage: () => Storage, key: string): string | null {
  try {
    return storage().getItem(key);
  } catch {
    return null;
  }
}

function safeSet(storage: () => Storage, key: string, value: string | null) {
  try {
    if (value === null) storage().removeItem(key);
    else storage().setItem(key, value);
  } catch {
    // プライベートブラウズ等で保存できなくても、案内が出ないだけで済む
  }
}

/** 初回の回答を送った直後であることを、次に描く招待状へ伝える */
export function markJustAnswered(token: string) {
  safeSet(() => sessionStorage, JUST_ANSWERED_KEY, token);
}

/** ホーム画面に追加できる端末か（PC では出さない） */
function useCanSuggestInstall() {
  const isMobile = useMediaQuery("(max-width: 1023px)");
  const { hasNativeInstall, showManualGuide, isInstalled, promptInstall } =
    usePwaInstall();
  const available = !isInstalled && (hasNativeInstall || showManualGuide);
  return { canSuggest: isMobile && available, hasNativeInstall, promptInstall };
}

function InstallSheetContent({
  hasNativeInstall,
  onInstall,
  onLater,
}: {
  hasNativeInstall: boolean;
  onInstall: () => void;
  onLater: () => void;
}) {
  const isIos = useIsIos();
  return (
    <SheetContent
      side="bottom"
      showCloseButton={false}
      className="gap-3 border-0 bg-paper p-[22px] pb-[max(22px,env(safe-area-inset-bottom))]"
    >
      <HandArt art="moon" stars tone="wine" width={72} />
      <SheetTitle className="text-ink text-lg">
        ホーム画面に追加しておきましょう
      </SheetTitle>
      <SheetDescription>当日、入場パスをすぐに開けます。</SheetDescription>
      {hasNativeInstall ? (
        <Button size="invite" className="w-full" onClick={onInstall}>
          ホーム画面に追加
        </Button>
      ) : isIos ? (
        <ol className="flex flex-col gap-2">
          <li className="flex items-center gap-2.5">
            <InviteTab>1</InviteTab>
            下の共有ボタンを押す
          </li>
          <li className="flex items-center gap-2.5">
            <InviteTab>2</InviteTab>
            「ホーム画面に追加」を選ぶ
          </li>
        </ol>
      ) : (
        <p className="text-[13px]">
          ブラウザのメニューから「ホーム画面に追加」を選んでください。
        </p>
      )}
      <Button
        size="invite"
        variant="outline"
        className="w-full"
        onClick={onLater}
      >
        あとで
      </Button>
    </SheetContent>
  );
}

/**
 * G4 ホーム画面に追加。
 * 初回の出席回答の直後に一度だけ下から出す。断ったら自動では出さず、
 * 招待状の小さなリンク（InstallLink）から開けるようにしておく。PC では出さない
 */
export function InstallSheet({ token }: { token: string }) {
  const { canSuggest, hasNativeInstall, promptInstall } =
    useCanSuggestInstall();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (safeGet(() => sessionStorage, JUST_ANSWERED_KEY) !== token) return;
    if (!canSuggest) return;
    safeSet(() => sessionStorage, JUST_ANSWERED_KEY, null);
    if (safeGet(() => localStorage, DISMISS_KEY) === "1") return;
    setOpen(true);
  }, [token, canSuggest]);

  const later = () => {
    safeSet(() => localStorage, DISMISS_KEY, "1");
    setOpen(false);
  };

  return (
    <Sheet open={open} onOpenChange={(o) => (o ? setOpen(true) : later())}>
      <InstallSheetContent
        hasNativeInstall={hasNativeInstall}
        onInstall={() => {
          void promptInstall();
          setOpen(false);
        }}
        onLater={later}
      />
    </Sheet>
  );
}

/** 招待状の小さなリンク。断ったあとも、ここからいつでも開ける */
export function InstallLink() {
  const { canSuggest, hasNativeInstall, promptInstall } =
    useCanSuggestInstall();
  const [open, setOpen] = useState(false);
  if (!canSuggest) return null;
  return (
    <>
      <button
        type="button"
        className={`${inviteLinkClass} self-center`}
        onClick={() => setOpen(true)}
      >
        ホーム画面に追加すると当日すぐ開けます
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        <InstallSheetContent
          hasNativeInstall={hasNativeInstall}
          onInstall={() => {
            void promptInstall();
            setOpen(false);
          }}
          onLater={() => setOpen(false)}
        />
      </Sheet>
    </>
  );
}
