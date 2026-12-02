/** 決済 QR 提示中の入金確認。3 秒ごと最大 20 回（約 1 分）。招待状ページ側と同じ */
export const PAYMENT_POLL_INTERVAL_MS = 3000;
export const PAYMENT_POLL_MAX_COUNT = 20;

export type PollOutcome = "paid" | "gave_up" | "aborted";

/**
 * 入金を確かめ終わるまで待つ。前の確認が返ってから次の間隔を数えるので、確認は重ならない。
 * 最後の確認が返るまで打ち切らない（打ち切る間際に届いた入金も取りこぼさない）。
 * check の失敗（通信断など）は未入金として次の確認に回す。
 */
export async function pollUntilPaid({
  check,
  signal,
  intervalMs = PAYMENT_POLL_INTERVAL_MS,
  maxCount = PAYMENT_POLL_MAX_COUNT,
  onError,
}: {
  /** 入金を確かめる。全額受け取れたら true */
  check: () => Promise<boolean>;
  /** 閉じた・招待を替えたら中断する */
  signal: AbortSignal;
  intervalMs?: number;
  maxCount?: number;
  onError?: (error: unknown) => void;
}): Promise<PollOutcome> {
  for (let i = 0; i < maxCount; i++) {
    if (!(await wait(intervalMs, signal))) return "aborted";
    let paid = false;
    try {
      paid = await check();
    } catch (error) {
      onError?.(error);
    }
    if (signal.aborted) return "aborted";
    if (paid) return "paid";
  }
  return "gave_up";
}

/** ms 待つ。中断されたら false */
function wait(ms: number, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve(false);
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve(true);
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}
