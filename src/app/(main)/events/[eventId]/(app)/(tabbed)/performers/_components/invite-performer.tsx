"use client";

import { useId, useState } from "react";
import { toast } from "sonner";
import { createPerformerInvitation } from "@/app/(main)/events/[eventId]/(app)/(tabbed)/performers/_actions";
import { FieldError } from "@/components/lull/notice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ResponsiveModal,
  ResponsiveModalContent,
  ResponsiveModalDescription,
  ResponsiveModalTitle,
} from "@/components/ui/responsive-modal";
import { ACTION_UNSENT_MESSAGE, callAction } from "@/lib/call-action";
import { copyTextFromPromise } from "@/lib/clipboard";
import {
  formatPerformerInvitationCopy,
  performerInvitationCopiedMessage,
} from "@/lib/invitation-copy";
import { buildShareUrl } from "@/lib/share-url";
import { css } from "@/styled-system/css";

const HINT =
  "相手は参加するときに表示名を直せます。招待リンクは開催前まで作れます。";

/**
 * 出演者を招く欄。表示名を入れて「リンクを作ってコピー」の 1 手。
 * PC は一覧の下にインライン、モバイルは下からのシートに入れる。
 *
 * iOS Safari のクリップボードは操作の直下での呼び出しを要求するため、
 * onSubmit から直接 copyTextFromPromise を呼び、発行を待つ Promise を渡す
 */
export function InvitePerformerForm({
  eventId,
  layout,
  inputRef,
  onDone,
}: {
  eventId: string;
  layout: "inline" | "sheet";
  inputRef?: React.Ref<HTMLInputElement>;
  onDone?: () => void;
}) {
  const id = useId();
  const inputId = `${id}-name`;
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const displayName = String(formData.get("displayName") ?? "").trim();
    if (!displayName) {
      setError("相手の表示名を入れてください。");
      return;
    }
    setError(null);
    setIsPending(true);
    // コピーの失敗と混ざらないよう、発行の失敗は理由を別に持つ
    let issueError: string | null = null;
    try {
      await copyTextFromPromise(async () => {
        const outcome = await callAction(() =>
          createPerformerInvitation(eventId, null, formData),
        );
        if (!outcome.sent) {
          issueError = ACTION_UNSENT_MESSAGE;
          throw new Error(issueError);
        }
        const { result } = outcome;
        if (!result || "error" in result) {
          issueError = result?.error ?? "招待リンクを作れませんでした";
          throw new Error(issueError);
        }
        const url = buildShareUrl(`/join/${result.token}`);
        return formatPerformerInvitationCopy({ url, displayName });
      });
      toast.success(performerInvitationCopiedMessage(displayName));
      form.reset();
      onDone?.();
    } catch (e) {
      // 入力は消さず、欄のそばに理由を出す
      setError(
        issueError ??
          (e instanceof Error ? e.message : "招待リンクを作れませんでした"),
      );
    } finally {
      setIsPending(false);
    }
  };

  const field = (
    <div
      className={css({
        display: "flex",
        minW: "0",
        flex: "1",
        flexDirection: "column",
        gap: "1",
      })}
    >
      <Label htmlFor={inputId}>
        相手の表示名
        <span
          className={css({
            fontWeight: "medium",
            color: "wine",
            fontSize: "xs",
          })}
        >
          ※必須
        </span>
      </Label>
      <Input
        ref={inputRef}
        id={inputId}
        name="displayName"
        maxLength={50}
        autoComplete="off"
        placeholder="例: 小林 拓也"
        aria-invalid={error ? true : undefined}
        // 補足は送信ボタンの下に出すため FormField を使わず、ここで指す
        aria-describedby={
          error ? `${inputId}-error ${inputId}-hint` : `${inputId}-hint`
        }
      />
    </div>
  );

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className={css({ display: "flex", flexDirection: "column", gap: "2.5" })}
    >
      <div
        className={css(
          { display: "flex", gap: "3" },
          layout === "inline"
            ? { alignItems: "flex-end" }
            : { flexDirection: "column" },
        )}
      >
        {field}
        <Button
          type="submit"
          disabled={isPending}
          size={layout === "sheet" ? "lg" : "default"}
          width={layout === "sheet" ? "full" : "auto"}
        >
          {isPending ? "作っています…" : "リンクを作ってコピー"}
        </Button>
      </div>
      {error && <FieldError id={`${inputId}-error`}>{error}</FieldError>}
      <p
        id={`${inputId}-hint`}
        className={css({ color: "ink2", fontSize: "xs" })}
      >
        {HINT}
      </p>
    </form>
  );
}

/** 「出演者を招く」ダイアログ（モバイルは下からのシート、PC は中央のダイアログ） */
export function InvitePerformerDialog({
  eventId,
  open,
  onOpenChange,
}: {
  eventId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <ResponsiveModal open={open} onOpenChange={onOpenChange} size="sm">
      <ResponsiveModalContent>
        <div
          className={css({
            display: "flex",
            flexDirection: "column",
            gap: "3.5",
          })}
        >
          <span
            aria-hidden="true"
            className={css({
              textStyle: "cond",
              fontSize: "15px",
              color: "wine",
              letterSpacing: "0.04em",
            })}
          >
            New performer
          </span>
          <ResponsiveModalTitle asChild>
            <h2
              className={css({
                fontWeight: "bold",
                color: "ink",
                fontSize: "xl",
                lineHeight: { md: "1.375" },
              })}
            >
              出演者を招く
            </h2>
          </ResponsiveModalTitle>
          <ResponsiveModalDescription asChild>
            <p className={css({ srOnly: true })}>
              表示名を入れてリンクを作ると、招待文がコピーされます
            </p>
          </ResponsiveModalDescription>
          <InvitePerformerForm
            eventId={eventId}
            layout="sheet"
            onDone={() => onOpenChange(false)}
          />
          <Button
            variant="quiet"
            width="full"
            onClick={() => onOpenChange(false)}
          >
            キャンセル
          </Button>
        </div>
      </ResponsiveModalContent>
    </ResponsiveModal>
  );
}
