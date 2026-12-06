/*
 * この oracle は、決済 QR を出している間の入金確認（pollUntilPaid）が、確認の返り方と
 * 中断のタイミングによらず poll-payment.ts のコメントどおりに確認を始め、決着することを
 * 保証する。見るのは、確認を始めた時刻、同時に走る確認の数、onError に渡した失敗、
 * 戻り値とそれが決まった時刻。対象は pollUntilPaid。
 *
 * ```ts
 * pollUntilPaid({ check, signal }) // → 3 秒ごと最大 20 回確かめ、入金がなければ "gave_up"
 * // 確認が 5 秒かかる → 次の確認はその 3 秒後（8 秒後）。確認は重ならない
 * pollUntilPaid({ check, signal, maxCount: 2 }) // 2 回目で入金 → "paid"（最後の確認でも受け取る）
 * controller.abort() // 確認中でも → "aborted"。あとで返った入金は使わず、次の確認も始めない
 * ```
 *
 * 間違えやすいのは、確認が遅いとき。setInterval のように 3 秒ごとに確認を始めると、
 * 返らない確認の上に次の確認が積み重なる。間隔は前の確認が返ってから数える。もう一つは
 * 打ち切りの間際で、最後の確認を待たずに打ち切ると、そこで届いた入金を取りこぼす。
 *
 * 動く部品は 3 つ。確認の「間隔」（前の確認が返ってから intervalMs）、確認の「回数」
 * （maxCount まで）、「中断」（signal）。
 *
 * 法則は 3 つ。
 * Q1：確認は同時に 1 つまで。各確認は、前の確認が返ってから（最初は始めてから）ちょうど
 *     intervalMs 後に始まる。既定は 3000 ms。
 * Q2：入金が分かった確認があれば、その確認が返った時点で "paid"（最後の確認でも）。
 *     maxCount 回（既定 20）確かめて分からなければ、最後の確認が返った時点で "gave_up"。
 *     確認の失敗は未入金として数え、その失敗を onError に渡す。
 * Q3：中断したら "aborted" で終わる。中断のあとは確認を始めず、中断のあとに返った結果は
 *     入金でも使わない。
 * 法則が破れると、受付の端末から確認が重なって飛ぶ、入金したのに「確認を打ち切りました」と
 * 出る、閉じた決済 QR の入金で次の人の画面が閉じる、といったことが起きる。
 *
 * 履歴は、間隔と回数（既定の 3000 ms・20 回か、0〜3000 ms・0〜5 回）、確認ごとの答え
 * （未入金・入金・失敗）と返るまでの時間（0〜8000 ms）、中断する時刻（しないか、
 * 0〜70000 ms の半端な時刻か、-0.5 ms＝始める前にもう中断されている signal）。モデルは法則の文から、確認を始める時刻と決着を順に出す。
 * Driver は globalThis の setTimeout と clearTimeout を手で進める時計に差し替え、確認・
 * タイマー・中断を時刻順に起こす。中断の時刻は ms の半端にして、タイマーと同時に
 * 起きないようにする。時計は driver の終わりに finally で戻す。
 *
 * 限界：中断のときに走っていた確認が、中断のあとに失敗したときに onError に渡すかは
 * 決めていないので、中断より前に返った失敗だけを比べる。check が Promise を返さずに
 * 同期で投げる場合は型が許さないので試さない。中断で決着した時刻は見ない。
 */
import { setImmediate } from "node:timers/promises";
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type {
  ConstructedHistory,
  Observation,
  Verdict,
} from "@tanstack/oracles";
import fc from "fast-check";
import { pollUntilPaid } from "../../src/app/(main)/events/[eventId]/(fullscreen)/reception/_components/poll-payment";

// ============================================================
// 履歴の文法
// ============================================================

type Answer = { result: "unpaid" | "paid" | "fail"; delay: number };
type PollHistory = {
  /** null なら intervalMs と maxCount を渡さない（既定値） */
  limits: { intervalMs: number; maxCount: number } | null;
  answers: Answer[];
  /** 中断する時刻（ms の半端）。null なら中断しない */
  abortAt: number | null;
};

const DEFAULT_INTERVAL_MS = 3000;
const DEFAULT_MAX_COUNT = 20;

