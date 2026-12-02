/** 端末を短く振動させる（対応端末だけ）。受付では成功したときだけ呼ぶ */
export function vibrate(pattern: number | number[]) {
  if (typeof navigator === "undefined" || !("vibrate" in navigator)) return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // 振動できない端末・設定では何もしない
  }
}
