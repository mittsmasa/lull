/*
 * この oracle は、画面とメールに出す日時と金額の書式が、実行環境の TZ やロケールに
 * 左右されないことを保証する。見るのは format.ts の 16 関数が返す文字列。対象は
 * src/lib/format.ts。
 *
 * ```ts
 * formatEpochDatetime(Date.UTC(2026, 2, 14, 15, 15)) // → "2026/03/15 00:15": どの TZ で動いても JST
 * formatMonthDayDot("2026-03-15T01:00:00+09:00") // → "3.15 SUN": 書かれた日付のまま、TZ で動かさない
 * formatDateDot("0001-01-01T00:00") // → "1.1.1 MON": 曜日は暦どおり
 * formatDateJa("未定") // → "未定": 日付として読めなければそのまま
 * formatYenJa(1234567) // → "1,234,567 円": どのロケールで動いても "," 区切り
 * ```
 *
 * 間違えやすいのは、関数ごとに時刻の読み方が違うこと。epoch ミリ秒は JST に直して
 * 出すが、"YYYY-MM-DDTHH:mm…" の文字列は書かれた日付をそのまま出す。文字列を
 * Date に通すと、末尾の "+09:00" や "Z" や実行環境の TZ で日付が動く。曜日だけは
 * 文字列から暦で求める必要があり、Date.UTC は 0〜99 年を 1900 年代に読み替える。
 *
 * 動く部品は 3 つある。JST の暦（epoch + 9 時間を UTC の暦で読む）、書かれた日付
 * （文字列の先頭の年月日と "T" の後の時分）、3 桁区切り。
 *
 * 法則は 5 つ。
 * F1：1952 年以降のすべての epoch ミリ秒と実行環境の TZ について、epoch 系 4 関数は JST の暦の
 *     年月日時分を出す。0 時台は "00"。
 * F2："YYYY-MM-DDTHH:mm" に秒・ミリ秒・Z・±HH:MM が付いたすべての文字列について、
 *     文字列系 9 関数は書かれた年月日と時分をそのまま使う。
 * F3：年 0001〜9999 のすべての暦日について、曜日つきの 4 関数はグレゴリオ暦の曜日を出す。
 * F4："YYYY-MM-DD" で始まらない文字列は、日付の 7 関数がそのまま返す。formatTime は
 *     "THH:mm" を含まなければ、formatDatetime は文字列全体が F2 の形でなければ、そのまま返す。
 * F5：0 以上のすべての safe integer とロケールについて、金額は 3 桁ごとに "," で区切り、
 *     formatYen は "¥" を前に、formatYenJa は " 円" を後ろに付ける。
 * 法則が破れると、SSR（UTC）とブラウザで受領日時がずれる、半券の曜日が違う、
 * 海外の端末で "1.000 円" と出る、といったことが起きる。
 *
 * 履歴は法則ごとに作る。F1 は epoch ミリ秒。F2・F3 は 0001-01-01 からの
 * 日数・時分・末尾の形（無し・秒・ミリ秒・Z・±HH:MM）。F4 は日付の崩し方（先頭に
 * 文字・桁落ち・区切り違い・日付だけ・後ろに文字・"+0900"・任意の文字列）。F5 は金額。
 * モデルは JST を「epoch + 9 時間」の UTC の暦で、曜日を坂本の公式で、区切りを
 * 文字列の桁数から出す。曜日つきの出力は、曜日の部分（F3）とそれ以外（F2）に
 * 分けて観測する。TZ とロケールは実行中に替えられない（gap check の worker スレッドでは
 * process.env.TZ を書き換えても効かない）ので、test:oracles と oracles:gaps は
 * TZ=UTC LANG=de_DE.UTF-8 で起動する。UTC は SSR の TZ で、de_DE は既定の区切りが "."。
 *
 * 限界：TZ とロケールは起動時の 1 つずつ（UTC と de_DE）だけを試す。1952 年より前の epoch は Asia/Tokyo の歴史（地方平均時・1948〜51 年の夏時間）で
 * +9 時間にならないので扱わない。暦にない日付（"2027-13-45"）、日付で始まり F2 の形で
 * ない文字列（"2027-02-13 extra"）の日付の関数の出力、負の数・-0・小数・NaN の金額は
 * 扱わない。
 */
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type {
  ConstructedHistory,
  Observation,
  Verdict,
} from "@tanstack/oracles";
import fc from "fast-check";
import * as format from "../../src/lib/format";

