/*
 * この oracle は、トップの「この端末で開いた招待状」が要約 API の応答から、端末の token を
 * 忘れるか、失敗の券を出すか、イベント名と日時の券を出すかを、guest-summary.ts のコメント
 * どおりに決めることを保証する。対象は resolveGuestSummary が返す判定。
 *
 * ```ts
 * resolveGuestSummary(() => 404) // → { state: "forget" }
 * resolveGuestSummary(() => 200 { ended: true, … }) // → { state: "forget" }
 * resolveGuestSummary(() => 200 { eventName, startDatetime, ended: false })
 * // → { state: "loaded", eventName, startDatetime }
 * resolveGuestSummary(() => 503 | 403 | 410 | 429 | 通信エラー | 本文が読めない 200)
 * // → { state: "failed" }：token は残す
 * ```
 *
 * 間違えやすいのは、404 以外の失敗。「招待が無い・無効」を伝えるのは 404 だけで、403 や
 * 429 は配信側のブロックや回数制限でも返る。4xx をまとめて「もう無い」と読むと、一時的な
 * 失敗でゲストがトップから招待状に戻れなくなる。Wi-Fi のログイン画面のように 200 で HTML が
 * 返る応答も、本文が読めないので失敗として扱う。
 *
 * 動く部品は 2 つ。応答の「status」（200・404・それ以外）と、200 の「本文」（読めるか、
 * ended か）。request が reject したら（通信エラー）、status も本文も無い。
 *
 * 法則は 3 つ。
 * T1：判定が forget になるのは、status が 404 か、200 で本文の ended が true のときだけ。
 * T2：それ以外の失敗（200 と 404 以外の status、本文が読めない 200、request の reject）は
 *     すべて failed になる。resolveGuestSummary はどの応答でも reject しない。
 * T3：200 で ended が false なら loaded になり、eventName と startDatetime（null も）は
 *     本文の値そのまま。
 * 法則が破れると、終わった会の招待状がトップに出続けるか、一時的な失敗で招待状が
 * 端末から消えるか、券に別の名前や日時が出る。
 *
 * 履歴は、互いに独立な応答の列（1〜64 個）。応答は request の 4 通り（reject、200 以外の
 * status、本文が読めない 200、本文つきの 200）。status は Hono の StatusCode から 200 を
 * 除いたすべての値で、404 の隣の値（403、410 など）を毎回通るよう、すべての status を
 * 並べた構成済み履歴を置く。本文はどんな文字列のイベント名と、null を含む日時、ended の
 * 真偽。モデルは法則の文を、応答の種類ごとの表にしたもの。Driver は応答ごとに request を
 * 偽の応答で差し替えて resolveGuestSummary を呼び、結果か、reject したらその理由を観測する。
 *
 * 限界：status は Hono の StatusCode の型が許す値に限る（520 のような非公式の値は型に
 * 無い）。200 で読めた本文の形は API の型どおりとし、形の違う JSON は試さない。abort は
 * request の reject として扱い、フック側で捨てる。
 */
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { ConstructedHistory, Observation } from "@tanstack/oracles";
import fc from "fast-check";
import type { StatusCode } from "hono/utils/http-status";
import {
  type GuestSummaryBody,
  type GuestSummaryResponse,
  type GuestSummaryVerdict,
  resolveGuestSummary,
} from "../../src/lib/guest-summary";

// ============================================================
// 履歴の文法
// ============================================================

type OtherStatus = Exclude<StatusCode, 200>;
type Reply =
  | { reply: "reject" }
  | { reply: "status"; status: OtherStatus }
  | { reply: "unreadable" }
  | { reply: "body"; body: GuestSummaryBody };
type SummaryHistory = { replies: Reply[] };

/** Hono の StatusCode から 200 を除いたすべての値。型と食い違えば typecheck が落ちる */
const OTHER_STATUSES = [
  -1, 100, 101, 102, 103, 201, 202, 203, 204, 205, 206, 207, 208, 226, 300, 301,
  302, 303, 304, 305, 306, 307, 308, 400, 401, 402, 403, 404, 405, 406, 407,
  408, 409, 410, 411, 412, 413, 414, 415, 416, 417, 418, 421, 422, 423, 424,
  425, 426, 428, 429, 431, 451, 500, 501, 502, 503, 504, 505, 506, 507, 508,
  510, 511,
] as const satisfies ReadonlyArray<OtherStatus>;
type MissingStatus = Exclude<OtherStatus, (typeof OTHER_STATUSES)[number]>;
const allStatusesListed: [MissingStatus] extends [never] ? true : never = true;
void allStatusesListed;

/**
 * どんな JS の文字列も出す。全コードポイントに、対になっていないサロゲートを少し混ぜる
 * （fc.string() の既定は ASCII だけで、日本語の名前を受け取り直せない）
 */
