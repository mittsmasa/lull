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
import { localStorageKeys, sessionStorageKeys } from "@/lib/hooks/storage-keys";
import { useLocalStorage } from "@/lib/hooks/use-local-storage";
import { useSessionStorage } from "@/lib/hooks/use-session-storage";
import { css } from "@/styled-system/css";
import { InviteTab, inviteLinkStyle } from "./invite-parts";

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
    <SheetContent variant="guestBottom">
      <HandArt art="moon" stars tone="wine" width={72} />
      <SheetTitle asChild>
        <h2
          className={css({ fontWeight: "bold", color: "ink", fontSize: "lg" })}
        >
          ホーム画面に追加しておきましょう
        </h2>
      </SheetTitle>
      <SheetDescription>当日、入場パスをすぐに開けます。</SheetDescription>
      {hasNativeInstall ? (
        <Button size="tall" width="full" onClick={onInstall}>
          ホーム画面に追加
        </Button>
      ) : isIos ? (
        <ol
          className={css({
            display: "flex",
            flexDirection: "column",
            gap: "2",
          })}
        >
          <li
            className={css({
              display: "flex",
              alignItems: "center",
              gap: "2.5",
            })}
          >
            <InviteTab>1</InviteTab>
            下の共有ボタンを押す
          </li>
          <li
            className={css({
              display: "flex",
              alignItems: "center",
              gap: "2.5",
            })}
          >
            <InviteTab>2</InviteTab>
            「ホーム画面に追加」を選ぶ
          </li>
        </ol>
      ) : (
        <p className={css({ fontSize: "13px" })}>
          ブラウザのメニューから「ホーム画面に追加」を選んでください。
        </p>
      )}
      <Button size="tall" variant="outline" width="full" onClick={onLater}>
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
  const [justAnswered, , clearJustAnswered] = useSessionStorage(
    sessionStorageKeys.inviteJustAnswered(token),
    "",
  );
  const [dismissed, setDismissed] = useLocalStorage(
    localStorageKeys.guestInstallDismissed(),
    "",
  );

  useEffect(() => {
    if (justAnswered !== "1" || !canSuggest) return;
    clearJustAnswered();
    if (dismissed === "1") return;
    setOpen(true);
  }, [justAnswered, canSuggest, dismissed, clearJustAnswered]);

  const later = () => {
    setDismissed("1");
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
        className={css(inviteLinkStyle, { alignSelf: "center" })}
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