// 起動時の TZ とロケールが効いていなければ、法則は UTC と de_DE を試していない。
// LC_ALL などが LANG より優先されると、ここで止める。
{
  const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  const grouped = (1234567).toLocaleString();
  if (zone !== "UTC" || grouped !== "1.234.567") {
    throw new Error(
      `format oracle は TZ=UTC LANG=de_DE.UTF-8 で起動する（今は ${zone}、${grouped}）`,
    );
  }
}

const DECISION =
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05";

type Expectations = ReadonlyArray<readonly [checkpoint: string, value: string]>;
type Observe = (checkpoint: string, value: unknown) => void;

/** 期待した書式をすべて比べる。本番が例外を投げた呼び出しは違反にする */
function checkAll(
  law: string,
  observations: ReadonlyArray<Observation>,
  expected: Expectations,
): Verdict {
  for (const o of observations) {
    if (o.checkpoint.startsWith("error:")) {
      return violation(
        o.checkpoint,
        `本番が例外を投げた: ${String(o.value)}`,
        law,
      );
    }
  }
  for (const [checkpoint, value] of expected) {
    const actual = observations.find((o) => o.checkpoint === checkpoint)?.value;
    const verdict = differs(checkpoint, law, actual, value);
    if (verdict) return verdict;
  }
  return pass;
}

function call(observe: Observe, name: string, run: () => string): void {
  try {
    observe(name, run());
  } catch (error) {
    observe(`error:${name}`, error instanceof Error ? error.message : error);
  }
}

/** checkpoint の値を差し替えた trace を返す */
function corrupt(
  trace: ReadonlyArray<Observation>,
  checkpoint: string,
  value: string,
): ReadonlyArray<Observation> {
  return trace.map((o) => (o.checkpoint === checkpoint ? { ...o, value } : o));
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

// ============================================================
// F1: epoch ミリ秒は、どの TZ で動いても JST の暦で出す
// ============================================================

type EpochHistory = { ts: number };

const HOUR = 3_600_000;
/** これより前は Asia/Tokyo が +9 時間でない（限界を参照） */
const EPOCH_MIN = Date.UTC(1952, 0, 1);
/** JST 9999-12-31 23:59:59.999 */
const EPOCH_MAX = Date.UTC(9999, 11, 31, 14, 59, 59, 999);
const epochArb: fc.Arbitrary<EpochHistory> = fc.record({
  ts: fc.integer({ min: EPOCH_MIN, max: EPOCH_MAX }),
});

/** JST の暦: epoch に 9 時間足して UTC の暦で読む */
function jst(ts: number) {
  const d = new Date(ts + 9 * HOUR);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
  };
}

function epochModel(h: EpochHistory): Expectations {
  const j = jst(h.ts);
  const time = `${pad(j.hour)}:${pad(j.minute)}`;
  return [
    ["formatEpochDatetime", `${j.year}/${pad(j.month)}/${pad(j.day)} ${time}`],
    ["formatEpochTime", time],
    ["formatEpochMonthDay", `${j.month}/${j.day}`],
    ["formatEpochMonthDayJa", `${j.month}月${j.day}日`],
  ];
}

function epochDriver(h: EpochHistory, observe: Observe): void {
  call(observe, "formatEpochDatetime", () => format.formatEpochDatetime(h.ts));
  call(observe, "formatEpochTime", () => format.formatEpochTime(h.ts));
  call(observe, "formatEpochMonthDay", () => format.formatEpochMonthDay(h.ts));
  call(observe, "formatEpochMonthDayJa", () =>
    format.formatEpochMonthDayJa(h.ts),
  );
}

const EPOCH_STATES = {
  midnight: "JST の 0 時台",
  dayShift: "UTC と JST で日付が違う",
  first: "範囲の最初（1952-01-01）",
  newYear: "JST で年が明けた直後",
} as const;

function epochReached(h: EpochHistory): Iterable<string> {
  const j = jst(h.ts);
  const states: string[] = [];
  if (j.hour === 0) states.push(EPOCH_STATES.midnight);
  if (j.day !== new Date(h.ts).getUTCDate()) states.push(EPOCH_STATES.dayShift);
  if (h.ts === EPOCH_MIN) states.push(EPOCH_STATES.first);
  if (j.month === 1 && j.day === 1 && j.hour < 9)
    states.push(EPOCH_STATES.newYear);
  return states;
}