const anyString = fc.string({
  unit: fc.oneof(
    {
      arbitrary: fc.string({ unit: "binary", minLength: 1, maxLength: 1 }),
      weight: 9,
    },
    { arbitrary: fc.constantFrom("\ud800", "\udfff"), weight: 1 },
  ),
});
const bodyArb: fc.Arbitrary<GuestSummaryBody> = fc.record({
  eventName: anyString,
  startDatetime: fc.option(anyString, { nil: null }),
  ended: fc.boolean(),
});
const replyArb: fc.Arbitrary<Reply> = fc.oneof(
  {
    arbitrary: fc.record({ reply: fc.constant("reject" as const) }),
    weight: 1,
  },
  {
    arbitrary: fc.record({
      reply: fc.constant("status" as const),
      // 404 は「招待が無い」の唯一の合図なので、ほかの値と同じ重みでは少なすぎる
      status: fc.oneof(
        fc.constant(404 as const),
        fc.constantFrom(...OTHER_STATUSES),
      ),
    }),
    weight: 3,
  },
  {
    arbitrary: fc.record({ reply: fc.constant("unreadable" as const) }),
    weight: 1,
  },
  {
    arbitrary: fc.record({
      reply: fc.constant("body" as const),
      body: bodyArb,
    }),
    weight: 3,
  },
);
const historyArb: fc.Arbitrary<SummaryHistory> = fc.record({
  // 上限は「すべての status」の構成済み履歴（62 個）が入る長さ。生成は既定の size で短い列が中心
  replies: fc.array(replyArb, { minLength: 1, maxLength: 64 }),
});

// ============================================================
// モデル
// ============================================================

/** T1〜T3 の文を、応答の種類ごとに表にしたもの */
function verdictOf(reply: Reply): GuestSummaryVerdict {
  switch (reply.reply) {
    // T2: 通信エラーと本文が読めない 200 は失敗
    case "reject":
    case "unreadable":
      return { state: "failed" };
    // T1: 404 だけが「招待が無い・無効」。T2: ほかの status は失敗
    case "status":
      return { state: reply.status === 404 ? "forget" : "failed" };
    // T1: 会が終わっていれば忘れる。T3: そうでなければ本文の値そのまま
    case "body":
      return reply.body.ended
        ? { state: "forget" }
        : {
            state: "loaded",
            eventName: reply.body.eventName,
            startDatetime: reply.body.startDatetime,
          };
  }
}

/** 応答は互いに独立なので、判定も応答ごと */
const model = (history: SummaryHistory): GuestSummaryVerdict[] =>
  history.replies.map(verdictOf);

// ============================================================
// Driver
// ============================================================

function requestFor(reply: Reply): () => Promise<GuestSummaryResponse> {
  return async () => {
    switch (reply.reply) {
      case "reject":
        throw new TypeError("Failed to fetch");
      case "status":
        return { status: reply.status };
      case "unreadable":
        return {
          status: 200,
          json: () => Promise.reject(new SyntaxError("Unexpected token '<'")),
        };
      case "body": {
        // 呼ぶたびに新しい本文を返す（production が本文を書き換えても履歴は汚れない）
        const body = reply.body;
        return { status: 200, json: async () => ({ ...body }) };
      }
    }
  };
}

