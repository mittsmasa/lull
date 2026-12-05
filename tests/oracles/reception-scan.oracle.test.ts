/*
 * この oracle は、受付のカメラが同じ QR を毎フレーム読んでも、照会が 1 回だけ走り、
 * 照会に失敗した QR は少し待てば読み直せることを保証する。見るのは passScanGate が
 * 返す ignore。対象は passScanGate と failScanGate。
 *
 * ```ts
 * passScanGate(gate, "A", now) // → 通す: 直前に読んだ QR が無いか、違う QR のとき
 * passScanGate(gate, "A", now) // → 通さない: 同じ QR を 3 秒未満の間隔で見続けている間
 * passScanGate(failScanGate("A", t), "A", t + 3000) // → 通す: 失敗から 3 秒たてば、見せたままでも
 * ```
 *
 * 間違えやすいのは、照会に失敗した QR を見せ続ける場面。ふだんは見るたびに起点が
 * 進むので、見続ける限り同じ QR は二度と通らない。失敗のあとも同じ規則だと、通信が
 * 戻っても QR を離して見せ直すまで照会できない。失敗のあとだけは、見続けても待ちが
 * 延びず、失敗から 3 秒で読み直す。
 *
 * 動く部品は 2 つある。直前に読んだ QR とそれを最後に見た時刻（見続けの起点）、
 * そして照会に失敗した時刻（失敗の待ち）。
 *
 * 法則は 3 つ。
 * Q1：同じ QR で失敗の待ちが無ければ、前に見てから 3 秒以上あいたときだけ通す。
 *     通さなくても起点は今に進む。
 * Q2：直前に読んだ QR が無いか、違う QR なら、失敗の待ち中でもすぐ通す。
 * Q3：同じ QR で失敗の待ちがあれば、失敗から 3 秒たつまで通さず、たてば通す。
 *     待ちの間に見続けても、待ちは延びない。
 * 法則が破れると、同じ人の来場を二重に照会したり、通信が戻っても QR を読めなかったりする。
 *
 * 履歴は、QR（A・B・C）、前に読んでからの経過（0〜6000 ms、2999・3000・3001 を厚めに）、
 * 通したときの照会の成否を 1 件として、12 件まで並べたもの。Driver は
 * use-reception-commands.ts と同じく、読むたびに passScanGate の gate を差し替え、
 * 通した QR の照会が通信で失敗したら（fetch が例外を投げたら）failScanGate の gate に置き換える。モデル
 * （reception-scan.oracle.model.ts）は法則の文から 1 件ずつ「通すか」を出す。
 * gate の中身は観測しない。
 *
 * 限界：照会の失敗は QR を読んだ時刻に起きるとみなす（本番は照会の応答を待ってから
 * failScanGate を呼ぶので、通信の待ち時間だけ失敗の時刻が遅れる）。照会の途中で
 * 次の QR を読む並行は扱わない。間隔は passScanGate の既定（3 秒）だけを試す。
 */
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type {
  ConstructedHistory,
  Observation,
  Verdict,
} from "@tanstack/oracles";
import fc from "fast-check";
import {
  failScanGate,
  passScanGate,
  type ScanGate,
} from "../../src/lib/reception";
import {
  expectedScans,
  type Scan,
  type ScanExpectation,
  type ScanHistory,
  type ScanRule,
} from "./reception-scan.oracle.model";

// ============================================================
// 履歴の文法
// ============================================================

// 3 秒の境目の前後を厚めに引く
const gapArb = fc.oneof(
  fc.constantFrom(0, 1, 2999, 3000, 3001),
  fc.integer({ min: 0, max: 6000 }),
);
const scanArb: fc.Arbitrary<Scan> = fc.record({
  key: fc.constantFrom<"A" | "B" | "C">("A", "B", "C"),
  gap: gapArb,
  lookupFails: fc.boolean(),
});
const historyArb: fc.Arbitrary<ScanHistory> = fc.record({
  scans: fc.array(scanArb, { maxLength: 12 }),
});

// ============================================================
// Driver
// ============================================================

/** 受付のフックと同じ順に gate を差し替え、1 件ごとの ignore を記録する */
function driver(
  history: ScanHistory,
  observe: (checkpoint: string, value: unknown) => void,
): void {
  let gate: ScanGate = null;
  let now = 0;
  try {
    history.scans.forEach((scan, i) => {
      now += scan.gap;
      const result = passScanGate(gate, scan.key, now);
      gate = result.gate;
      observe(`ignore#${i}`, result.ignore);
      if (!result.ignore && scan.lookupFails) {
        gate = failScanGate(scan.key, now);
      }
    });
  } catch (error) {
    observe(
      "error",
      error instanceof Error ? error.message : JSON.stringify(error),
    );
  }
}

// ============================================================
// Check
// ============================================================

function valueAt(
  observations: ReadonlyArray<Observation>,
  checkpoint: string,
): unknown {
  return observations.find((o) => o.checkpoint === checkpoint)?.value;
}