const EPOCH_CONSTRUCTED: ReadonlyArray<ConstructedHistory<EpochHistory>> = [
  {
    name: "JST 2026-03-15 00:15",
    enters: [EPOCH_STATES.midnight, EPOCH_STATES.dayShift],
    build: (): EpochHistory => ({
      ts: Date.UTC(2026, 2, 14, 15, 15),
    }),
  },
  {
    name: "1952-01-01T00:00Z",
    enters: [EPOCH_STATES.first],
    build: (): EpochHistory => ({
      ts: EPOCH_MIN,
    }),
  },
  {
    name: "JST 2027-01-01 08:59",
    enters: [EPOCH_STATES.newYear, EPOCH_STATES.dayShift],
    build: (): EpochHistory => ({
      ts: Date.UTC(2026, 11, 31, 23, 59),
    }),
  },
];

oracleProperty({
  id: "format-F1-epoch-jst",
  law: {
    statement:
      "1952 年以降のすべての epoch ミリ秒と実行環境のすべての TZ について、formatEpochDatetime / formatEpochTime / formatEpochMonthDay / formatEpochMonthDayJa は epoch + 9 時間の暦の年月日時分を出す。0 時台は 00",
    authority: `src/lib/format.ts の JSDoc「SSR 環境（UTC）でもゲスト・主催者に同じ時刻を見せるため timeZone を明示する」「JST の時刻（"18:42"）にする」。${DECISION}: F1 を採用`,
    limits:
      "1952 年より前は Asia/Tokyo の歴史（地方平均時・夏時間）で +9 時間にならないので扱わない。実行環境の TZ は起動時の 1 つ（test:oracles と oracles:gaps は UTC）だけを試す",
  },
  owns: [
    "src/lib/format.ts#formatEpochDatetime",
    "src/lib/format.ts#formatEpochTime",
    "src/lib/format.ts#formatEpochMonthDay",
    "src/lib/format.ts#formatEpochMonthDayJa",
  ],
  histories: {
    arbitrary: epochArb,
    states: Object.values(EPOCH_STATES),
    runs: 100,
    fixedSeeds: [20261205],
    constructed: EPOCH_CONSTRUCTED,
  },
  model: epochModel,
  reached: epochReached,
  driver: epochDriver,
  check: (_h, observations, expected) => checkAll("F1", observations, expected),
  calibrations: [
    {
      name: "0 時台を 24 時と書く",
      law: "F1",
      history: { constructed: "JST 2026-03-15 00:15" },
      corrupt: (trace) =>
        corrupt(trace, "formatEpochDatetime", "2026/03/15 24:15"),
    },
    {
      name: "実行環境の TZ（UTC）の日付を出す",
      law: "F1",
      history: { constructed: "JST 2026-03-15 00:15" },
      corrupt: (trace) => corrupt(trace, "formatEpochMonthDay", "3/14"),
    },
  ],
});

// ============================================================
// F2・F3: 書かれた日付をそのまま使い、曜日は暦で出す
// ============================================================

/** 0001-01-01 から 9999-12-31 までの日数 */
const LAST_DAY = 3_652_058;
const TAILS = [
  "",
  ":ss",
  ":ss.sss",
  "Z",
  ":ssZ",
  ":ss.sssZ",
  "+hh:mm",
  "-hh:mm",
  ":ss+hh:mm",
  ":ss.sss-hh:mm",
] as const;
type Tail = (typeof TAILS)[number];

type DatetimeHistory = {
  /** 0001-01-01 からの日数 */
  dayIndex: number;
  hour: number;
  minute: number;
  tail: Tail;
  /** 秒・ミリ秒・オフセットの数字に使う */
  noise: number;
};

const datetimeArb: fc.Arbitrary<DatetimeHistory> = fc.record({
  dayIndex: fc.oneof(
    fc.integer({ min: 0, max: LAST_DAY }),
    // 0001〜0099 年（Date.UTC が 1900 年代に読み替える年）を厚めに
    fc.integer({ min: 0, max: 36_158 }),
  ),
  hour: fc.integer({ min: 0, max: 23 }),
  minute: fc.integer({ min: 0, max: 59 }),
  tail: fc.constantFrom(...TAILS),
  noise: fc.integer({ min: 0, max: 99_999 }),
});

