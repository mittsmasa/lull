/**
 * 取り消せる削除（K1）。削除をすぐには送らず、トーストが閉じたときに送る。
 * - 「取り消す」を押したら送らない
 * - トーストが閉じたら（時間切れ・スワイプ・閉じるボタン）送る
 * - 画面を離れる（flush）ときは、残っているものをすぐ送る
 * - 送った id は、送信が失敗するまで隠し続ける。成功した行はサーバーからも消えるので、
 *   再検証が届くまでの間に一覧へ戻ってちらつくことがない。失敗したら隠すのをやめる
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

/** onChange に渡す状態 */
export type DeferredDeleteState = {
  /** 一覧から隠す id（取り消し待ち・送信中・送信済み） */
  hiddenIds: string[];
  /** 取り消し待ちか送信中の削除があるか。並べ替えなど、全行を前提にする操作を止めるのに使う */
  settling: boolean;
};

export type DeferredDeleteOptions = {
  /** 削除を送る。失敗したら false で解決する（reject も失敗として扱い、行を戻す） */
  send: (id: string) => Promise<boolean>;
  notify: DeferredDeleteNotify;
  /** トーストを閉じる（flush で送ったあと） */
  dismiss: (toastId: string | number) => void;
  /** 隠す id か settling が変わったとき */
  onChange?: (state: DeferredDeleteState) => void;
};

export type DeferredDeleter = {
  schedule: (id: string, message: string) => void;
  /** 取り消し待ちのものをすぐ送る（アンマウント・ページ離脱・バックグラウンド） */
  flush: () => void;
  state: () => DeferredDeleteState;
};

export function createDeferredDeleter({
  send,
  notify,
  dismiss,
  onChange,
}: DeferredDeleteOptions): DeferredDeleter {
  /** 取り消し待ち（id → トーストの id） */
  const pending = new Map<string, string | number | null>();
  /** 送信中 */
  const inFlight = new Set<string>();
  /** 送信に成功した */
  const sent = new Set<string>();

  const state = (): DeferredDeleteState => ({
    hiddenIds: [...pending.keys(), ...inFlight, ...sent],
    settling: pending.size > 0 || inFlight.size > 0,
  });
  const changed = () => onChange?.(state());

  const dispatch = (id: string) => {
    inFlight.add(id);
    void send(id)
      .catch(() => false)
      .then((ok) => {
        inFlight.delete(id);
        if (ok) sent.add(id);
        changed();
      });
  };

  const commit = (id: string) => {
    if (!pending.has(id)) return;
    pending.delete(id);
    dispatch(id);
    changed();
  };

  const undo = (id: string) => {
    if (!pending.has(id)) return;
    pending.delete(id);
    changed();
  };

  return {
    schedule(id, message) {
      if (pending.has(id) || inFlight.has(id) || sent.has(id)) return;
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
      for (const [id, toastId] of entries) {
        dispatch(id);
        if (toastId !== null) dismiss(toastId);
      }
      changed();
    },
    state,
  };
}
