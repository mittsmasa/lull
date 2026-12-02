import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

describe("createDeferredDeleter", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function setup() {
    const toasts = fakeToasts();
    const send = vi.fn();
    const onChange = vi.fn();
    const deleter = createDeferredDeleter({
      send,
      notify: toasts.notify,
      dismiss: toasts.dismiss,
      onChange,
    });
    return { deleter, send, onChange, toasts };
  }

  it("トーストが閉じるまで送らず、閉じたら 1 回だけ送る", () => {
    const { deleter, send } = setup();
    deleter.schedule("p1", "演目を削除しました");
    expect(deleter.pendingIds()).toEqual(["p1"]);
    vi.advanceTimersByTime(TOAST_MS - 1);
    expect(send).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith("p1");
    expect(deleter.pendingIds()).toEqual([]);
  });

  it("取り消すと削除は送られない", () => {
    const { deleter, send, toasts, onChange } = setup();
    deleter.schedule("p1", "演目を削除しました");
    toasts.pressUndo(1);
    vi.advanceTimersByTime(TOAST_MS * 2);
    expect(send).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it("アンマウント（flush）で保留中のものをすぐ送り、トーストも閉じる", () => {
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
    expect(send).toHaveBeenCalledTimes(1);
  });
});