/** 日数から年月日を出す（setUTCFullYear なら年 0〜99 も読み替えない） */
function calendarDate(dayIndex: number) {
  const d = new Date(0);
  d.setUTCFullYear(1, 0, 1 + dayIndex);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

/** 年月日から 0001-01-01 からの日数を出す（構成済み履歴用） */
function dayIndexOf(year: number, month: number, day: number): number {
  const d = new Date(0);
  d.setUTCFullYear(year, month - 1, day);
  const first = new Date(0);
  first.setUTCFullYear(1, 0, 1);
  return Math.round((d.getTime() - first.getTime()) / (24 * HOUR));
}

/** 坂本の公式。0 = 日曜 */
function weekdayOf(year: number, month: number, day: number): number {
  const t = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4];
  const y = month < 3 ? year - 1 : year;
  return (
    (y +
      Math.floor(y / 4) -
      Math.floor(y / 100) +
      Math.floor(y / 400) +
      t[month - 1] +
      day) %
    7
  );
}
const WEEK_EN = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const WEEK_JA = ["日", "月", "火", "水", "木", "金", "土"];

type DatetimePlan = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  tail: Tail;
  /** "+hh:mm" の時の部分 */
  offsetHours: number;
  text: string;
};

function resolveDatetime(h: DatetimeHistory): DatetimePlan {
  const { year, month, day } = calendarDate(h.dayIndex);
  const ss = pad(h.noise % 60);
  const ms = pad(h.noise % 1000, 3);
  const offsetHours = h.noise % 15;
  const tail = h.tail
    .replace("ss.sss", `${ss}.${ms}`)
    .replace("ss", ss)
    .replace("hh:mm", `${pad(offsetHours)}:${pad((h.noise % 4) * 15)}`);
  const text = `${pad(year, 4)}-${pad(month)}-${pad(day)}T${pad(h.hour)}:${pad(h.minute)}${tail}`;
  return {
    year,
    month,
    day,
    hour: h.hour,
    minute: h.minute,
    tail: h.tail,
    offsetHours,
    text,
  };
}

/** 書かれた日付と時刻の部分。曜日の位置は「曜日」の印にしておく */
function writtenModel(p: DatetimePlan): Expectations {
  const time = `${pad(p.hour)}:${pad(p.minute)}`;
  const y = pad(p.year, 4);
  return [
    ["formatDatetime", `${y}/${pad(p.month)}/${pad(p.day)} ${time}`],
    ["formatDate", `${y}/${pad(p.month)}/${pad(p.day)}`],
    ["formatTime", time],
    ["formatDateJa", `${p.year}年${p.month}月${p.day}日`],
    ["formatMonthDay", `${p.month}/${p.day}`],
    ["formatMonthDayDot", `${p.month}.${p.day} 曜日`],
    ["formatDateDot", `${p.year}.${p.month}.${p.day} 曜日`],
    ["formatDateDotPadded", `${p.year}.${pad(p.month)}.${pad(p.day)} 曜日`],
    ["formatDatetimeWeekday", `${p.year}/${p.month}/${p.day}（曜日）${time}`],
  ];
}

function weekdayModel(p: DatetimePlan): Expectations {
  const w = weekdayOf(p.year, p.month, p.day);
  return [
    ["weekday:formatMonthDayDot", WEEK_EN[w]],
    ["weekday:formatDateDot", WEEK_EN[w]],
    ["weekday:formatDateDotPadded", WEEK_EN[w]],
    ["weekday:formatDatetimeWeekday", WEEK_JA[w]],
  ];
}

const EN_WEEK = /^(.*) ([A-Z]{3})$/;
const JA_WEEK = /^(.*)（(.)）(.*)$/;

/** 曜日つきの出力を、曜日の部分とそれ以外に分けて観測する */
function observeWithWeekday(
  observe: Observe,
  name: string,
  run: () => string,
  split: (out: string) => [rest: string, weekday: string] | null,
): void {
  try {
    const out = run();
    const parts = split(out);
    observe(name, parts ? parts[0] : out);
    observe(`weekday:${name}`, parts ? parts[1] : null);
  } catch (error) {
    observe(`error:${name}`, error instanceof Error ? error.message : error);
  }
}

const splitEn = (out: string): [string, string] | null => {
  const m = EN_WEEK.exec(out);
  return m ? [`${m[1]} 曜日`, m[2]] : null;
};
const splitJa = (out: string): [string, string] | null => {
  const m = JA_WEEK.exec(out);
  return m ? [`${m[1]}（曜日）${m[3]}`, m[2]] : null;
};

