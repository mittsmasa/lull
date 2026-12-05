import { describe, expect, it } from "vite-plus/test";
import { bandTitleSizes } from "./band-title";

describe("bandTitleSizes", () => {
  it("短い英字の名前は最大の大きさで 1 行に置く", () => {
    expect(bandTitleSizes("Shukipi")).toEqual({
      mobile: 76,
      pc: 96,
      mobileOneLine: true,
    });
  });

  it("和文の会の名前は 2 行に収まる大きさまで下げる", () => {
    // 全角 9 字 + 英数字 5 字 ≒ 11.1em。モバイル 330px の 2 行に収める
    const { mobile, pc } = bandTitleSizes("酒気帯びピアノの会 vol.3");
    expect(mobile).toBeLessThan(76);
    expect(mobile * 11.1).toBeLessThanOrEqual(330 * 2);
    // 2 行になるのでモバイルでは右上の線画を出さない
    expect(bandTitleSizes("酒気帯びピアノの会 vol.3").mobileOneLine).toBe(
      false,
    );
    expect(pc).toBe(72); // PC は 1 行に収まらないため 2 行の上限（96 の 3/4）
  });

  it("極端に長い名前は下限の大きさで折り返す", () => {
    const long =
      "第二十八回 春のピアノとヴァイオリンと歌の発表会 〜みんなで奏でる午後のひととき〜";
    const { mobile, pc } = bandTitleSizes(long);
    expect(mobile).toBe(28);
    // PC は 2 行に収まる大きさ（帯幅 860px × 2 行 ÷ 約 40em）
    expect(pc).toBe(43);
  });

  it("低い帯では上限を下げる", () => {
    expect(bandTitleSizes("Shukipi", "small")).toMatchObject({
      mobile: 56,
      pc: 80,
    });
  });
});
