/*
 * この oracle は、イベントの中の画面の URL と、URL から開いているタブを引く関数が
 * 互いに逆になっていることを保証する。見るのは eventPath が返す文字列と
 * eventTabOfSegment が返すタブ。対象は src/lib/event-routes.ts。
 *
 * ```ts
 * eventPath("e1") // → "/events/e1": ホームはセグメントが無い
 * eventPath("e1", "invitations", "filter=unpaid") // → "/events/e1/invitations?filter=unpaid"
 * eventTabOfSegment("invitations") // → "invitations": eventPath の逆
 * eventTabOfSegment(null) // → "home"
 * eventTabOfSegment("home") // → null: ホームの URL に "home" というセグメントは無い
 * ```
 *
 * 間違えやすいのは、ホームと設定の扱い。ホームはタブだがセグメントを持たないので、
 * セグメントが無いことがホームを指し、"home" という文字列はどのタブも指さない。
 * 設定はセグメントを持つがタブではないので、URL は作れても引くと null になる。
 *
 * 動く部品は 2 つある。画面ごとのセグメント（ホームは無し、それ以外は画面の名前）と、
 * タブの並び（ホーム・プログラム・出演者・招待・受付）。
 *
 * 法則は 2 つ。
 * R1："/" "?" "#" を含まないすべての eventId、すべての画面、すべての query について、
 *     eventPath はホームなら /events/{id}、それ以外は /events/{id}/{画面の名前} を返し、
 *     query が空でなければ ?{query} を付ける。
 * R2：すべてのタブについて、eventPath の第 4 セグメントを eventTabOfSegment に渡すと
 *     そのタブが返る。設定と、タブのセグメントでないすべての文字列は null。
 * 法則が破れると、タブのリンクが別の画面に飛ぶ、開いているタブに印が付かない、
 * といったことが起きる。
 *
 * 履歴は、R1 が eventId・画面（省略を含む）・query（省略・空・任意の文字列）、
 * R2 がセグメント（null・タブ・設定・"home"・空・プロトタイプの名前・任意の文字列）。
 * モデルは法則の文から URL とタブを出す。R2 の driver は、どの履歴でもすべてのタブの
 * URL を作って往復も観測する。
 *
 * 限界：eventId はエンコードしないので、"/" "?" "#" を含む id は扱わない。
 */
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import fc from "fast-check";
import { eventPath, eventTabOfSegment } from "../../src/lib/event-routes";

const DECISION =
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05";

const TABS = [
  "home",
  "program",
  "performers",
  "invitations",
  "reception",
] as const;
const PAGES = [...TABS, "settings"] as const;
type Page = (typeof PAGES)[number];

function checkAll(
  law: string,
  observations: ReadonlyArray<Observation>,
  expected: ReadonlyArray<readonly [string, unknown]>,
): Verdict {
  const error = observations.find((o) => o.checkpoint === "error");
  if (error) {
    return violation(
      "error",
      `本番が例外を投げた: ${String(error.value)}`,
      law,
    );
  }
  for (const [checkpoint, value] of expected) {
    const actual = observations.find((o) => o.checkpoint === checkpoint)?.value;
    const verdict = differs(checkpoint, law, actual, value);
    if (verdict) return verdict;
  }
  return pass;
}

function corrupt(
  trace: ReadonlyArray<Observation>,
  checkpoint: string,
  value: unknown,
): ReadonlyArray<Observation> {
  return trace.map((o) => (o.checkpoint === checkpoint ? { ...o, value } : o));
}

// ============================================================
// R1: URL の形
// ============================================================

type PathHistory = {
  eventId: string;
  /** null は page を省いて呼ぶ */
  page: Page | null;
  /** null は query を省いて呼ぶ */
  query: string | null;
};