/** その法則が決める 1 件だけを比べる。本番が例外を投げた履歴は違反にする */
function checkRule(
  rule: ScanRule,
  observations: ReadonlyArray<Observation>,
  expected: ReadonlyArray<ScanExpectation>,
): Verdict {
  const error = valueAt(observations, "error");
  if (error !== undefined) {
    return violation(
      "error",
      `本番が例外を投げた: ${JSON.stringify(error)}`,
      rule,
    );
  }
  for (let i = 0; i < expected.length; i++) {
    if (expected[i].rule !== rule) continue;
    const verdict = differs(
      `ignore#${i}`,
      rule,
      valueAt(observations, `ignore#${i}`),
      expected[i].ignore,
    );
    if (verdict) return verdict;
  }
  return pass;
}

// ============================================================
// Reach
// ============================================================

const STATES = {
  watchShort: "同じ QR を 3 秒未満で見る",
  exactWindow: "同じ QR をちょうど 3 秒あけて見る",
  longWatch: "3 秒を超えて見続ける",
  watchAfterRetry: "失敗のあと読み直して通した QR を見続ける",
  switchKey: "別の QR に切り替える",
  switchDuringRetry: "失敗の待ち中に別の QR を読む",
  retryWait: "失敗の待ち中に同じ QR を見る",
  retryPass: "見続けたまま失敗から 3 秒たつ",
  retryExact: "失敗からちょうど 3 秒",
} as const;
type StateName = (typeof STATES)[keyof typeof STATES];
const ALL_STATES = Object.values(STATES) as StateName[];

function reached(
  history: ScanHistory,
  _trace: ReadonlyArray<Observation>,
  expected: ReadonlyArray<ScanExpectation>,
): Iterable<string> {
  const states = new Set<StateName>();
  // 最後に通した時刻と、その照会が失敗した時刻
  let passedAt: number | null = null;
  let failedAt: number | null = null;
  expected.forEach((e, i) => {
    if (e.rule === "Q1") {
      if (e.since !== null && e.since < 3000) states.add(STATES.watchShort);
      if (e.since === 3000) states.add(STATES.exactWindow);
      if (e.ignore && passedAt !== null && e.at - passedAt >= 3000)
        states.add(STATES.longWatch);
      const prev = expected[i - 1];
      if (prev?.rule === "Q3" && !prev.ignore)
        states.add(STATES.watchAfterRetry);
    }
    if (e.rule === "Q2" && i > 0) {
      states.add(STATES.switchKey);
      if (failedAt !== null && e.at - failedAt < 3000)
        states.add(STATES.switchDuringRetry);
    }
    if (e.rule === "Q3") {
      if (e.ignore) states.add(STATES.retryWait);
      else if (i > 0 && expected[i - 1].rule === "Q3")
        states.add(STATES.retryPass);
      if (e.since === 3000) states.add(STATES.retryExact);
    }
    if (!e.ignore) {
      passedAt = e.at;
      failedAt = history.scans[i].lookupFails ? e.at : null;
    }
  });
  return states;
}

// ============================================================
// 状態に入る構成済み履歴
// ============================================================

const s = (key: Scan["key"], gap: number, lookupFails = false): Scan => ({
  key,
  gap,
  lookupFails,
});
const built =
  (scans: ReadonlyArray<Scan>) =>
  (g: ScanHistory): ScanHistory => ({
    // 読み始めの時刻は生成した値を使う
    scans: scans.map((scan, i) =>
      i === 0 ? { ...scan, gap: g.scans[0]?.gap ?? 0 } : scan,
    ),
  });

const CONSTRUCTED: Record<StateName, ConstructedHistory<ScanHistory>> = {
  [STATES.watchShort]: {
    name: "A を読んで 1 秒後にもう一度",
    enters: [STATES.watchShort],
    build: built([s("A", 0), s("A", 1000)]),
  },
  [STATES.exactWindow]: {
    name: "A を読んでちょうど 3 秒後にもう一度",
    enters: [STATES.exactWindow],
    build: built([s("A", 0), s("A", 3000)]),
  },
  [STATES.longWatch]: {
    name: "A を 2 秒おきに見続ける",
    enters: [STATES.longWatch],
    build: built([s("A", 0), s("A", 2000), s("A", 2000)]),
  },
  [STATES.watchAfterRetry]: {
    name: "A の照会が失敗し、3 秒後に読み直して通し、その 1 秒後も A を見ている",
    enters: [STATES.watchAfterRetry],
    build: built([s("A", 0, true), s("A", 3000), s("A", 1000)]),
  },
  [STATES.switchKey]: {
    name: "A のすぐあとに B",
    enters: [STATES.switchKey],
    build: built([s("A", 0), s("B", 1)]),
  },
  [STATES.switchDuringRetry]: {
    name: "A の照会が失敗した直後に B",
    enters: [STATES.switchDuringRetry],
    build: built([s("A", 0, true), s("B", 1)]),
  },
  [STATES.retryWait]: {
    name: "A の照会が失敗し、1 秒後も A を見ている",
    enters: [STATES.retryWait],
    build: built([s("A", 0, true), s("A", 1000)]),
  },
  [STATES.retryPass]: {
    name: "A の照会が失敗し、見続けたまま 3.5 秒",
    enters: [STATES.retryPass],
    build: built([s("A", 0, true), s("A", 2000), s("A", 1500)]),
  },
  [STATES.retryExact]: {
    name: "A の照会が失敗し、見続けたままちょうど 3 秒",
    enters: [STATES.retryExact],
    build: built([s("A", 0, true), s("A", 2999), s("A", 1)]),
  },
};

