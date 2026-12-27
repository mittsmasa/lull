"use client";

import { useId, useState } from "react";
import { toast } from "sonner";
import { createGuestInvitation } from "@/app/(main)/events/[eventId]/(app)/(tabbed)/invitations/_actions";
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
  formatGuestInvitationCopy,
  guestInvitationCopiedMessage,
} from "@/lib/invitation-copy";
import { buildShareUrl } from "@/lib/share-url";
import { css } from "@/styled-system/css";

const HINT =
  "あなたの一覧で見分けるための名前です。回答があれば、回答者の名前に置き換わります。";

/**
 * 招待を作る。「宛名を入れる → リンクがコピーされる」の 1 手。宛名は任意。
 * iOS Safari のクリップボードは操作の直下での呼び出しを要求するため、
 * onSubmit から直接 copyTextFromPromise を呼び、発行を待つ Promise を渡す
 */
export function IssueInvitationForm({
  eventId,
  layout,
  onDone,
}: {
  eventId: string;
  /** inline: PC の見出しの横（出演者）、sheet: シートの中 */
  layout: "inline" | "sheet";
  onDone?: () => void;
}) {
  const id = useId();
  const inputId = `${id}-name`;
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const guestName =
      String(new FormData(form).get("guestName") ?? "").trim() || null;
    setError(null);
    setIsPending(true);
    // コピーの失敗と混ざらないよう、発行の失敗は理由を別に持つ
    let issueError: string | null = null;
    try {
      await copyTextFromPromise(async () => {
        const outcome = await callAction(() =>
          createGuestInvitation(eventId, guestName ?? undefined),
        );
        if (!outcome.sent) {
          issueError = ACTION_UNSENT_MESSAGE;
          throw new Error(issueError);
        }
        const { result } = outcome;
        if ("error" in result) {
          issueError = result.error;
          throw new Error(issueError);
        }
        return formatGuestInvitationCopy({
          url: buildShareUrl(`/i/${result.token}`),
          guestName,
          status: "pending",
        });
      });
      toast.success(
        guestInvitationCopiedMessage({ guestName, status: "pending" }),
      );
      form.reset();
      onDone?.();
    } catch (e) {
      setError(
        issueError ??
          (e instanceof Error ? e.message : "招待リンクを作れませんでした"),
      );
    } finally {
      setIsPending(false);
    }
  };

  const errorId = `${inputId}-error`;
  const hintId = `${inputId}-hint`;

  if (layout === "inline") {
    return (
      <form
        onSubmit={handleSubmit}
        className={css({
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-end",
          gap: "1",
        })}
      >
        <div
          className={css({ display: "flex", alignItems: "center", gap: "3" })}
        >
          <Label htmlFor={inputId} variant="hidden">
            宛名（任意）
          </Label>
          <div className={css({ display: "flex", w: "60" })}>
            <Input
              id={inputId}
              name="guestName"
              maxLength={100}
              autoComplete="off"
              placeholder="宛名（任意）"

              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              title={HINT}
            />
          </div>
          <Button type="submit" disabled={isPending}>
            {isPending ? "作っています…" : "リンクを作ってコピー"}
          </Button>
        </div>
        {error && <FieldError id={errorId}>{error}</FieldError>}
      </form>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className={css({ display: "flex", flexDirection: "column", gap: "3.5" })}
    >
      <div
        className={css({ display: "flex", flexDirection: "column", gap: "1" })}
      >
        <Label htmlFor={inputId}>宛名（任意）</Label>
        <Input
          id={inputId}
          name="guestName"
          maxLength={100}
          autoComplete="off"
          placeholder="例: 田中さん"
          aria-invalid={error ? true : undefined}
          aria-describedby={[hintId, error && errorId]
            .filter(Boolean)
            .join(" ")}
        />
        {error && <FieldError id={errorId}>{error}</FieldError>}
        <p id={hintId} className={css({ color: "ink2", fontSize: "xs" })}>
          {HINT}
        </p>
      </div>
      <Button type="submit" size="lg" disabled={isPending} width="full">
        {isPending ? "作っています…" : "リンクを作ってコピー"}
      </Button>
    </form>
  );
}

/** 招待を作るダイアログ（モバイルは下からのシート、PC は中央のダイアログ） */
export function IssueInvitationDialog({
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
            New invitation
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
              招待を作る
            </h2>
          </ResponsiveModalTitle>
          <ResponsiveModalDescription asChild>
            <p className={css({ srOnly: true })}>
              宛名を入れてリンクを作ると、招待文がコピーされます
            </p>
          </ResponsiveModalDescription>
          <IssueInvitationForm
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
