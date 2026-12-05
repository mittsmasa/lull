/*
 * reception-scan.oracle.test.ts のモデル。本番（src/）は import しない。
 * カメラが読んだ QR を 1 件ずつ見て、法則 Q1〜Q3 の文から「通すか」を出す。
 */

export type ScanKey = "A" | "B" | "C";

export type Scan = {
  key: ScanKey;
  /** 前に読んでからの経過（ms）。最初の 1 件は読み始めの時刻 */
  gap: number;
  /**
   * 通した QR の照会が通信で失敗するか（通さなかった QR では使わない）。
   * 照会が ok: false を返したときは失敗の待ちに入らないので、ここでは false
   */
  lookupFails: boolean;
};

export type ScanHistory = { scans: ReadonlyArray<Scan> };

/** 同じ QR を見続けているとみなす間隔。passScanGate の windowMs の既定 */
export const WINDOW_MS = 3000;
/** 照会に失敗した QR を読み直すまでの待ち。failScanGate の retryMs の既定 */
export const RETRY_MS = 3000;

/** どの法則がこの 1 件を決めるか */
export type ScanRule = "Q1" | "Q2" | "Q3";

export type ScanExpectation = {
  at: number;
  rule: ScanRule;
  ignore: boolean;
  /** Q1: 前に同じ QR を見てからの間隔。Q3: 失敗してからの経過 */
  since: number | null;
};

/**
 * 1 件ずつ、直前に読んだ QR と比べて決める。
 * - Q2: 直前に読んだ QR が無いか、違う QR ならすぐ通す
 * - Q1: 同じ QR で失敗の待ちが無ければ、前に見てから WINDOW_MS 以上あいたときだけ通す。
 *   通さなくても「前に見た時刻」は今に進む（見続けている限り通さない）
 * - Q3: 同じ QR で失敗の待ちがあれば、失敗から RETRY_MS たったら通す。待ちの間に
 *   見続けても、待ちは延びない
 * 通した QR の照会が失敗したら、その時刻から失敗の待ちが始まる
 */
export function expectedScans(history: ScanHistory): ScanExpectation[] {
  let now = 0;
  let current: {
    key: ScanKey;
    lastSeen: number;
    failedAt: number | null;
  } | null = null;
  return history.scans.map((scan) => {
    now += scan.gap;
    let rule: ScanRule;
    let ignore: boolean;
    let since: number | null = null;
    if (current === null || current.key !== scan.key) {
      rule = "Q2";
      ignore = false;
    } else if (current.failedAt !== null) {
      rule = "Q3";
      since = now - current.failedAt;
      ignore = since < RETRY_MS;
    } else {
      rule = "Q1";
      since = now - current.lastSeen;
      ignore = since < WINDOW_MS;
    }
    if (!ignore) {
      current = {
        key: scan.key,
        lastSeen: now,
        failedAt: scan.lookupFails ? now : null,
      };
    } else if (current && current.failedAt === null) {
      current = { ...current, lastSeen: now };
    }
    return { at: now, rule, ignore, since };
  });
}
