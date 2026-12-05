import { describe, expect, it } from "vite-plus/test";
import {
  formatDate,
  formatDateDot,
  formatDateDotPadded,
  formatDateJa,
  formatDatetime,
  formatDatetimeWeekday,
  formatEpochDatetime,
  formatEpochMonthDay,
  formatEpochMonthDayJa,
  formatEpochTime,
  formatMonthDay,
  formatMonthDayDot,
  formatTime,
  formatYen,
  formatYenJa,
  formatYenNumber,
} from "./format";

describe("formatDatetime", () => {
  it("YYYY-MM-DDTHH:mm を YYYY/MM/DD HH:mm に変換する", () => {
    expect(formatDatetime("2026-03-15T14:00")).toBe("2026/03/15 14:00");
  });

  it("タイムゾーン付き ISO 8601 を処理する", () => {
    expect(formatDatetime("2026-03-15T14:00:00+09:00")).toBe(
      "2026/03/15 14:00",
    );
  });

  it("UTC (Z) 表記を処理する", () => {
    expect(formatDatetime("2026-03-15T05:00:00Z")).toBe("2026/03/15 05:00");
  });

  it("ミリ秒付き ISO 8601 を処理する", () => {
    expect(formatDatetime("2026-03-15T14:00:00.000+09:00")).toBe(
      "2026/03/15 14:00",
    );
  });

  it("ミリ秒付き UTC (Z) を処理する", () => {
    expect(formatDatetime("2026-03-15T05:00:00.000Z")).toBe("2026/03/15 05:00");
  });
});

describe("formatEpochDatetime", () => {
  it("epoch ms を JST の YYYY/MM/DD HH:mm に変換する", () => {
    // 2026-03-15T14:00:00+09:00
    expect(formatEpochDatetime(Date.UTC(2026, 2, 15, 5, 0))).toBe(
      "2026/03/15 14:00",
    );
  });

  it("実行環境のタイムゾーンに関わらず JST で表示する", () => {
    // UTC では 2026-03-15 23:30、JST では日付が翌日に繰り上がる
    expect(formatEpochDatetime(Date.UTC(2026, 2, 15, 23, 30))).toBe(
      "2026/03/16 08:30",
    );
  });

  it("深夜 0 時台を 00 時として表示する（24 時表記にしない）", () => {
    // JST 2026-03-15 00:15
    expect(formatEpochDatetime(Date.UTC(2026, 2, 14, 15, 15))).toBe(
      "2026/03/15 00:15",
    );
  });
});

describe("formatDate", () => {
  it("日付部分を抽出する", () => {
    expect(formatDate("2026-03-15T14:00")).toBe("2026/03/15");
  });
});

describe("formatTime", () => {
  it("時刻部分を抽出する", () => {
    expect(formatTime("2026-03-15T14:00")).toBe("14:00");
  });
});

describe("formatYen", () => {
  it("3 桁区切りで ¥ を付ける", () => {
    expect(formatYen(0)).toBe("¥0");
    expect(formatYen(500)).toBe("¥500");
    expect(formatYen(3000)).toBe("¥3,000");
    expect(formatYen(1234567)).toBe("¥1,234,567");
  });
});

describe("formatYenJa", () => {
  it("桁区切りと「円」を付ける", () => {
    expect(formatYenJa(6000)).toBe("6,000 円");
  });

  it("0 円と 3 桁未満も同じ形にする", () => {
    expect(formatYenJa(0)).toBe("0 円");
    expect(formatYenJa(500)).toBe("500 円");
  });

  it("百万を超える額も区切る", () => {
    expect(formatYenJa(1234567)).toBe("1,234,567 円");
  });
});

describe("日付の欧文・和文表記", () => {
  // 2027-02-13 は土曜日
  const dt = "2027-02-13T19:00";

  it("formatMonthDayDot は「月.日 曜日」", () => {
    expect(formatMonthDayDot(dt)).toBe("2.13 SAT");
  });

  it("formatDateDot は年を付ける", () => {
    expect(formatDateDot(dt)).toBe("2027.2.13 SAT");
  });

  it("formatDateDotPadded は月日を 2 桁にそろえる", () => {
    expect(formatDateDotPadded(dt)).toBe("2027.02.13 SAT");
  });

  it("formatDateJa は和文の年月日", () => {
    expect(formatDateJa(dt)).toBe("2027年2月13日");
  });

  it("タイムゾーン付きでも書かれた日付のまま曜日を出す", () => {
    // 2026-03-15 は日曜日。UTC に直すと前日になる時刻でも日付を変えない
    expect(formatMonthDayDot("2026-03-15T01:00:00+09:00")).toBe("3.15 SUN");
  });

  it("日付として読めない文字列はそのまま返す", () => {
    expect(formatMonthDayDot("未定")).toBe("未定");
    expect(formatDateJa("未定")).toBe("未定");
  });
});

describe("formatEpochTime", () => {
  it("JST の時:分にする", () => {
    // JST 2027-02-13 18:42
    expect(formatEpochTime(Date.UTC(2027, 1, 13, 9, 42))).toBe("18:42");
  });
});

describe("formatEpochMonthDayJa", () => {
  it("JST の月日にする（UTC では前日の時刻）", () => {
    // UTC 2026-11-30 20:00 = JST 2026-12-01 05:00
    expect(formatEpochMonthDayJa(Date.UTC(2026, 10, 30, 20, 0))).toBe(
      "12月1日",
    );
  });
});

describe("formatDatetimeWeekday / formatMonthDay / formatEpochMonthDay", () => {
  it("曜日つきの和文の日時にする", () => {
    expect(formatDatetimeWeekday("2027-02-13T19:00")).toBe(
      "2027/2/13（土）19:00",
    );
    expect(formatDatetimeWeekday("2027-02-13")).toBe("2027/2/13（土）");
  });

  it("月/日だけにする", () => {
    expect(formatMonthDay("2027-02-13T19:00")).toBe("2/13");
  });

  it("epoch を JST の月/日にする（UTC では前日でも JST の日付）", () => {
    // 2026-11-30T15:30Z = 2026-12-01 00:30 JST
    expect(formatEpochMonthDay(Date.UTC(2026, 10, 30, 15, 30))).toBe("12/1");
  });
});

describe("formatYenNumber", () => {
  it("桁区切りの数字だけにする（単位は呼び出し側で添える）", () => {
    expect(formatYenNumber(61000)).toBe("61,000");
    expect(formatYenNumber(0)).toBe("0");
  });
});