function datetimeDriver(p: DatetimePlan, observe: Observe): void {
  for (const name of [
    "formatDatetime",
    "formatDate",
    "formatTime",
    "formatDateJa",
    "formatMonthDay",
  ] as const)
    call(observe, name, () => format[name](p.text));
  for (const name of [
    "formatMonthDayDot",
    "formatDateDot",
    "formatDateDotPadded",
  ] as const)
    observeWithWeekday(observe, name, () => format[name](p.text), splitEn);
  observeWithWeekday(
    observe,
    "formatDatetimeWeekday",
    () => format.formatDatetimeWeekday(p.text),
    splitJa,
  );
}

const DATETIME_STATES = {
  offsetEarly: "+hh:mm 付きで、UTC に直すと前日になる時刻",
  utcZ: "Z 付き",
  seconds: "秒とミリ秒付き",
  bare: "末尾なし",
  twoDigitYear: "年 0001〜0099",
  leapDay: "2 月 29 日",
  yearEnd: "12 月 31 日",
} as const;

function datetimeReached(p: DatetimePlan): string[] {
  const states: string[] = [];
  if (p.tail.includes("+") && p.hour < p.offsetHours)
    states.push(DATETIME_STATES.offsetEarly);
  if (p.tail.endsWith("Z")) states.push(DATETIME_STATES.utcZ);
  if (p.tail.startsWith(":ss.sss")) states.push(DATETIME_STATES.seconds);
  if (p.tail === "") states.push(DATETIME_STATES.bare);
  if (p.year < 100) states.push(DATETIME_STATES.twoDigitYear);
  if (p.month === 2 && p.day === 29) states.push(DATETIME_STATES.leapDay);
  if (p.month === 12 && p.day === 31) states.push(DATETIME_STATES.yearEnd);
  return states;
}

const at = (
  year: number,
  month: number,
  day: number,
  hour: number,
  tail: Tail,
  noise: number,
): DatetimeHistory => ({
  dayIndex: dayIndexOf(year, month, day),
  hour,
  minute: 0,
  tail,
  noise,
});

const DATETIME_CONSTRUCTED: ReadonlyArray<ConstructedHistory<DatetimeHistory>> =
  [
    {
      // noise 9 → 秒 09・オフセット +09:15
      name: "2026-03-15T01:00:09+09:15（UTC では前日）",
      enters: [DATETIME_STATES.offsetEarly],
      build: () => at(2026, 3, 15, 1, ":ss+hh:mm", 9),
    },
    {
      name: "2027-02-13T19:00Z",
      enters: [DATETIME_STATES.utcZ],
      build: () => at(2027, 2, 13, 19, "Z", 0),
    },
    {
      name: "2027-02-13T19:00:30.030-06:30",
      enters: [DATETIME_STATES.seconds],
      build: () => at(2027, 2, 13, 19, ":ss.sss-hh:mm", 30),
    },
    {
      name: "2027-02-13T19:00",
      enters: [DATETIME_STATES.bare],
      build: () => at(2027, 2, 13, 19, "", 0),
    },
    {
      name: "0001-01-01T00:00（月曜）",
      enters: [DATETIME_STATES.twoDigitYear, DATETIME_STATES.bare],
      build: () => at(1, 1, 1, 0, "", 0),
    },
    {
      name: "0099-12-31T23:00",
      enters: [
        DATETIME_STATES.twoDigitYear,
        DATETIME_STATES.yearEnd,
        DATETIME_STATES.bare,
      ],
      build: () => at(99, 12, 31, 23, "", 0),
    },
    {
      name: "2028-02-29T12:00Z",
      enters: [DATETIME_STATES.leapDay, DATETIME_STATES.utcZ],
      build: () => at(2028, 2, 29, 12, "Z", 0),
    },
  ];

function datetimeHistories(states: ReadonlyArray<string>) {
  return {
    arbitrary: datetimeArb,
    states,
    measured: Object.values(DATETIME_STATES).filter((s) => !states.includes(s)),
    runs: 100,
    fixedSeeds: [20261205],
    // 構成済み履歴は、この法則が宣言した状態だけを名指しする
    constructed: DATETIME_CONSTRUCTED.filter((c) =>
      c.enters.some((s) => states.includes(s)),
    ).map((c) => ({
      ...c,
      enters: c.enters.filter((s) => states.includes(s)),
    })),
  };
}

