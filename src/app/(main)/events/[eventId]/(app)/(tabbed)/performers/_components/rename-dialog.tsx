"use client";

import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { updateDisplayName } from "@/app/(main)/events/[eventId]/(app)/(tabbed)/performers/_actions";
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

/** 自分の表示名を変える。失敗しても入力は残し、欄のそばに理由を出す */
export function RenameDialog({
  eventId,
  currentName,
  open,
  onOpenChange,
}: {
  eventId: string;
  currentName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const inputId = useId();
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(async () => {
      const outcome = await callAction(() =>
        updateDisplayName(eventId, null, formData),
      );
      if (!outcome.sent) {
        setError(ACTION_UNSENT_MESSAGE);
        return;
      }
      if (outcome.result?.error) {
        setError(outcome.result.error);
        return;
      }
      setError(null);
      toast.success("表示名を変えました");
      onOpenChange(false);
    });
  };

  return (
    <ResponsiveModal
      open={open}
      onOpenChange={(next) => {
        if (!next) setError(null);
        onOpenChange(next);
      }}
      size="sm"
    >
      <ResponsiveModalContent>
        <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
          <ResponsiveModalTitle asChild>
            <h2 className="font-bold text-ink text-xl md:text-lg">
              名前を変える
            </h2>
          </ResponsiveModalTitle>
          <ResponsiveModalDescription asChild>
            <p className="text-[13px] text-ink2">
              この発表会のプログラムと招待状に出る名前です。
            </p>
          </ResponsiveModalDescription>
          <div className="flex flex-col gap-1">
            <Label htmlFor={inputId} className="gap-1">
              表示名
              <span className="font-medium text-wine text-xs">※必須</span>
            </Label>
            <Input
              id={inputId}
              name="displayName"
              maxLength={50}
              defaultValue={currentName}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${inputId}-error` : undefined}
            />
            {error && <FieldError id={`${inputId}-error`}>{error}</FieldError>}
          </div>
          <div className="flex flex-col gap-2.5 md:flex-row-reverse">
            <Button
              type="submit"
              disabled={isPending}
              className="w-full md:w-auto"
            >
              {isPending ? "保存しています…" : "保存する"}
            </Button>
            <Button
              type="button"
              variant="quiet"
              className="w-full md:w-auto"
              onClick={() => onOpenChange(false)}
            >
              キャンセル
            </Button>
          </div>
        </form>
      </ResponsiveModalContent>
    </ResponsiveModal>
  );
}