function histories(states: ReadonlyArray<StateName>) {
  return {
    arbitrary: historyArb,
    states,
    measured: ALL_STATES.filter((state) => !states.includes(state)),
    runs: 100,
    fixedSeeds: [20261205],
    constructed: states.map((state) => CONSTRUCTED[state]),
  };
}

/** 最後の ignore を書き換えた trace を返す */
function corruptLastIgnore(
  trace: ReadonlyArray<Observation>,
  value: boolean,
): ReadonlyArray<Observation> | undefined {
  const last = [...trace]
    .reverse()
    .find((o) => o.checkpoint.startsWith("ignore#"));
  if (!last) return undefined;
  return trace.map((o) => (o === last ? { ...o, value } : o));
}

const AUTHORITY_DECISION =
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: reception.ts の ScanGate のコメントを根拠に法則 Q1〜Q3 を採用";
const LIMITS =
  "照会の失敗は QR を読んだ時刻に起きるとみなし、照会中に次の QR を読む並行は扱わない。間隔と待ちは既定の 3 秒だけ。QR は 3 種、12 件まで";

const shared = {
  model: (history: ScanHistory) => expectedScans(history),
  reached,
  driver,
};

// ============================================================
// 法則
// ============================================================

oracleProperty({
  ...shared,
  id: "reception-scan-Q1-same-qr",
  law: {
    statement:
      "同じ QR で失敗の待ちが無ければ、前に見てから 3 秒以上あいたときだけ通す。通さなくても起点は今に進む",
    authority: `src/lib/reception.ts ScanGate の JSDoc「直前と同じものを見続けている間（最後に見てから windowMs 未満）は無視する。見るたびに時刻を更新する」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/reception.ts#passScanGate"],
  histories: histories([
    STATES.watchShort,
    STATES.exactWindow,
    STATES.longWatch,
    STATES.watchAfterRetry,
  ]),
  check: (_history, observations, expected) =>
    checkRule("Q1", observations, expected),
  calibrations: [
    {
      name: "見続けて合計 3 秒を超えたら通す",
      law: "Q1",
      history: { constructed: CONSTRUCTED[STATES.longWatch].name },
      corrupt: (trace) => corruptLastIgnore(trace, false),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "reception-scan-Q2-other-qr",
  law: {
    statement:
      "直前に読んだ QR が無いか、違う QR なら、失敗の待ち中でもすぐ通す",
    authority: `src/lib/reception.ts ScanGate の JSDoc「直前と同じものを見続けている間は無視する」（直前と違うものは無視しない）。失敗の待ち中に別の QR を通す点は、passScanGate の実装（失敗の待ちは prev.key === key のときだけ効く）。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/reception.ts#passScanGate"],
  histories: histories([STATES.switchKey, STATES.switchDuringRetry]),
  check: (_history, observations, expected) =>
    checkRule("Q2", observations, expected),
  calibrations: [
    {
      name: "失敗の待ち中は別の QR も通さない",
      law: "Q2",
      history: { constructed: CONSTRUCTED[STATES.switchDuringRetry].name },
      corrupt: (trace) => corruptLastIgnore(trace, true),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "reception-scan-Q3-retry-after-failure",
  law: {
    statement:
      "同じ QR で失敗の待ちがあれば、失敗から 3 秒たつまで通さず、たてば通す。待ちの間に見続けても待ちは延びない",
    authority: `src/lib/reception.ts ScanGate の JSDoc「照会に失敗した QR は retryAt まで無視し、その後は見せたままでも照会し直す」、passScanGate のコメント「失敗のあとは見続けても待ち時間を延ばさない」、failScanGate の JSDoc。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/lib/reception.ts#passScanGate",
    "src/lib/reception.ts#failScanGate",
  ],
  histories: histories([STATES.retryWait, STATES.retryPass, STATES.retryExact]),
  check: (_history, observations, expected) =>
    checkRule("Q3", observations, expected),
  calibrations: [
    {
      name: "失敗の待ち中に見続けると待ちが延びる",
      law: "Q3",
      history: { constructed: CONSTRUCTED[STATES.retryPass].name },
      corrupt: (trace) => corruptLastIgnore(trace, true),
    },
  ],
});
