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
 * 取り消せる削除（K1）を画面で使う。取り消し待ち・送信中・送信済みの id は一覧から隠し、
 * トーストが閉じたら send を呼ぶ。send が false で解決したら（失敗）隠すのをやめる。
 *
 * 取り消し待ちのものをすぐ送る時機:
 * - アンマウント（アプリ内の移動）
 * - タブが裏に回ったとき（visibilitychange → hidden）。sonner は裏に回るとタイマーを止めるため、
 *   そのままだとタブを閉じるまで送られない
 * - ページを離れるとき（pagehide）
 *
 * 残る制約: hidden / pagehide で始めた送信（server action の fetch）は、ブラウザがそのまま
 * ページを捨てると完了しない。そのときは削除が届かず、次に開いたとき行が残っている
 */
export function useDeferredDelete(send: (id: string) => Promise<boolean>): {
  schedule: (id: string, message: string) => void;
  hiddenIds: ReadonlySet<string>;
  /** 取り消し待ちか送信中の削除がある */
  settling: boolean;
} {
  const [state, setState] = useState<{
    hiddenIds: ReadonlySet<string>;
    settling: boolean;
  }>(() => ({ hiddenIds: new Set(), settling: false }));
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
      onChange: ({ hiddenIds, settling }) =>
        setState({ hiddenIds: new Set(hiddenIds), settling }),
    });
  }

  useEffect(() => {
    const deleter = deleterRef.current;
    const flush = () => deleter?.flush();
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);

  return {
    schedule: (id, message) => deleterRef.current?.schedule(id, message),
    hiddenIds: state.hiddenIds,
    settling: state.settling,
  };
}