async function driver(
  history: SummaryHistory,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> {
  for (const [i, reply] of history.replies.entries()) {
    try {
      observe(`verdict ${i}`, await resolveGuestSummary(requestFor(reply)));
    } catch (error) {
      observe(
        `rejected ${i}`,
        error instanceof Error
          ? { name: error.name, message: error.message }
          : String(error),
      );
    }
  }
}

// ============================================================
// Check
// ============================================================

const valueAt = (
  observations: ReadonlyArray<Observation>,
  checkpoint: string,
) => observations.find((o) => o.checkpoint === checkpoint)?.value;

const verdictAt = (observations: ReadonlyArray<Observation>, i: number) =>
  valueAt(observations, `verdict ${i}`) as GuestSummaryVerdict | undefined;

/** 応答ごとに比べ、最初の食い違いを返す */
function firstDifference(
  expected: GuestSummaryVerdict[],
  compare: (
    i: number,
    expected: GuestSummaryVerdict,
  ) => ReturnType<typeof differs>,
) {
  for (const [i, e] of expected.entries()) {
    const verdict = compare(i, e);
    if (verdict) return verdict;
  }
  return undefined;
}

const replaced = (
  trace: ReadonlyArray<Observation>,
  checkpoint: string,
  value: unknown,
) => trace.map((o) => (o.checkpoint === checkpoint ? { ...o, value } : o));

// ============================================================
// Reach
// ============================================================

const STATES = {
  notFound: "404",
  ended: "200 で会が終わっている",
  loaded: "200 で会が終わっていない",
  loadedNoDate: "200 で日時が null",
  otherClientError: "404 以外の 4xx",
  serverError: "5xx",
  unreadable: "200 で本文が読めない",
  rejected: "request が reject する",
  everyStatus: "200 以外のすべての status",
} as const;
type StateName = (typeof STATES)[keyof typeof STATES];
const ALL_STATES = Object.values(STATES) as StateName[];

function statesOf(reply: Reply): StateName[] {
  switch (reply.reply) {
    case "reject":
      return [STATES.rejected];
    case "unreadable":
      return [STATES.unreadable];
    case "status":
      if (reply.status === 404) return [STATES.notFound];
      if (reply.status >= 400 && reply.status < 500)
        return [STATES.otherClientError];
      if (reply.status >= 500) return [STATES.serverError];
      return [];
    case "body":
      if (reply.body.ended) return [STATES.ended];
      return reply.body.startDatetime === null
        ? [STATES.loaded, STATES.loadedNoDate]
        : [STATES.loaded];
  }
}

function reached(history: SummaryHistory): Iterable<string> {
  const states = new Set(history.replies.flatMap(statesOf));
  const statuses = new Set(
    history.replies.flatMap((r) => (r.reply === "status" ? [r.status] : [])),
  );
  if (OTHER_STATUSES.every((s) => statuses.has(s)))
    states.add(STATES.everyStatus);
  return states;
}

const one = (reply: Reply): SummaryHistory => ({ replies: [reply] });

const CONSTRUCTED: Record<StateName, ConstructedHistory<SummaryHistory>> = {
  [STATES.notFound]: {
    name: "招待が無い・無効（404）",
    enters: [STATES.notFound],
    build: (): SummaryHistory => one({ reply: "status", status: 404 }),
  },
  [STATES.ended]: {
    name: "終わった会の招待",
    enters: [STATES.ended],
    build: (): SummaryHistory =>
      one({
        reply: "body",
        body: {
          eventName: "春の発表会",
          startDatetime: "2026-04-01T10:00",
          ended: true,
        },
      }),
  },
  [STATES.loaded]: {
    name: "公開中の会の招待（名前の前後に空白）",
    enters: [STATES.loaded],
    build: (): SummaryHistory =>
      one({
        reply: "body",
        body: {
          // 本文の値そのまま（T3）なので、前後の空白も削らずに出す
          eventName: " 春の発表会\u3000",
          startDatetime: "2027-04-01T10:00",
          ended: false,
        },
      }),
  },
  [STATES.loadedNoDate]: {
    name: "下書きの会の招待（日時なし）",
    enters: [STATES.loadedNoDate],
    build: (): SummaryHistory =>
      one({
        reply: "body",
        body: { eventName: "準備中の会", startDatetime: null, ended: false },
      }),
  },
  [STATES.otherClientError]: {
    name: "回数制限（429）",
    enters: [STATES.otherClientError],
    build: (): SummaryHistory => one({ reply: "status", status: 429 }),
  },
  [STATES.serverError]: {
    name: "サーバーの失敗（503）",
    enters: [STATES.serverError],
    build: (): SummaryHistory => one({ reply: "status", status: 503 }),
  },
  [STATES.unreadable]: {
    name: "Wi-Fi のログイン画面（200 で HTML）",
    enters: [STATES.unreadable],
    build: (): SummaryHistory => one({ reply: "unreadable" }),
  },
  [STATES.rejected]: {
    name: "通信エラー",
    enters: [STATES.rejected],
    build: (): SummaryHistory => one({ reply: "reject" }),
  },
  [STATES.everyStatus]: {
    name: "200 以外のすべての status",
    enters: [STATES.everyStatus],
    build: (): SummaryHistory => ({
      replies: OTHER_STATUSES.map((status) => ({
        reply: "status" as const,
        status,
      })),
    }),
  },
};

function histories(states: ReadonlyArray<StateName>) {
  return {
    arbitrary: historyArb,
    states,
    measured: ALL_STATES.filter((state) => !states.includes(state)),
    runs: 100,
    fixedSeeds: [20261218],
    constructed: states.map((state) => CONSTRUCTED[state]),
  };
}

const AUTHORITY_DECISION =
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-18: 法則 T1〜T3 を採用。404 以外の 4xx と本文が読めない 200 でも token を残す";
const SOURCE = "src/lib/guest-summary.ts resolveGuestSummary";
/** この判断はもと top-entry.tsx のフックにあった。そのときの JSDoc を元の約束として引く */
const ORIGIN =
  "src/app/_components/top-entry.tsx useGuestInvitationSummary @ c80c570 の JSDoc";
const HOOK = "src/app/_components/top-entry.tsx useGuestInvitationSummary";
const LIMITS =
  "status は Hono の StatusCode の型が許す値に限る。200 で読めた本文の形は API の型どおりとし、形の違う JSON は試さない。abort は request の reject として扱う（結果はフックが捨てる）";

const shared = { model, reached, driver };

// ============================================================
// 法則
// ============================================================

oracleProperty({
  ...shared,
  id: "guest-summary-T1-forget",
  law: {
    statement:
      "判定が forget になるのは、要約 API の status が 404 か、200 で本文の ended が true のときだけ",
    authority: `${SOURCE} の JSDoc「招待が無い・無効（404）か、会が終わっていれば forget」（元は ${ORIGIN}「招待が無い・無効（404）か、会が終わっていれば、token を端末から忘れる」）、src/server/routes/invitations.ts の JSDoc「ページが「無効」を出す招待は、存在しない token と区別せず 404 にする」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/guest-summary.ts#resolveGuestSummary"],
  histories: histories([
    STATES.notFound,
    STATES.ended,
    STATES.otherClientError,
    STATES.everyStatus,
  ]),
  check: (_history, observations, expected) =>
    firstDifference(expected, (i, e) =>
      differs(
        `verdict ${i}`,
        "T1",
        verdictAt(observations, i)?.state === "forget",
        e.state === "forget",
      ),
    ) ?? pass,
  calibrations: [
    {
      name: "回数制限（429）でも忘れる",
      law: "T1",
      history: { constructed: CONSTRUCTED[STATES.otherClientError].name },
      corrupt: (trace) => replaced(trace, "verdict 0", { state: "forget" }),
    },
    {
      name: "終わった会を忘れずに出す",
      law: "T1",
      history: { constructed: CONSTRUCTED[STATES.ended].name },
      corrupt: (trace) =>
        replaced(trace, "verdict 0", {
          state: "loaded",
          eventName: "春の発表会",
          startDatetime: "2026-04-01T10:00",
        }),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "guest-summary-T2-failed",
  law: {
    statement:
      "200 と 404 以外の status、本文が読めない 200、request の reject は、すべて failed になる。resolveGuestSummary はどの応答でも reject しない",
    authority: `${SOURCE} の JSDoc「ほかの status・通信エラー・読めない本文は failed にする。404 以外の 4xx も、配信側のブロックや回数制限で返ることがあるので、招待が無いとは読まない」（元は ${ORIGIN}「通信エラー・5xx では忘れない（一時的な失敗で戻れなくなるため）」）。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/guest-summary.ts#resolveGuestSummary"],
  histories: histories([
    STATES.serverError,
    STATES.otherClientError,
    STATES.unreadable,
    STATES.rejected,
    STATES.everyStatus,
  ]),
  check: (_history, observations, expected) =>
    firstDifference(
      expected,
      (i, e) =>
        differs(
          `rejected ${i}`,
          "T2",
          valueAt(observations, `rejected ${i}`),
          undefined,
        ) ??
        (e.state === "failed"
          ? differs(`verdict ${i}`, "T2", verdictAt(observations, i), e)
          : undefined),
    ) ?? pass,
  calibrations: [
    {
      name: "通信エラーで reject する",
      law: "T2",
      history: { constructed: CONSTRUCTED[STATES.rejected].name },
      corrupt: (trace) => [
        ...trace.filter((o) => o.checkpoint !== "verdict 0"),
        {
          checkpoint: "rejected 0",
          value: { name: "TypeError", message: "Failed to fetch" },
        },
      ],
    },
    {
      name: "本文が読めない 200 を空の券にする",
      law: "T2",
      history: { constructed: CONSTRUCTED[STATES.unreadable].name },
      corrupt: (trace) =>
        replaced(trace, "verdict 0", {
          state: "loaded",
          eventName: "",
          startDatetime: null,
        }),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "guest-summary-T3-loaded",
  law: {
    statement:
      "200 で ended が false なら loaded になり、eventName と startDatetime（null も）は本文の値そのまま",
    authority: `src/lib/guest-summary.ts GuestSummaryBody のコメント「下書きの会では null（招待状ページも日時を出さない）」、${HOOK} の JSDoc「券に出すイベント名と開演日時を token から取る」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/guest-summary.ts#resolveGuestSummary"],
  histories: histories([STATES.loaded, STATES.loadedNoDate]),
  check: (_history, observations, expected) =>
    firstDifference(expected, (i, e) =>
      e.state === "loaded"
        ? differs(`verdict ${i}`, "T3", verdictAt(observations, i), e)
        : undefined,
    ) ?? pass,
  calibrations: [
    {
      name: "下書きの会に日時を補う",
      law: "T3",
      history: { constructed: CONSTRUCTED[STATES.loadedNoDate].name },
      corrupt: (trace) =>
        replaced(trace, "verdict 0", {
          state: "loaded",
          eventName: "準備中の会",
          startDatetime: "",
        }),
    },
  ],
});
