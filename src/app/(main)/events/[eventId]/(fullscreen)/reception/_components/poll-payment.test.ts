import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { pollUntilPaid } from "./poll-payment";

/** 返り値を手で決められる check（呼ばれた回数と、同時に走っている数を数える） */
function controlledCheck() {
  const pending: ((paid: boolean) => void)[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const check = vi.fn(
    () =>
      new Promise<boolean>((resolve) => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        pending.push((paid) => {
          inFlight -= 1;
          resolve(paid);
        });
      }),
  );
  return {
    check,
    /** いちばん古い確認に答える */
    answer: (paid: boolean) => pending.shift()?.(paid),
    maxInFlight: () => maxInFlight,
  };
}

describe("pollUntilPaid", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("前の確認が返るまで次の確認を始めない", async () => {
    const c = controlledCheck();
    const signal = new AbortController().signal;
    const done = pollUntilPaid({ check: c.check, signal, maxCount: 3 });

    await vi.advanceTimersByTimeAsync(3000);
    expect(c.check).toHaveBeenCalledTimes(1);
    // 確認が返らないまま 10 秒たっても、次の確認は始まらない
    await vi.advanceTimersByTimeAsync(10_000);
    expect(c.check).toHaveBeenCalledTimes(1);

    c.answer(false);
    await vi.advanceTimersByTimeAsync(3000);
    expect(c.check).toHaveBeenCalledTimes(2);
    c.answer(false);
    await vi.advanceTimersByTimeAsync(3000);
    c.answer(false);
    await expect(done).resolves.toBe("gave_up");
    expect(c.maxInFlight()).toBe(1);
  });

  it("3 秒ごと 20 回（約 1 分）確かめて入金がなければ打ち切る", async () => {
    const check = vi.fn().mockResolvedValue(false);
    const done = pollUntilPaid({
      check,
      signal: new AbortController().signal,
    });
    await vi.advanceTimersByTimeAsync(59_999);
    expect(check).toHaveBeenCalledTimes(19);
    await vi.advanceTimersByTimeAsync(1);
    await expect(done).resolves.toBe("gave_up");
    expect(check).toHaveBeenCalledTimes(20);
  });

  it("最後の確認で届いた入金は打ち切らずに受け取る", async () => {
    const check = vi
      .fn()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    const done = pollUntilPaid({
      check,
      signal: new AbortController().signal,
      maxCount: 2,
    });
    await vi.advanceTimersByTimeAsync(6000);
    await expect(done).resolves.toBe("paid");
  });

  it("確認の失敗は未入金として続け、打ち切ったあとでも始め直せる", async () => {
    const onError = vi.fn();
    const failing = vi.fn().mockRejectedValue(new Error("offline"));
    const first = pollUntilPaid({
      check: failing,
      signal: new AbortController().signal,
      maxCount: 2,
      onError,
    });
    await vi.advanceTimersByTimeAsync(6000);
    await expect(first).resolves.toBe("gave_up");
    expect(onError).toHaveBeenCalledTimes(2);

    // 「もう一度確認」: 新しく始めた確認で入金が分かる
    const again = pollUntilPaid({
      check: vi.fn().mockResolvedValue(true),
      signal: new AbortController().signal,
      maxCount: 2,
    });
    await vi.advanceTimersByTimeAsync(3000);
    await expect(again).resolves.toBe("paid");
  });

  it("中断したら確認をやめ、返ってきた結果も使わない", async () => {
    const c = controlledCheck();
    const controller = new AbortController();
    const done = pollUntilPaid({ check: c.check, signal: controller.signal });
    await vi.advanceTimersByTimeAsync(3000);
    controller.abort();
    c.answer(true);
    await expect(done).resolves.toBe("aborted");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(c.check).toHaveBeenCalledTimes(1);
  });
});