oracleProperty({
  id: "format-F2-written-date",
  law: {
    statement:
      '"YYYY-MM-DDTHH:mm" に秒・ミリ秒・Z・±HH:MM が付いたすべての文字列について、文字列系の 9 関数は書かれた年月日と時分をそのまま使う（TZ で日付を動かさない）',
    authority: `src/lib/format.ts 冒頭の表「入力は "YYYY-MM-DDTHH:mm..." の文字列。書かれた日付をそのまま使い、タイムゾーンを経由しない」と関数ごとの例。${DECISION}: F2 を採用`,
    limits:
      "暦にない日付と、日付で始まり F2 の形でない文字列は扱わない。曜日の部分は F3 が見る",
  },
  owns: [
    "src/lib/format.ts#formatDatetime",
    "src/lib/format.ts#formatDate",
    "src/lib/format.ts#formatTime",
    "src/lib/format.ts#formatDateJa",
    "src/lib/format.ts#formatMonthDay",
    "src/lib/format.ts#formatMonthDayDot",
    "src/lib/format.ts#formatDateDot",
    "src/lib/format.ts#formatDateDotPadded",
    "src/lib/format.ts#formatDatetimeWeekday",
  ],
  histories: datetimeHistories([
    DATETIME_STATES.offsetEarly,
    DATETIME_STATES.utcZ,
    DATETIME_STATES.seconds,
    DATETIME_STATES.bare,
  ]),
  resolve: resolveDatetime,
  model: writtenModel,
  reached: datetimeReached,
  driver: datetimeDriver,
  check: (_p, observations, expected) => checkAll("F2", observations, expected),
  calibrations: [
    {
      name: "+09:15 を UTC に直して前日にする",
      law: "F2",
      history: { constructed: "2026-03-15T01:00:09+09:15（UTC では前日）" },
      corrupt: (trace) => corrupt(trace, "formatDate", "2026/03/14"),
    },
  ],
});

oracleProperty({
  id: "format-F3-weekday",
  law: {
    statement:
      "年 0001〜9999 のすべての暦日について、formatMonthDayDot / formatDateDot / formatDateDotPadded / formatDatetimeWeekday はグレゴリオ暦の曜日を出す",
    authority: `src/lib/format.ts 冒頭の表（"2.13 SAT"、"2027/2/13（土）19:00"）。${DECISION}: F3 を採用し、年 0001〜0099 の曜日のずれをバグとして直す`,
    limits: "暦にない日付は扱わない",
  },
  owns: [
    "src/lib/format.ts#formatMonthDayDot",
    "src/lib/format.ts#formatDateDot",
    "src/lib/format.ts#formatDateDotPadded",
    "src/lib/format.ts#formatDatetimeWeekday",
  ],
  histories: datetimeHistories([
    DATETIME_STATES.twoDigitYear,
    DATETIME_STATES.leapDay,
    DATETIME_STATES.yearEnd,
  ]),
  resolve: resolveDatetime,
  model: weekdayModel,
  reached: datetimeReached,
  driver: datetimeDriver,
  check: (_p, observations, expected) => checkAll("F3", observations, expected),
  calibrations: [
    {
      name: "2028-02-29 を 3 月 1 日の曜日にする",
      law: "F3",
      history: { constructed: "2028-02-29T12:00Z" },
      corrupt: (trace) => corrupt(trace, "weekday:formatDateDot", "THU"),
    },
  ],
});

// ============================================================
// F4: 日付として読めない文字列はそのまま返す
// ============================================================

const BREAKS = [
  "prefix",
  "shortMonth",
  "slash",
  "dateOnly",
  "suffix",
  "compactOffset",
  "free",
] as const;
type Break = (typeof BREAKS)[number];
type UnreadableHistory = { base: DatetimeHistory; how: Break; junk: string };

const unreadableArb: fc.Arbitrary<UnreadableHistory> = fc.record({
  base: datetimeArb,
  how: fc.constantFrom(...BREAKS),
  junk: fc.string({ unit: "binary", maxLength: 12 }),
});

