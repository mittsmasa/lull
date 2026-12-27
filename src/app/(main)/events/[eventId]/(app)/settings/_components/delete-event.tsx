"use client";

import { useId, useState, useTransition } from "react";
import { FormField } from "@/app/(main)/_components/form-field";
import { deleteEvent } from "@/app/(main)/events/_actions";
import { Notice } from "@/components/lull/notice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ResponsiveModal,
  ResponsiveModalClose,
  ResponsiveModalContent,
  ResponsiveModalDescription,
  ResponsiveModalTitle,
  ResponsiveModalTrigger,
} from "@/components/ui/responsive-modal";
import { ACTION_UNSENT_MESSAGE, callAction } from "@/lib/call-action";
import { css } from "@/styled-system/css";

/**
 * 設定の一番下に離して置く削除（下書き・終了のときだけ）。
 * 戻せない操作なので、発表会の名前を入力して確定する（K2）。成功するとイベント一覧へ移る。
 */
export function DeleteEventSection({
  eventId,
  eventName,
}: {
  eventId: string;
  eventName: string;
}) {
  return (
    <section
      aria-labelledby="delete-event-heading"
      className={css({
        display: "flex",
        flexDirection: "column",
        alignItems: "flex-start",
        gap: "2.5",
        borderRadius: "10px",
        p: "4",
        shadow: "inset 0 0 0 1.5px var(--l-wine)",
      })}
    >
      <h2
        id="delete-event-heading"
        className={css({ fontWeight: "bold", fontSize: "base", color: "wine" })}
      >
        発表会を削除
      </h2>
      <p className={css({ color: "ink2", fontSize: "xs" })}>
        下書きか終了のときだけ削除できます。招待、回答、受領の記録もすべて消えます。
      </p>
      <DeleteEventDialog eventId={eventId} eventName={eventName} />
    </section>
  );
}

function DeleteEventDialog({
  eventId,
  eventName,
}: {
  eventId: string;
  eventName: string;
}) {
  const inputId = useId();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [mismatch, setMismatch] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const reset = () => {
    setTyped("");
    setMismatch(false);
    setError(null);
  };

  const handleDelete = () => {
    if (typed.trim() !== eventName.trim()) {
      setMismatch(true);
      document.getElementById(inputId)?.focus();
      return;
    }
    setError(null);
    startTransition(async () => {
      // 成功すると redirect で一覧へ移るため、戻ってくるのは失敗のときだけ
      const outcome = await callAction(() => deleteEvent(eventId));
      if (!outcome.sent) setError(ACTION_UNSENT_MESSAGE);
      else if (outcome.result?.error) setError(outcome.result.error);
    });
  };

  const mismatchMessage = mismatch
    ? `名前が一致しません。「${eventName}」と入力してください。`
    : undefined;

  return (
    <ResponsiveModal
      size="sm"
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <ResponsiveModalTrigger asChild>
        <Button variant="destructive">発表会を削除</Button>
      </ResponsiveModalTrigger>
      <ResponsiveModalContent>
        <form
          className={css({
            display: "flex",
            flexDirection: "column",
            gap: "3.5",
          })}
          onSubmit={(event) => {
            event.preventDefault();
            handleDelete();
          }}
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
            Delete
          </span>
          <ResponsiveModalTitle asChild>
            <h2
              className={css({
                fontWeight: "bold",
                color: "ink",
                fontSize: "lg",
                lineHeight: { md: "1.375" },
              })}
            >
              発表会を削除する
            </h2>
          </ResponsiveModalTitle>
          <ResponsiveModalDescription asChild>
            <div>
              <Notice title="元に戻せません">
                招待、回答、受領の記録もすべて消えます。下書きと終了の発表会だけ削除できます。
              </Notice>
            </div>
          </ResponsiveModalDescription>
          <FormField
            id={inputId}
            label="確認のため、発表会の名前を入力"
            error={mismatchMessage}
          >
            <Input
              value={typed}
              placeholder={eventName}
              autoComplete="off"
              onChange={(e) => {
                setTyped(e.target.value);
                setMismatch(false);
              }}
            />
          </FormField>
          {error && (
            <Notice title="削除できませんでした" live>
              {error}
            </Notice>
          )}
          <div
            className={css({
              display: "flex",
              flexDirection: { base: "column", md: "row-reverse" },
              gap: "2.5",
              justifyContent: { md: "flex-start" },
            })}
          >
            <Button
              type="submit"
              variant="destructive"
              disabled={isPending}
              aria-busy={isPending}
            >
              {isPending ? "削除しています…" : "削除する"}
            </Button>
            <ResponsiveModalClose asChild>
              <Button type="button" variant="quiet">
                キャンセル
              </Button>
            </ResponsiveModalClose>
          </div>
        </form>
      </ResponsiveModalContent>
    </ResponsiveModal>
  );
}
