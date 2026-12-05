import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import {
  createDeferredDeleter,
  type DeferredDeleteNotify,
} from "./deferred-delete";

const TOAST_MS = 5000;

/** sonner の代わり。時間が来たら閉じ、取り消しと閉じるを外から押せる */
function fakeToasts() {
  const toasts = new Map<
    number,
    {
      onUndo: () => void;
      onClose: () => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  let seq = 0;
  const notify: DeferredDeleteNotify = ({ onUndo, onClose }) => {
    seq += 1;
    const id = seq;
    const timer = setTimeout(() => {
      toasts.delete(id);
      onClose();
    }, TOAST_MS);
    toasts.set(id, { onUndo, onClose, timer });
    return id;
  };
  const dismiss = (id: string | number) => {
    const toast = toasts.get(Number(id));
    if (!toast) return;
    clearTimeout(toast.timer);
    toasts.delete(Number(id));
    // sonner は閉じたときにも onDismiss を呼ぶ
    toast.onClose();
  };
  const pressUndo = (id: number) => {
    const toast = toasts.get(id);
    if (!toast) throw new Error("toast not found");
    clearTimeout(toast.timer);
    toasts.delete(id);
    toast.onUndo();
  };
  return { notify, dismiss, pressUndo, count: () => toasts.size };
}

/** 外から成功・失敗を決められる送信 */
function controlledSend() {
  const resolvers = new Map<string, (ok: boolean) => void>();
  const send = vi.fn(
    (id: string) =>
      new Promise<boolean>((resolve) => {
        resolvers.set(id, resolve);
      }),
  );
  const settle = async (id: string, ok: boolean) => {
    const resolve = resolvers.get(id);
    if (!resolve) throw new Error(`not sent: ${id}`);
    resolve(ok);
    // then の連鎖を流す
    await vi.runAllTimersAsync();
  };
  return { send, settle };
}

describe("createDeferredDeleter", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function setup() {
    const toasts = fakeToasts();
    const { send, settle } = controlledSend();
    const onChange = vi.fn();
    const deleter = createDeferredDeleter({
      send,
      notify: toasts.notify,
      dismiss: toasts.dismiss,
      onChange,
    });
    return { deleter, send, settle, onChange, toasts };
  }

  it("トーストが閉じるまで送らず、閉じたら 1 回だけ送る", () => {
    const { deleter, send } = setup();
    deleter.schedule("p1", "演目を削除しました");
    expect(deleter.state()).toEqual({ hiddenIds: ["p1"], settling: true });
    vi.advanceTimersByTime(TOAST_MS - 1);
    expect(send).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith("p1");
  });

  it("送ったあとも、成功した id は隠したまま（再検証が届くまで行が戻らない）", async () => {
    const { deleter, settle } = setup();
    deleter.schedule("p1", "演目を削除しました");
    vi.advanceTimersByTime(TOAST_MS);
    // 送信中も隠し、並べ替えは止めたまま
    expect(deleter.state()).toEqual({ hiddenIds: ["p1"], settling: true });
    await settle("p1", true);
    expect(deleter.state()).toEqual({ hiddenIds: ["p1"], settling: false });
  });

  it("送信が失敗したら隠すのをやめる", async () => {
    const { deleter, settle, onChange } = setup();
    deleter.schedule("p1", "演目を削除しました");
    vi.advanceTimersByTime(TOAST_MS);
    await settle("p1", false);
    expect(deleter.state()).toEqual({ hiddenIds: [], settling: false });
    expect(onChange).toHaveBeenLastCalledWith({
      hiddenIds: [],
      settling: false,
    });
  });

  it("送信が reject しても隠すのをやめる（通信が切れた削除で行が消えたままにならない）", async () => {
    const toasts = fakeToasts();
    const onChange = vi.fn();
    const deleter = createDeferredDeleter({
      send: () => Promise.reject(new Error("network")),
      notify: toasts.notify,
      dismiss: toasts.dismiss,
      onChange,
    });
    deleter.schedule("p1", "演目を削除しました");
    vi.advanceTimersByTime(TOAST_MS);
    await vi.runAllTimersAsync();
    expect(deleter.state()).toEqual({ hiddenIds: [], settling: false });
    expect(onChange).toHaveBeenLastCalledWith({
      hiddenIds: [],
      settling: false,
    });
  });

  it("取り消すと削除は送られず、隠すのもやめる", () => {
    const { deleter, send, toasts, onChange } = setup();
    deleter.schedule("p1", "演目を削除しました");
    toasts.pressUndo(1);
    vi.advanceTimersByTime(TOAST_MS * 2);
    expect(send).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenLastCalledWith({
      hiddenIds: [],
      settling: false,
    });
  });

  it("flush で取り消し待ちのものをすぐ送り、トーストも閉じる", () => {
    const { deleter, send, toasts } = setup();
    deleter.schedule("p1", "演目を削除しました");
    deleter.schedule("p2", "演目を削除しました");
    deleter.flush();
    expect(send.mock.calls).toEqual([["p1"], ["p2"]]);
    expect(toasts.count()).toBe(0);
    // 閉じたトーストの onClose で二重に送らない
    vi.advanceTimersByTime(TOAST_MS);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("同じ id を二度予約しても 1 回だけ", () => {
    const { deleter, send } = setup();
    deleter.schedule("p1", "演目を削除しました");
    deleter.schedule("p1", "演目を削除しました");
    vi.advanceTimersByTime(TOAST_MS);
    deleter.schedule("p1", "演目を削除しました");
    vi.advanceTimersByTime(TOAST_MS);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