function resolveUnreadable(h: UnreadableHistory): string {
  const text = resolveDatetime({ ...h.base, tail: "" }).text;
  switch (h.how) {
    case "prefix":
      return `x${text}`;
    case "shortMonth":
      return `${text.slice(0, 5)}${Number(text.slice(5, 7))}${text.slice(7)}`;
    case "slash":
      return text.replaceAll("-", "/");
    case "dateOnly":
      return text.slice(0, 10);
    case "suffix":
      return `${text} ${h.junk}`;
    case "compactOffset":
      return `${text}+0900`;
    case "free":
      return h.junk;
  }
}

const DATE_PREFIX = /^\d{4}-\d{2}-\d{2}/;
const TIME_PART = /T\d{2}:\d{2}/;
const F2_SHAPE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/;

const DATE_FUNCTIONS = [
  "formatDate",
  "formatDateJa",
  "formatMonthDay",
  "formatMonthDayDot",
  "formatDateDot",
  "formatDateDotPadded",
  "formatDatetimeWeekday",
] as const;

/** 法則が「そのまま返す」と決める関数だけを並べる */
function unreadableModel(text: string): Expectations {
  const expected: Array<readonly [string, string]> = [];
  if (!DATE_PREFIX.test(text))
    for (const name of DATE_FUNCTIONS) expected.push([name, text]);
  if (!TIME_PART.test(text)) expected.push(["formatTime", text]);
  if (!F2_SHAPE.test(text)) expected.push(["formatDatetime", text]);
  return expected;
}

const UNREADABLE_STATES = {
  noDate: "日付で始まらない",
  dateOnly: "日付だけで時刻が無い",
  dateWithJunk: "日付で始まり F2 の形でない",
  timeWithoutDate: "日付で始まらないが THH:mm を含む",
  empty: "空文字列",
} as const;

oracleProperty({
  id: "format-F4-unreadable",
  law: {
    statement:
      '"YYYY-MM-DD" で始まらない文字列は、日付の 7 関数がそのまま返す。formatTime は "THH:mm" を含まなければ、formatDatetime は文字列全体が F2 の形でなければ、そのまま返す',
    authority: `消した src/lib/format.test.ts の「日付として読めない文字列はそのまま返す」（"未定"）。${DECISION}: F4 を採用`,
    limits:
      "日付で始まり F2 の形でない文字列について、日付の関数が何を返すかは扱わない（先頭の日付を読む）",
  },
  owns: [
    "src/lib/format.ts#formatDatetime",
    "src/lib/format.ts#formatDate",
    "src/lib/format.ts#formatTime",
    "src/lib/format.ts#formatDateJa",
    "src/lib/format.ts#formatMonthDay",
    "src/lib/format.ts#formatMonthDayDot",
    "src/lib/format.ts#formatDateDot",
    "src/lib/format.ts#formatDateDotPadded",
    "src/lib/format.ts#formatDatetimeWeekday",
  ],
  histories: {
    arbitrary: unreadableArb,
    states: Object.values(UNREADABLE_STATES),
    runs: 100,
    fixedSeeds: [20261205],
    constructed: [
      {
        name: "未定",
        enters: [UNREADABLE_STATES.noDate],
        build: (g): UnreadableHistory => ({ ...g, how: "free", junk: "未定" }),
      },
      {
        name: "空文字列",
        enters: [UNREADABLE_STATES.noDate, UNREADABLE_STATES.empty],
        build: (g): UnreadableHistory => ({ ...g, how: "free", junk: "" }),
      },
      {
        name: "日付だけ",
        enters: [UNREADABLE_STATES.dateOnly],
        build: (g): UnreadableHistory => ({ ...g, how: "dateOnly" }),
      },
      {
        name: "+0900 のオフセット",
        enters: [UNREADABLE_STATES.dateWithJunk],
        build: (g): UnreadableHistory => ({ ...g, how: "compactOffset" }),
      },
      {
        name: "先頭に x",
        enters: [UNREADABLE_STATES.noDate, UNREADABLE_STATES.timeWithoutDate],
        build: (g): UnreadableHistory => ({ ...g, how: "prefix" }),
      },
    ],
  },
  resolve: resolveUnreadable,
  model: unreadableModel,
  reached: (text) => {
    const states: string[] = [];
    if (!DATE_PREFIX.test(text)) states.push(UNREADABLE_STATES.noDate);
    if (text === "") states.push(UNREADABLE_STATES.empty);
    if (/^\d{4}-\d{2}-\d{2}$/.test(text))
      states.push(UNREADABLE_STATES.dateOnly);
    if (DATE_PREFIX.test(text) && !F2_SHAPE.test(text) && text.length > 10)
      states.push(UNREADABLE_STATES.dateWithJunk);
    if (!DATE_PREFIX.test(text) && TIME_PART.test(text))
      states.push(UNREADABLE_STATES.timeWithoutDate);
    return states;
  },
  driver: (text, observe) => {
    for (const name of [
      ...DATE_FUNCTIONS,
      "formatTime",
      "formatDatetime",
    ] as const)
      call(observe, name, () => format[name](text));
  },
  check: (_text, observations, expected) =>
    checkAll("F4", observations, expected),
  calibrations: [
    {
      name: "読めない文字列を空にする",
      law: "F4",
      history: { constructed: "未定" },
      corrupt: (trace) => corrupt(trace, "formatDateJa", ""),
    },
  ],
});