const pathArb: fc.Arbitrary<PathHistory> = fc.record({
  eventId: fc.stringMatching(/^[^/?#]{1,24}$/),
  page: fc.constantFrom<Page | null>(null, ...PAGES),
  query: fc.oneof(
    fc.constant(null),
    fc.constant(""),
    fc.string({ minLength: 1, maxLength: 20 }),
  ),
});

function pathModel(h: PathHistory): ReadonlyArray<readonly [string, string]> {
  const page = h.page ?? "home";
  // 画面を省いた呼び出しには query を渡せない
  const query = h.page === null ? null : h.query;
  const base =
    page === "home" ? `/events/${h.eventId}` : `/events/${h.eventId}/${page}`;
  return [["path", query ? `${base}?${query}` : base]];
}

function pathDriver(
  h: PathHistory,
  observe: (checkpoint: string, value: unknown) => void,
): void {
  try {
    const path =
      h.page === null
        ? eventPath(h.eventId)
        : h.query === null
          ? eventPath(h.eventId, h.page)
          : eventPath(h.eventId, h.page, h.query);
    observe("path", path);
  } catch (error) {
    observe("error", error instanceof Error ? error.message : error);
  }
}

const PATH_STATES = {
  omitted: "画面を省く",
  home: "ホームを名指しする",
  settings: "設定",
  tab: "ホーム以外のタブ",
  emptyQuery: "空の query",
  query: "空でない query",
} as const;

oracleProperty({
  id: "event-routes-R1-path",
  law: {
    statement:
      '"/" "?" "#" を含まないすべての eventId、すべての画面、すべての query について、eventPath はホームなら /events/{id}、それ以外は /events/{id}/{画面の名前} を返し、query が空でなければ ?{query} を付ける',
    authority: `src/lib/event-routes.ts の JSDoc「イベントの中の画面の URL。page を省くとホーム。query は絞り込みなど（"filter=unpaid"）。先頭の "?" は付けない」「ホームはセグメントが無い」。${DECISION}: R1 を採用`,
    limits: 'eventId はエンコードしない。"/" "?" "#" を含む id は扱わない',
  },
  owns: ["src/lib/event-routes.ts#eventPath"],
  histories: {
    arbitrary: pathArb,
    states: Object.values(PATH_STATES),
    runs: 100,
    fixedSeeds: [20261205],
    constructed: [
      {
        name: "e1 のホーム（省略）",
        enters: [PATH_STATES.omitted],
        build: (g): PathHistory => ({ ...g, page: null, query: null }),
      },
      {
        name: "ホームに空の query",
        enters: [PATH_STATES.home, PATH_STATES.emptyQuery],
        build: (g): PathHistory => ({ ...g, page: "home", query: "" }),
      },
      {
        name: "設定",
        enters: [PATH_STATES.settings],
        build: (g): PathHistory => ({ ...g, page: "settings", query: null }),
      },
      {
        name: "招待の未払いの絞り込み",
        enters: [PATH_STATES.tab, PATH_STATES.query],
        build: (g): PathHistory => ({
          ...g,
          page: "invitations",
          query: "filter=unpaid",
        }),
      },
    ],
  },
  model: pathModel,
  reached: (h) => {
    const states: string[] = [];
    if (h.page === null) states.push(PATH_STATES.omitted);
    if (h.page === "home") states.push(PATH_STATES.home);
    if (h.page === "settings") states.push(PATH_STATES.settings);
    if (h.page !== null && h.page !== "home" && h.page !== "settings")
      states.push(PATH_STATES.tab);
    if (h.page !== null && h.query === "") states.push(PATH_STATES.emptyQuery);
    if (h.page !== null && h.query) states.push(PATH_STATES.query);
    return states;
  },
  driver: pathDriver,
  check: (_h, observations, expected) => checkAll("R1", observations, expected),
  calibrations: [
    {
      name: "空の query に ? を付ける",
      law: "R1",
      history: { constructed: "ホームに空の query" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "path" ? { ...o, value: `${String(o.value)}?` } : o,
        ),
    },
  ],
});

// ============================================================
// R2: セグメントからタブを引く（eventPath の逆）
// ============================================================

type SegmentHistory = { segment: string | null };

const segmentArb: fc.Arbitrary<SegmentHistory> = fc.record({
  segment: fc.oneof(
    fc.constantFrom<string | null>(
      null,
      ...PAGES,
      "",
      "constructor",
      "__proto__",
      "Program",
    ),
    fc.string({ maxLength: 12 }),
  ),
});

/** タブのセグメントはタブの名前。ホームはセグメントが無い */
function tabOf(segment: string | null): string | null {
  if (segment === null) return "home";
  return TABS.find((tab) => tab !== "home" && tab === segment) ?? null;
}

function segmentModel(
  h: SegmentHistory,
): ReadonlyArray<readonly [string, unknown]> {
  return [
    ["tab", tabOf(h.segment)],
    ...TABS.map((tab) => [`roundTrip:${tab}`, tab] as const),
    ["roundTrip:settings", null],
  ];
}

function segmentDriver(
  h: SegmentHistory,
  observe: (checkpoint: string, value: unknown) => void,
): void {
  try {
    observe("tab", eventTabOfSegment(h.segment));
    for (const page of PAGES) {
      // /events/{id}/{segment} の第 4 セグメント。無ければ null
      const segment = eventPath("e1", page).split("/")[3] ?? null;
      observe(`roundTrip:${page}`, eventTabOfSegment(segment));
    }
  } catch (error) {
    observe("error", error instanceof Error ? error.message : error);
  }
}

const SEGMENT_STATES = {
  none: "セグメントが無い",
  tab: "タブのセグメント",
  settings: "設定のセグメント",
  homeWord: '"home" という文字列',
  prototype: "プロトタイプの名前",
  other: "どれでもない文字列",
} as const;

oracleProperty({
  id: "event-routes-R2-tab-of-segment",
  law: {
    statement:
      "すべてのタブについて、eventPath の第 4 セグメントを eventTabOfSegment に渡すとそのタブが返る。設定と、タブのセグメントでないすべての文字列は null",
    authority: `src/lib/event-routes.ts の JSDoc「/events/:id 直下のセグメントから、開いているタブを引く（eventPath の逆）。セグメントが無ければホーム。設定やタブでない画面なら null」。${DECISION}: R2 を採用`,
    limits: 'eventPath の往復は eventId "e1" だけで作る（id は R1 が見る）',
  },
  owns: ["src/lib/event-routes.ts#eventTabOfSegment"],
  histories: {
    arbitrary: segmentArb,
    states: Object.values(SEGMENT_STATES),
    runs: 100,
    fixedSeeds: [20261205],
    constructed: [
      {
        name: "セグメント無し",
        enters: [SEGMENT_STATES.none],
        build: (): SegmentHistory => ({ segment: null }),
      },
      {
        name: "invitations",
        enters: [SEGMENT_STATES.tab],
        build: (): SegmentHistory => ({ segment: "invitations" }),
      },
      {
        name: "settings",
        enters: [SEGMENT_STATES.settings],
        build: (): SegmentHistory => ({ segment: "settings" }),
      },
      {
        name: "home という文字列",
        enters: [SEGMENT_STATES.homeWord],
        build: (): SegmentHistory => ({ segment: "home" }),
      },
      {
        name: "__proto__",
        enters: [SEGMENT_STATES.prototype],
        build: (): SegmentHistory => ({ segment: "__proto__" }),
      },
      {
        name: "Program（大文字違い）",
        enters: [SEGMENT_STATES.other],
        build: (): SegmentHistory => ({ segment: "Program" }),
      },
    ],
  },
  model: segmentModel,
  reached: (h) => {
    const s = h.segment;
    if (s === null) return [SEGMENT_STATES.none];
    if (s === "settings") return [SEGMENT_STATES.settings];
    if (s === "home") return [SEGMENT_STATES.homeWord];
    if (s === "constructor" || s === "__proto__")
      return [SEGMENT_STATES.prototype];
    if ((TABS as ReadonlyArray<string>).includes(s))
      return [SEGMENT_STATES.tab];
    return [SEGMENT_STATES.other];
  },
  driver: segmentDriver,
  check: (_h, observations, expected) => checkAll("R2", observations, expected),
  calibrations: [
    {
      name: '"home" という文字列をホームにする',
      law: "R2",
      history: { constructed: "home という文字列" },
      corrupt: (trace) => corrupt(trace, "tab", "home"),
    },
    {
      name: "設定の URL を開いているタブにする",
      law: "R2",
      history: { constructed: "settings" },
      corrupt: (trace) => corrupt(trace, "roundTrip:settings", "home"),
    },
  ],
});