const answerArb: fc.Arbitrary<Answer> = fc.record({
  result: fc.oneof(
    { arbitrary: fc.constant<Answer["result"]>("unpaid"), weight: 6 },
    { arbitrary: fc.constant<Answer["result"]>("paid"), weight: 1 },
    { arbitrary: fc.constant<Answer["result"]>("fail"), weight: 2 },
  ),
  delay: fc.integer({ min: 0, max: 8000 }),
});
const historyArb: fc.Arbitrary<PollHistory> = fc.record({
  limits: fc.oneof(
    fc.constant(null),
    fc.record({
      intervalMs: fc.constantFrom(0, 1000, 3000),
      maxCount: fc.integer({ min: 0, max: 5 }),
    }),
  ),
  answers: fc.array(answerArb, { maxLength: 22 }),
  abortAt: fc.oneof(
    { arbitrary: fc.constant(null), weight: 2 },
    {
      arbitrary: fc.integer({ min: -1, max: 70000 }).map(
        (ms) => ms + 0.5,
        (t) => {
          if (typeof t !== "number" || !Number.isInteger(t - 0.5))
            throw new Error("not a half ms");
          return t - 0.5;
        },
      ),
      weight: 1,
    },
  ),
});

/** i 番目の確認の答え。足りないぶんはすぐ返る未入金 */
const answerAt = (history: PollHistory, i: number): Answer =>
  history.answers[i] ?? { result: "unpaid", delay: 0 };

// ============================================================
// モデル
// ============================================================

type PollExpectation = {
  /** 確認を始める時刻（Q1） */
  starts: number[];
  outcome: "paid" | "gave_up" | "aborted";
  /** paid と gave_up が決まる時刻（Q2）。aborted は null */
  settledAt: number | null;
  /** 中断より前に返った失敗の時刻（Q2） */
  errors: number[];
};

function model(history: PollHistory): PollExpectation {
  const interval = history.limits?.intervalMs ?? DEFAULT_INTERVAL_MS;
  const maxCount = history.limits?.maxCount ?? DEFAULT_MAX_COUNT;
  const abortAt = history.abortAt ?? Number.POSITIVE_INFINITY;
  const starts: number[] = [];
  const errors: number[] = [];
  let ready = 0;
  for (let i = 0; i < maxCount; i++) {
    const start = ready + interval;
    // Q3: 中断のあとは確認を始めない
    if (abortAt < start)
      return { starts, outcome: "aborted", settledAt: null, errors };
    starts.push(start);
    const answer = answerAt(history, i);
    const end = start + answer.delay;
    // Q3: 中断のあとに返った結果は使わない
    if (abortAt < end)
      return { starts, outcome: "aborted", settledAt: null, errors };
    if (answer.result === "fail") errors.push(end);
    // Q2: 入金が分かったらその時点で paid
    if (answer.result === "paid")
      return { starts, outcome: "paid", settledAt: end, errors };
    // Q1: 次の間隔は返ってから数える
    ready = end;
  }
  return { starts, outcome: "gave_up", settledAt: ready, errors };
}

// ============================================================
// Driver（手で進める時計）
// ============================================================

type Scheduled = { at: number; seq: number; run: () => void };

