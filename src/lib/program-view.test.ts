import { describe, expect, it } from "vitest";
import {
  formatDurationSummary,
  programHeadline,
  summarizeProgramDuration,
} from "./program-view";

const p = (
  estimatedDuration: number | null,
  scheduledTime: string | null = "19:00",
) => ({ type: "performance" as const, estimatedDuration, scheduledTime });

describe("summarizeProgramDuration", () => {
  it("所要の入った演目だけを合計し、未定の数を別に返す", () => {
    const summary = summarizeProgramDuration([
      p(5),
      p(7),
      p(null, null),
      p(15, null),
    ]);
    expect(summary).toEqual({
      totalMinutes: 27,
      untimedDurationCount: 1,
      unscheduledCount: 2,
    });
  });

  it("0 件なら全部 0", () => {
    expect(summarizeProgramDuration([])).toEqual({
      totalMinutes: 0,
      untimedDurationCount: 0,
      unscheduledCount: 0,
    });
  });
});

describe("formatDurationSummary", () => {
  it("未定があれば除いた数を添える", () => {
    expect(
      formatDurationSummary(summarizeProgramDuration([p(43), p(null)]), 2),
    ).toBe("所要の合計 約 43 分（未定 1 件を除く）");
  });

  it("未定がなければ合計だけ", () => {
    expect(formatDurationSummary(summarizeProgramDuration([p(10)]), 1)).toBe(
      "所要の合計 約 10 分",
    );
  });

  it("全部未定なら合計を出さない", () => {
    expect(
      formatDurationSummary(summarizeProgramDuration([p(null), p(null)]), 2),
    ).toBe("所要はまだ入っていません");
  });

  it("演目が無ければ null", () => {
    expect(formatDurationSummary(summarizeProgramDuration([]), 0)).toBeNull();
  });
});

describe("programHeadline", () => {
  it("演奏は最初の曲と残りの曲数", () => {
    expect(
      programHeadline({
        type: "performance",
        pieces: [{ title: "子犬のワルツ" }, { title: "ノクターン" }],
      }),
    ).toEqual({ title: "子犬のワルツ", moreCount: 1 });
  });

  it("演奏以外は 2 件目以降を数えない", () => {
    expect(
      programHeadline({
        type: "intermission",
        pieces: [{ title: "休憩" }, { title: "残っていた曲" }],
      }),
    ).toEqual({ title: "休憩", moreCount: 0 });
  });
});
