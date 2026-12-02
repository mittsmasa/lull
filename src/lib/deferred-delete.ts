/**
 * 取り消せる削除（K1）。削除をすぐには送らず、トーストが閉じたときに送る。
 * - 「取り消す」を押したら送らない
 * - トーストが閉じたら（時間切れ・スワイプ・閉じるボタン）送る
 * - 画面を離れる（flush）ときは、残っているものをすぐ送る
 *
 * トーストの実装（sonner）とは notify / dismiss で切り離し、フェイクタイマーで確かめられるようにする
 */

export type DeferredDeleteNotify = (args: {
  message: string;
  /** 「取り消す」を押したとき */
  onUndo: () => void;
  /** トーストが閉じたとき（取り消し以外） */
  onClose: () => void;
}) => string | number;

export type DeferredDeleteOptions = {
  /** 削除を送る */
  send: (id: string) => void;
  notify: DeferredDeleteNotify;
  /** トーストを閉じる（flush で送ったあと） */
  dismiss: (toastId: string | number) => void;
  /** 保留中の id が変わったとき（一覧から隠すため） */
  onChange?: (pendingIds: string[]) => void;
};

export type DeferredDeleter = {
  schedule: (id: string, message: string) => void;
  /** 保留中のものをすぐ送る（アンマウント・ページ離脱） */
  flush: () => void;
  pendingIds: () => string[];
};

export function createDeferredDeleter({
  send,
  notify,
  dismiss,
  onChange,
}: DeferredDeleteOptions): DeferredDeleter {
  const pending = new Map<string, string | number | null>();
  const changed = () => onChange?.([...pending.keys()]);

  const commit = (id: string) => {
    if (!pending.has(id)) return;
    pending.delete(id);
    changed();
    send(id);
  };

  const undo = (id: string) => {
    if (!pending.has(id)) return;
    pending.delete(id);
    changed();
  };

  return {
    schedule(id, message) {
      if (pending.has(id)) return;
      pending.set(id, null);
      changed();
      const toastId = notify({
        message,
        onUndo: () => undo(id),
        onClose: () => commit(id),
      });
      // notify の中で閉じられていなければ、閉じるための id を覚える
      if (pending.has(id)) pending.set(id, toastId);
    },
    flush() {
      const entries = [...pending.entries()];
      if (entries.length === 0) return;
      pending.clear();
      changed();
      for (const [id, toastId] of entries) {
        send(id);
        if (toastId !== null) dismiss(toastId);
      }
    },
    pendingIds: () => [...pending.keys()],
  };
}
