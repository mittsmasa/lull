"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { updateEventStatus } from "@/app/(main)/events/_actions";
import { Notice } from "@/components/lull/notice";
import { Button } from "@/components/ui/button";
import {
  ResponsiveModal,
  ResponsiveModalClose,
  ResponsiveModalContent,
  ResponsiveModalDescription,
  ResponsiveModalTitle,
  ResponsiveModalTrigger,
} from "@/components/ui/responsive-modal";
import type { EventStatus } from "@/db/schema";
import { ACTION_UNSENT_MESSAGE, callAction } from "@/lib/call-action";
import {
  statusLabels,
  transitionConfirmLabels,
  transitionLabels,
} from "@/lib/event-status";
import { cn } from "@/lib/utils";

type TransitionCopy = {
  eyebrow: string;
  title: string;
  /** 何が変わり、何ができなくなるか */
  body: string;
  confirm: string;
  done: string;
  /** 帯の横のボタンの見た目。先へ進むものは線、戻す・閉じるものは控えめ */
  variant: "outline" | "quiet";
};

/** 遷移先の段階ごとの確認の文言（M3-dialogs）。タイトルと主ボタンは同じ動詞にそろえる */
const COPY: Record<EventStatus, TransitionCopy> = {
  published: {
    eyebrow: "Publish",
    title: "招待状を公開する",
    body: "メンバーがゲストの招待を作れるようになり、ゲストは招待状から回答できます。あとから下書きに戻せます。",
    confirm: transitionConfirmLabels.published,
    done: "招待状を公開しました",
    variant: "outline",
  },
  draft: {
    eyebrow: "Back to draft",
    title: "下書きに戻す",
    body: "ゲストの招待状は「準備中」になり、回答を受け付けなくなります。作った招待と届いた回答は残ります。",
    confirm: transitionConfirmLabels.draft,
    done: "下書きに戻しました",
    variant: "quiet",
  },
  ongoing: {
    eyebrow: "Open the doors",
    title: "開催を始める",
    body: "受付が使えるようになります。ゲストは回答を変更できなくなり、イベントの設定も編集できなくなります。公開中には戻せません。",
    confirm: transitionConfirmLabels.ongoing,
    done: "開催を始めました",
    variant: "outline",
  },
  finished: {
    eyebrow: "Close",
    title: "発表会を終了する",
    body: "新しい回答と受付での会費の受領ができなくなります。来場の後追い記録はできます。元に戻せません。",
    confirm: transitionConfirmLabels.finished,
    done: "発表会を終了しました",
    variant: "quiet",
  },
};

/**
 * 段階を進める（戻す）ボタンと確認。モバイルは下からのシート、PC は中央のダイアログ。
 * 失敗したらダイアログの中に理由を出し、閉じない。
 */
export function StageTransitionButton({
  eventId,
  from,
  to,
  block = false,
}: {
  eventId: string;
  from: EventStatus;
  to: EventStatus;
  /** 幅いっぱいに出す（モバイルの本文の中） */
  block?: boolean;
}) {
  const copy = COPY[to];
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleConfirm = () => {
    setError(null);
    startTransition(async () => {
      const outcome = await callAction(() => updateEventStatus(eventId, to));
      if (!outcome.sent) {
        setError(ACTION_UNSENT_MESSAGE);
        return;
      }
      const { result } = outcome;
      if (result && "error" in result && result.error) {
        setError(result.error);
        return;
      }
      setOpen(false);
      toast.success(copy.done);
      router.refresh();
    });
  };

  return (
    <ResponsiveModal
      size="sm"
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setError(null);
      }}
    >
      <ResponsiveModalTrigger asChild>
        <Button variant={copy.variant} className={cn(block && "w-full")}>
          {transitionLabels[to]}
        </Button>
      </ResponsiveModalTrigger>
      <ResponsiveModalContent>
        <div className="flex flex-col gap-3.5">
          <StageStep from={from} to={to} />
          <span
            aria-hidden="true"
            className="hidden font-cond text-[15px] text-wine tracking-[0.04em] md:block"
          >
            {copy.eyebrow}
          </span>
          <ResponsiveModalTitle asChild>
            <h2 className="font-bold text-ink text-xl md:text-lg">
              {copy.title}
            </h2>
          </ResponsiveModalTitle>
          <ResponsiveModalDescription asChild>
            <p className="text-[13px] text-ink2">{copy.body}</p>
          </ResponsiveModalDescription>
          {error && (
            <Notice title="変更できませんでした" live>
              {error}
            </Notice>
          )}
          <div className="flex flex-col gap-2.5 md:flex-row-reverse md:justify-start">
            <Button
              size="lg"
              onClick={handleConfirm}
              disabled={isPending}
              aria-busy={isPending}
              className="w-full md:h-11 md:w-auto md:text-sm"
            >
              {isPending ? "変更しています…" : copy.confirm}
            </Button>
            <ResponsiveModalClose asChild>
              <Button variant="quiet" className="w-full md:w-auto">
                キャンセル
              </Button>
            </ResponsiveModalClose>
          </div>
        </div>
      </ResponsiveModalContent>
    </ResponsiveModal>
  );
}

/** シートの上に出す「いま → 次」の小さな帯（モバイルだけ） */
function StageStep({ from, to }: { from: EventStatus; to: EventStatus }) {
  return (
    <p className="flex items-center gap-1 text-xs md:hidden">
      <span className="rounded-full bg-wine px-2.5 py-[3px] font-bold text-ticket">
        {statusLabels[from]}
      </span>
      <i aria-hidden="true" className="block h-px w-2.5 bg-line" />
      <span className="sr-only">から</span>
      <span className="rounded-full px-2.5 py-[3px] font-bold text-wine shadow-[inset_0_0_0_1.5px_var(--l-wine)]">
        {statusLabels[to]}
      </span>
      <span className="sr-only">へ</span>
    </p>
  );
}