// ============================================================
// F5: 金額は 3 桁ごとに "," で区切る
// ============================================================

type AmountHistory = { amount: number };

const amountArb: fc.Arbitrary<AmountHistory> = fc.record({
  amount: fc.oneof(
    fc.constantFrom(0, 999, 1000, 999_999, 1_000_000),
    fc.integer({ min: 0, max: 100_000 }),
    fc.maxSafeNat(),
  ),
});

/** 右から 3 桁ごとに "," を入れる */
function grouped(amount: number): string {
  const digits = String(amount);
  let out = "";
  for (let i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += ",";
    out += digits[i];
  }
  return out;
}

const AMOUNT_STATES = {
  zero: "0",
  three: "3 桁ちょうど",
  four: "4 桁",
  seven: "7 桁以上",
} as const;

oracleProperty({
  id: "format-F5-yen",
  law: {
    statement:
      '0 以上のすべての safe integer と実行環境のすべてのロケールについて、formatYenNumber は 3 桁ごとに "," で区切った数字を返し、formatYen は先頭に "¥"、formatYenJa は末尾に " 円" を付ける',
    authority: `src/lib/format.ts の表（formatYen "¥1,000"、formatYenJa "1,000 円"、formatYenNumber "61,000"）。${DECISION}: F5 を採用`,
    limits:
      "負の数・-0・小数・NaN・Infinity は扱わない。ロケールは実行時の LANG（test:oracles と oracles:gaps は de_DE）の 1 つだけを試す",
  },
  owns: [
    "src/lib/format.ts#formatYen",
    "src/lib/format.ts#formatYenJa",
    "src/lib/format.ts#formatYenNumber",
  ],
  histories: {
    arbitrary: amountArb,
    states: Object.values(AMOUNT_STATES),
    runs: 100,
    fixedSeeds: [20261205],
    constructed: [
      {
        name: "0 円",
        enters: [AMOUNT_STATES.zero],
        build: (): AmountHistory => ({ amount: 0 }),
      },
      {
        name: "999 円",
        enters: [AMOUNT_STATES.three],
        build: (): AmountHistory => ({ amount: 999 }),
      },
      {
        name: "1000 円",
        enters: [AMOUNT_STATES.four],
        build: (): AmountHistory => ({ amount: 1000 }),
      },
      {
        name: "1234567 円",
        enters: [AMOUNT_STATES.seven],
        build: (): AmountHistory => ({ amount: 1_234_567 }),
      },
    ],
  },
  model: ({ amount }): Expectations => [
    ["formatYenNumber", grouped(amount)],
    ["formatYen", `¥${grouped(amount)}`],
    ["formatYenJa", `${grouped(amount)} 円`],
  ],
  reached: ({ amount }) => {
    const n = String(amount).length;
    const states: string[] = [];
    if (amount === 0) states.push(AMOUNT_STATES.zero);
    if (n === 3) states.push(AMOUNT_STATES.three);
    if (n === 4) states.push(AMOUNT_STATES.four);
    if (n >= 7) states.push(AMOUNT_STATES.seven);
    return states;
  },
  driver: ({ amount }, observe) => {
    call(observe, "formatYenNumber", () => format.formatYenNumber(amount));
    call(observe, "formatYen", () => format.formatYen(amount));
    call(observe, "formatYenJa", () => format.formatYenJa(amount));
  },
  check: (_h, observations, expected) => checkAll("F5", observations, expected),
  calibrations: [
    {
      name: "ドイツ式の区切り",
      law: "F5",
      history: { constructed: "1234567 円" },
      corrupt: (trace) => corrupt(trace, "formatYenJa", "1.234.567 円"),
    },
  ],
});
