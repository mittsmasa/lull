"use client";

import { unstable_rethrow } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { acceptPerformerInvitation } from "@/app/join/[token]/_actions";
import { authClient } from "@/lib/auth-client";
import { sessionStorageKeys } from "@/lib/hooks/storage-keys";
import { useSessionStorage } from "@/lib/hooks/use-session-storage";
import {
  decideAutoJoin,
  NETWORK_FAILURE,
  parseDisplayName,
  selectJoinFormStatus,
} from "./join-form-state";
import { type JoinFormEvent, JoinFormView } from "./join-form-view";

type JoinFormProps = {
  token: string;
  defaultDisplayName: string;
  signedIn: boolean;
  email?: string;
  event: JoinFormEvent;
};

/**
 * 出演者の参加フォーム。
 * 未ログインなら表示名を sessionStorage に残して Google へ行き、戻ったら自動で参加する。
 * 失敗は toast で流さず、フォームの中に理由とやり直しのボタンを出す
 */
export function JoinForm({
  token,
  defaultDisplayName,
  signedIn,
  email,
  event,
}: JoinFormProps) {
  const [savedDisplayName, setSavedDisplayName] = useSessionStorage(
    sessionStorageKeys.joinDisplayName(token),
    defaultDisplayName,
  );
  const [pendingFlag, setPendingFlag, removePendingFlag] = useSessionStorage(
    sessionStorageKeys.joinPending(token),
    "",
  );

  const [displayName, setDisplayName] = useState(defaultDisplayName);
  const [nameError, setNameError] = useState<string>();
  const [failure, setFailure] = useState<string>();
  const [isPending, startTransition] = useTransition();
  const autoJoinTriggered = useRef(false);

  const submitJoin = useCallback(
    (name: string) => {
      setFailure(undefined);
      startTransition(async () => {
        try {
          const result = await acceptPerformerInvitation(token, name);
          // 成功時は redirect されるため、ここに来るのは失敗だけ
          if (result?.error) setFailure(result.error);
        } catch (e) {
          // 成功時の redirect は Next の内部エラーとして届くので、通信失敗にせず投げ直す
          unstable_rethrow(e);
          setFailure(NETWORK_FAILURE);
        }
      });
    },
    [token],
  );

  // Google から戻った直後の自動参加。ref ガードで 1 回だけ送る
  useEffect(() => {
    if (autoJoinTriggered.current) return;
    const decision = decideAutoJoin({
      signedIn,
      pendingFlag,
      savedDisplayName,
    });
    if (decision.kind === "none") return;

    autoJoinTriggered.current = true;
    removePendingFlag();
    // 失敗してもやり直せるよう、入れた表示名を戻しておく
    setDisplayName(savedDisplayName);
    if (decision.kind === "nameRequired") {
      setNameError(decision.error);
      return;
    }
    submitJoin(decision.name);
  }, [signedIn, pendingFlag, savedDisplayName, removePendingFlag, submitJoin]);

  const handleSubmit = () => {
    const parsed = parseDisplayName(displayName);
    if (!parsed.ok) {
      setNameError(parsed.error);
      return;
    }
    const { name } = parsed;
    setNameError(undefined);
    if (signedIn) {
      submitJoin(name);
      return;
    }
    setSavedDisplayName(name);
    setPendingFlag("true");
    authClient.signIn.social({
      provider: "google",
      callbackURL: `/join/${token}`,
    });
  };

  const status = selectJoinFormStatus({ isPending, failure });

  return (
    <JoinFormView
      signedIn={signedIn}
      event={event}
      email={email}
      displayName={displayName}
      onDisplayNameChange={(value) => {
        setDisplayName(value);
        if (nameError && value.trim()) setNameError(undefined);
      }}
      onSubmit={handleSubmit}
      status={status}
      nameError={nameError}
      failure={failure}
    />
  );
}
