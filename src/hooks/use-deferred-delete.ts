"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  createDeferredDeleter,
  type DeferredDeleter,
} from "@/lib/deferred-delete";

/** 取り消しを待つ時間。読み取って押せる長さにする */
const UNDO_WINDOW_MS = 6000;

/**
 * 取り消せる削除（K1）を画面で使う。保留中の id は一覧から隠し、
 * トーストが閉じたら send を呼ぶ。アンマウント（アプリ内の移動）では即送り、
 * ページを離れる（pagehide）ときも送る。pagehide は補助で、送信の完了は保証しない
 */
export function useDeferredDelete(send: (id: string) => void): {
  schedule: (id: string, message: string) => void;
  pendingIds: ReadonlySet<string>;
} {
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const sendRef = useRef(send);
  sendRef.current = send;
  const deleterRef = useRef<DeferredDeleter | null>(null);
  if (deleterRef.current === null) {
    deleterRef.current = createDeferredDeleter({
      send: (id) => sendRef.current(id),
      notify: ({ message, onUndo, onClose }) =>
        toast(message, {
          duration: UNDO_WINDOW_MS,
          action: { label: "取り消す", onClick: onUndo },
          onAutoClose: onClose,
          onDismiss: onClose,
        }),
      dismiss: (toastId) => toast.dismiss(toastId),
      onChange: (ids) => setPendingIds(new Set(ids)),
    });
  }

  useEffect(() => {
    const deleter = deleterRef.current;
    const onPageHide = () => deleter?.flush();
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      deleter?.flush();
    };
  }, []);

  return {
    schedule: (id, message) => deleterRef.current?.schedule(id, message),
    pendingIds,
  };
}
