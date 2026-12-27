import { type RefObject, useEffect, useState } from "react";

/**
 * 閉じるアニメーションが終わるまで要素を残す。
 * 見るのは渡した要素自身のアニメーションだけ。中で回り続けるもの（読み込みの印など）は待たない
 */
export function usePresence(
  open: boolean,
  elements: RefObject<HTMLElement | null>[],
): boolean {
  const [present, setPresent] = useState(open);
  if (open && !present) setPresent(true);

  useEffect(() => {
    if (open || !present) return;
    let cancelled = false;
    const running = elements.flatMap(
      (ref) => ref.current?.getAnimations() ?? [],
    );
    void Promise.allSettled(running.map((a) => a.finished)).then(() => {
      if (!cancelled) setPresent(false);
    });
    return () => {
      cancelled = true;
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [open, present]);

  return open || present;
}