async function driver(
  history: PollHistory,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> {
  const realSetTimeout = globalThis.setTimeout;
  const realClearTimeout = globalThis.clearTimeout;
  let now = 0;
  let seq = 0;
  let timers: Array<Scheduled & { id: number }> = [];
  const answers: Scheduled[] = [];
  const starts: number[] = [];
  const errors: number[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  let outcome: string | null = null;
  let settledAt: number | null = null;
  const controller = new AbortController();

  const fakeSetTimeout = (fn: () => void, ms = 0) => {
    seq += 1;
    timers.push({ at: now + ms, seq, run: fn, id: seq });
    return seq;
  };
  const fakeClearTimeout = (id: unknown) => {
    timers = timers.filter((t) => t.id !== id);
  };
  const check = () =>
    new Promise<boolean>((resolve, reject) => {
      const answer = answerAt(history, starts.length);
      starts.push(now);
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      seq += 1;
      answers.push({
        at: now + answer.delay,
        seq,
        run: () => {
          inFlight -= 1;
          if (answer.result === "fail") reject(new Error("offline"));
          else resolve(answer.result === "paid");
        },
      });
    });

  try {
    globalThis.setTimeout = fakeSetTimeout as unknown as typeof setTimeout;
    globalThis.clearTimeout = fakeClearTimeout as typeof clearTimeout;
    // 始める前の中断は、もう中断されている signal を渡す
    let aborted = false;
    if (history.abortAt !== null && history.abortAt < 0) {
      aborted = true;
      controller.abort();
    }
    void pollUntilPaid({
      check,
      signal: controller.signal,
      onError: () => errors.push(now),
      ...(history.limits ?? {}),
    }).then((value) => {
      outcome = value;
      settledAt = now;
    });
    for (let step = 0; step < 1000; step++) {
      await setImmediate();
      if (outcome !== null) break;
      const pending: Scheduled[] = [...timers, ...answers];
      if (!aborted && history.abortAt !== null)
        pending.push({
          at: history.abortAt,
          seq: 0,
          run: () => {
            aborted = true;
            controller.abort();
          },
        });
      if (pending.length === 0) break;
      const next = pending.reduce((a, b) =>
        a.at < b.at || (a.at === b.at && a.seq < b.seq) ? a : b,
      );
      timers = timers.filter((t) => t !== next);
      const index = answers.indexOf(next);
      if (index >= 0) answers.splice(index, 1);
      now = next.at;
      next.run();
    }
  } finally {
    globalThis.setTimeout = realSetTimeout;
    globalThis.clearTimeout = realClearTimeout;
  }
  observe("starts", starts);
  observe("maxInFlight", maxInFlight);
  observe("errors", errors);
  observe("outcome", outcome);
  observe("settledAt", settledAt);
}

// ============================================================
// Check
// ============================================================

const valueAt = (
  observations: ReadonlyArray<Observation>,
  checkpoint: string,
) => observations.find((o) => o.checkpoint === checkpoint)?.value;

/** 決着しなかった（時計が尽きた）履歴は、どの法則でも違反にする */
function settled(
  observations: ReadonlyArray<Observation>,
  law: string,
): Verdict | undefined {
  return valueAt(observations, "outcome") === null
    ? violation("outcome", "pollUntilPaid が決着しなかった", law)
    : undefined;
}

// ============================================================
// Reach
// ============================================================

const STATES = {
  slowAnswer: "確認が間隔より長くかかる",
  intervalZero: "間隔 0 ms",
  lastPaid: "最後の確認で入金が分かる",
  failed: "確認が失敗する",
  defaults: "既定の 3 秒・20 回を使い切る",
  noChecks: "maxCount 0",
  abortInFlight: "確認の途中で中断し、その確認が入金を返す",
  abortWaiting: "間隔の待ちの途中で中断する",
  abortBefore: "始める前にもう中断されている",
} as const;
type StateName = (typeof STATES)[keyof typeof STATES];
const ALL_STATES = Object.values(STATES) as StateName[];

function reached(
  history: PollHistory,
  _trace: ReadonlyArray<Observation>,
  expected: PollExpectation,
): Iterable<string> {
  const states = new Set<StateName>();
  const interval = history.limits?.intervalMs ?? DEFAULT_INTERVAL_MS;
  const maxCount = history.limits?.maxCount ?? DEFAULT_MAX_COUNT;
  const n = expected.starts.length;
  for (let i = 0; i < n; i++) {
    const answer = answerAt(history, i);
    if (answer.delay > interval) states.add(STATES.slowAnswer);
  }
  if (n > 1 && interval === 0) states.add(STATES.intervalZero);
  if (expected.outcome === "paid" && n === maxCount && maxCount > 1)
    states.add(STATES.lastPaid);
  if (expected.errors.length > 0) states.add(STATES.failed);
  if (history.limits === null && expected.outcome === "gave_up")
    states.add(STATES.defaults);
  if (maxCount === 0) states.add(STATES.noChecks);
  if (history.abortAt !== null && history.abortAt < 0)
    states.add(STATES.abortBefore);
  else if (expected.outcome === "aborted" && history.abortAt !== null) {
    const last = n - 1;
    const end =
      last >= 0 ? expected.starts[last] + answerAt(history, last).delay : -1;
    if (last >= 0 && history.abortAt < end) {
      if (answerAt(history, last).result === "paid")
        states.add(STATES.abortInFlight);
    } else states.add(STATES.abortWaiting);
  }
  return states;
}

// ============================================================
// 状態に入る構成済み履歴
// ============================================================

const unpaid = (delay = 0): Answer => ({ result: "unpaid", delay });

const CONSTRUCTED: Record<StateName, ConstructedHistory<PollHistory>> = {
  [STATES.slowAnswer]: {
    name: "1 回目の確認に 8 秒かかる",
    enters: [STATES.slowAnswer],
    build: (): PollHistory => ({
      limits: { intervalMs: 3000, maxCount: 3 },
      answers: [unpaid(8000), unpaid(), unpaid()],
      abortAt: null,
    }),
  },
  [STATES.intervalZero]: {
    name: "間隔 0 ms で 3 回確かめる",
    enters: [STATES.intervalZero],
    build: (): PollHistory => ({
      limits: { intervalMs: 0, maxCount: 3 },
      answers: [unpaid(10), unpaid(0), unpaid(5)],
      abortAt: null,
    }),
  },
  [STATES.lastPaid]: {
    name: "2 回中 2 回目で入金",
    enters: [STATES.lastPaid],
    build: (): PollHistory => ({
      limits: { intervalMs: 3000, maxCount: 2 },
      answers: [unpaid(), { result: "paid", delay: 400 }],
      abortAt: null,
    }),
  },
  [STATES.failed]: {
    name: "確認が 2 回失敗して打ち切る",
    enters: [STATES.failed],
    build: (): PollHistory => ({
      limits: { intervalMs: 3000, maxCount: 2 },
      answers: [
        { result: "fail", delay: 100 },
        { result: "fail", delay: 0 },
      ],
      abortAt: null,
    }),
  },
  [STATES.defaults]: {
    name: "既定値で 20 回確かめて打ち切る",
    enters: [STATES.defaults],
    build: (g): PollHistory => ({
      limits: null,
      answers: g.answers.slice(0, 20).map((a) => ({ ...a, result: "unpaid" })),
      abortAt: null,
    }),
  },
  [STATES.noChecks]: {
    name: "maxCount 0 は確かめずに打ち切る",
    enters: [STATES.noChecks],
    build: (): PollHistory => ({
      limits: { intervalMs: 3000, maxCount: 0 },
      answers: [],
      abortAt: null,
    }),
  },
  [STATES.abortInFlight]: {
    name: "確認の途中で中断し、あとで入金が返る",
    enters: [STATES.abortInFlight],
    build: (): PollHistory => ({
      limits: null,
      answers: [{ result: "paid", delay: 2000 }],
      abortAt: 3500.5,
    }),
  },
  [STATES.abortWaiting]: {
    name: "2 回目の待ちの途中で中断する",
    enters: [STATES.abortWaiting],
    build: (): PollHistory => ({
      limits: null,
      answers: [unpaid(100), { result: "paid", delay: 0 }],
      abortAt: 4000.5,
    }),
  },
  [STATES.abortBefore]: {
    name: "中断済みの signal で始める",
    enters: [STATES.abortBefore],
    build: (): PollHistory => ({
      limits: null,
      answers: [{ result: "paid", delay: 0 }],
      abortAt: -0.5,
    }),
  },
};

function histories(states: ReadonlyArray<StateName>) {
  return {
    arbitrary: historyArb,
    states,
    measured: ALL_STATES.filter((state) => !states.includes(state)),
    runs: 50,
    fixedSeeds: [20261205],
    constructed: states.map((state) => CONSTRUCTED[state]),
  };
}

const replaced = (
  trace: ReadonlyArray<Observation>,
  checkpoint: string,
  change: (value: unknown) => unknown,
) =>
  trace.map((o) =>
    o.checkpoint === checkpoint ? { ...o, value: change(o.value) } : o,
  );

const AUTHORITY_DECISION =
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: poll-payment.ts のコメントと単体テストの名前（reception/_components/poll-payment.test.ts @ ca7ffd9。この PR で削除）を根拠に法則 Q1〜Q3 を採用";
const LIMITS =
  "中断のときに走っていた確認がそのあと失敗したとき onError に渡すかは決めていない（中断より前の失敗だけを比べる）。check は Promise を返すものに限る。中断で決着した時刻は見ない。間隔 0〜3000 ms、回数 0〜5 回か既定値、確認の時間 0〜8000 ms、中断は始める前か 0〜70000 ms";
const SOURCE =
  "src/app/(main)/events/[eventId]/(fullscreen)/reception/_components/poll-payment.ts";

const shared = { model, reached, driver };

// ============================================================
// 法則
// ============================================================

oracleProperty({
  ...shared,
  id: "poll-payment-Q1-no-overlap",
  law: {
    statement:
      "確認は同時に 1 つまでで、各確認は前の確認が返ってから（最初は始めてから）ちょうど intervalMs（既定 3000 ms）後に始まる",
    authority: `${SOURCE} pollUntilPaid の JSDoc「前の確認が返ってから次の間隔を数えるので、確認は重ならない」、PAYMENT_POLL_INTERVAL_MS のコメント「3 秒ごと最大 20 回（約 1 分）」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/app/(main)/events/[eventId]/(fullscreen)/reception/_components/poll-payment.ts#pollUntilPaid",
  ],
  histories: histories([
    STATES.slowAnswer,
    STATES.intervalZero,
    STATES.defaults,
  ]),
  check: (_history, observations, expected) =>
    settled(observations, "Q1") ??
    differs(
      "maxInFlight",
      "Q1",
      (valueAt(observations, "maxInFlight") as number) <= 1,
      true,
    ) ??
    differs("starts", "Q1", valueAt(observations, "starts"), expected.starts) ??
    pass,
  calibrations: [
    {
      name: "遅い確認の上に 3 秒ごとに次の確認を始める",
      law: "Q1",
      history: { constructed: CONSTRUCTED[STATES.slowAnswer].name },
      corrupt: (trace) => replaced(trace, "starts", () => [3000, 6000, 9000]),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "poll-payment-Q2-outcome",
  law: {
    statement:
      "入金が分かった確認があればその確認が返った時点で paid（最後の確認でも）、maxCount 回（既定 20）確かめて分からなければ最後の確認が返った時点で gave_up。確認の失敗は未入金として数え、その失敗を onError に渡す",
    authority: `${SOURCE} pollUntilPaid の JSDoc「最後の確認が返るまで打ち切らない（打ち切る間際に届いた入金も取りこぼさない）」「check の失敗（通信断など）は未入金として次の確認に回す」、PAYMENT_POLL_MAX_COUNT のコメント。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/app/(main)/events/[eventId]/(fullscreen)/reception/_components/poll-payment.ts#pollUntilPaid",
  ],
  histories: histories([
    STATES.lastPaid,
    STATES.failed,
    STATES.defaults,
    STATES.noChecks,
  ]),
  check: (history, observations, expected) => {
    const abortAt = history.abortAt ?? Number.POSITIVE_INFINITY;
    const errors = (valueAt(observations, "errors") as number[]).filter(
      (t) => t < abortAt,
    );
    return (
      settled(observations, "Q2") ??
      differs("errors", "Q2", errors, expected.errors) ??
      (expected.outcome === "aborted"
        ? undefined
        : (differs(
            "outcome",
            "Q2",
            valueAt(observations, "outcome"),
            expected.outcome,
          ) ??
          differs(
            "settledAt",
            "Q2",
            valueAt(observations, "settledAt"),
            expected.settledAt,
          ))) ??
      pass
    );
  },
  calibrations: [
    {
      name: "最後の確認の入金を待たずに打ち切る",
      law: "Q2",
      history: { constructed: CONSTRUCTED[STATES.lastPaid].name },
      corrupt: (trace) => replaced(trace, "outcome", () => "gave_up"),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "poll-payment-Q3-abort",
  law: {
    statement:
      "中断したら aborted で終わり、中断のあとは確認を始めず、中断のあとに返った結果は入金でも使わない",
    authority: `${SOURCE} pollUntilPaid の signal のコメント「閉じた・招待を替えたら中断する」、単体テスト「中断したら確認をやめ、返ってきた結果も使わない」（reception/_components/poll-payment.test.ts @ ca7ffd9。この PR で削除）。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/app/(main)/events/[eventId]/(fullscreen)/reception/_components/poll-payment.ts#pollUntilPaid",
  ],
  histories: histories([
    STATES.abortInFlight,
    STATES.abortWaiting,
    STATES.abortBefore,
  ]),
  check: (_history, observations, expected) =>
    settled(observations, "Q3") ??
    (expected.outcome === "aborted"
      ? (differs(
          "outcome",
          "Q3",
          valueAt(observations, "outcome"),
          "aborted",
        ) ??
        differs(
          "starts",
          "Q3",
          (valueAt(observations, "starts") as number[]).length,
          expected.starts.length,
        ))
      : undefined) ??
    pass,
  calibrations: [
    {
      name: "中断のあとに返った入金を受け取る",
      law: "Q3",
      history: { constructed: CONSTRUCTED[STATES.abortInFlight].name },
      corrupt: (trace) => replaced(trace, "outcome", () => "paid"),
    },
  ],
});
