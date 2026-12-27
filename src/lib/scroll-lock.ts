let locks = 0;
let restore = () => {};

/**
 * 背面をスクロールさせない。重ねて呼べて、すべて解除されたときに戻る。
 * 消えたスクロールバーの幅は余白で埋め、画面を横にずらさない
 */
export function lockScroll(): () => void {
  if (locks === 0) {
    const { style } = document.body;
    const { overflow, marginRight } = style;
    const gap = window.innerWidth - document.documentElement.clientWidth;
    style.overflow = "hidden";
    if (gap > 0) style.marginRight = `${gap}px`;
    restore = () => {
      style.overflow = overflow;
      style.marginRight = marginRight;
    };
  }
  locks += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    locks -= 1;
    if (locks === 0) restore();
  };
}
