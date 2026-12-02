/**
 * 招待状の帯の大きな文字（会の名前）の大きさ。
 *
 * 会の名前は和文が多い。英字見出し用の Archivo（細長）は和文に効かず、
 * 和文は M PLUS Rounded 1c の全角幅になるため、文字の幅を見積もって
 * 帯の幅に 1〜2 行で収まる大きさを選ぶ（U4）。
 * 収まらないほど長い名前は下限の大きさで折り返す。
 */

/** 全角（和文・全角記号）は 1em、それ以外（Archivo 62% の英数字）は約 0.42em */
function estimateEm(text: string): number {
  let em = 0;
  for (const ch of text) {
    em += /[　-鿿豈-﫿＀-￯]/.test(ch) ? 1 : 0.42;
  }
  return em;
}

type Bounds = { max: number; min: number; width: number };

function fitSize(em: number, { max, min, width }: Bounds): number {
  if (em === 0) return max;
  // 1 行に収まれば最大の大きさ
  if (em * max <= width) return max;
  // 2 行に収まる大きさ（1 行に収まらないときは 2 行の上限も下げる）
  const twoLines = Math.floor((width * 2) / em);
  return Math.max(min, Math.min(Math.round(max * 0.75), twoLines));
}

export type BandTitleScale = "large" | "small";

const BOUNDS: Record<BandTitleScale, { mobile: Bounds; pc: Bounds }> = {
  // 回答前・出席など、帯の下に半券やパネルが重なる画面
  large: {
    mobile: { max: 76, min: 28, width: 330 },
    pc: { max: 96, min: 40, width: 860 },
  },
  // 当日・準備中・期限切れなど、帯を低くする画面
  small: {
    mobile: { max: 56, min: 26, width: 330 },
    pc: { max: 80, min: 36, width: 860 },
  },
};

/** モバイルと PC の文字の大きさ（px） */
export function bandTitleSizes(
  title: string,
  scale: BandTitleScale = "large",
): { mobile: number; pc: number; mobileOneLine: boolean } {
  const em = estimateEm(title);
  const bounds = BOUNDS[scale];
  return {
    mobile: fitSize(em, bounds.mobile),
    pc: fitSize(em, bounds.pc),
    // 1 行に収まるときだけ、帯の右上の線画と重ならない
    mobileOneLine: em * bounds.mobile.max <= bounds.mobile.width,
  };
}
