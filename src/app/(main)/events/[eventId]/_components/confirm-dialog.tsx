"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Notice } from "@/components/lull/notice";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { ACTION_UNSENT_MESSAGE, type ActionOutcome } from "@/lib/call-action";

/** server action の戻り値。失敗なら { error }、成功なら undefined / null */
export type ConfirmResult = { error: string } | null | undefined;

/**
 * 戻せない操作の確認。タイトル「{対象}の{操作}」と主ボタン「{操作}」を対にし、
 * 本文に何が起きるかを書く。onConfirm には callAction の結果をそのまま返す。
 * 失敗したらダイアログの中に理由を出して閉じない。成功したら successMessage をトーストで出して閉じる
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  onConfirm,
  successMessage,
  destructive = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  onConfirm: () => Promise<ActionOutcome<ConfirmResult>>;
  successMessage: string;
  /** 消える・無効になる操作は線のボタンにする */
  destructive?: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleConfirm = () => {
    setError(null);
    startTransition(async () => {
      const outcome = await onConfirm();
      if (!outcome.sent) {
        setError(ACTION_UNSENT_MESSAGE);
        return;
      }
      if (outcome.result?.error) {
        setError(outcome.result.error);
        return;
      }
      toast.success(successMessage);
      onOpenChange(false);
    });
  };

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (isPending) return;
        if (!next) setError(null);
        onOpenChange(next);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {error && (
          <Notice title="できませんでした" live>
            {error}
          </Notice>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>キャンセル</AlertDialogCancel>
          <Button
            type="button"
            variant={destructive ? "destructive" : "default"}
            onClick={handleConfirm}
            disabled={isPending}
          >
            {isPending ? "送信しています…" : confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
