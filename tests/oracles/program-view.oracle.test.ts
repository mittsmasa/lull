/*
 * この oracle は、プログラム一覧の所要の合計と見出し、並べ替えのつまみを出せるかが、
 * program-view.ts のコメントどおりに決まることを保証する。見るのは
 * summarizeProgramDuration・formatDurationSummary・selectProgramHeadline・
 * selectReorderAvailability の戻り値。対象は src/lib/program-view.ts。
 *
 * ```ts
 * summarizeProgramDuration([5 分, 7 分, 未定, 15 分（時刻未定）])
 *   // → { totalMinutes: 27, untimedDurationCount: 1, unscheduledCount: 1 }
 * formatDurationSummary(summary, 2) // → "所要の合計 約 43 分（未定 1 件を除く）"
 * selectProgramHeadline({ type: "performance", pieces: [a, b, c] }) // → { title: a, moreCount: 2 }
 * selectReorderAvailability({ ...全行が見えていて確定, deleteSettling: true })
 *   // → { enabled: false, reason: 理由の文 }: 止めているのが削除の保留だけのとき
 * ```
 *
 * 間違えやすいのは、並べ替えを止める理由の出し分け。止める条件は 4 つあるが、理由を
 * 出すのは削除の取り消し待ちだけ。絞り込み中は絞り込みの印が理由を示しているので、
 * 削除の保留が重なっても理由を重ねない。
 *
 * 動く部品は 3 つある。所要（分か未定）、予定時刻（あるか未定）、並べ替えの 4 条件
 * （変更できる・絞り込みなし・2 行以上・削除の保留なし）。
 *
 * 法則は 4 つ。
 * P1：すべての演目の並びについて、合計は所要が入った演目の和、未定の数は所要が null の
 *     演目の数、予定時刻未定の数は scheduledTime が null の演目の数。
 * P2：すべての演目の並びとその件数について、0 件なら null、全部未定なら
 *     「所要はまだ入っていません」、それ以外は「所要の合計 約 {合計} 分」で、未定が
 *     1 件以上あれば「（未定 {n} 件を除く）」を添える。
 * P3：すべての演目について、見出しは最初の曲名（無ければ ""）。残りの曲数は演奏なら
 *     曲数 − 1（0 未満にしない）、演奏以外は 0。
 * P4：すべての入力について、並べ替えは 4 条件がそろったときだけ出せる。止めるときの
 *     理由は、削除の保留だけが止めているときに限り付く。
 * 法則が破れると、合計に未定の演目が混ざる、出せない並べ替えのつまみが出て保存した
 * 並びと番号が重なる、といったことが起きる。
 *
 * 履歴は、P1・P2 が演目の並び（8 件まで。所要は 0〜180 分か未定、時刻はあるか未定、
 * 種類 4 つ）、P3 が種類と曲名の並び（4 件まで。曲名は空を含む 7 つの候補）、P4 が 4 条件のすべての組み合わせ
 * （行数は 0〜3）。P2 の driver は呼び出し元と同じく、summarizeProgramDuration の結果と
 * 演目の件数を渡す。P4 の理由は、あるかと空でないかだけを観測する（文言は見ない）。
 *
 * 限界：所要は 0 以上の整数分だけを試す（負の数・小数は扱わない）。P4 の理由の文言は見ない。
 */
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import fc from "fast-check";
import {
  formatDurationSummary,
  type ProgramSummaryInput,
  selectProgramHeadline,
  selectReorderAvailability,
  summarizeProgramDuration,
} from "../../src/lib/program-view";

const DECISION =
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05";

const TYPES = ["performance", "intermission", "greeting", "other"] as const;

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

function guard(
  observe: (checkpoint: string, value: unknown) => void,
  run: () => void,
): void {
  try {
    run();
  } catch (error) {
    observe("error", error instanceof Error ? error.message : error);
  }
}

// ============================================================
// P1・P2: 所要の合計とその一文
// ============================================================

type ProgramsHistory = { programs: ProgramSummaryInput[] };

const programArb: fc.Arbitrary<ProgramSummaryInput> = fc.record({
  type: fc.constantFrom(...TYPES),
  scheduledTime: fc.option(fc.constantFrom("13:00", "19:30"), {
    nil: null,
  }),
  estimatedDuration: fc.option(fc.integer({ min: 0, max: 180 }), {
    nil: null,
  }),
});
const programsArb: fc.Arbitrary<ProgramsHistory> = fc.record({
  programs: fc.array(programArb, { maxLength: 8 }),
});

const p = (
  estimatedDuration: number | null,
  scheduledTime: string | null = "19:30",
): ProgramSummaryInput => ({
  type: "performance",
  estimatedDuration,
  scheduledTime,
});

function totals(programs: ReadonlyArray<ProgramSummaryInput>) {
  let totalMinutes = 0;
  for (const program of programs)
    totalMinutes += program.estimatedDuration ?? 0;
  return {
    totalMinutes,
    untimedDurationCount: programs.filter((x) => x.estimatedDuration === null)
      .length,
    unscheduledCount: programs.filter((x) => x.scheduledTime === null).length,
  };
}

const SUMMARY_STATES = {
  empty: "演目が無い",
  allUntimed: "全部の所要が未定",
  someUntimed: "所要の未定が一部",
  noneUntimed: "所要がすべて入っている",
  zeroMinutes: "所要 0 分の演目",
  unscheduled: "予定時刻が未定",
} as const;

function summaryReached(h: ProgramsHistory): string[] {
  const { untimedDurationCount, unscheduledCount } = totals(h.programs);
  const n = h.programs.length;
  const states: string[] = [];
  if (n === 0) states.push(SUMMARY_STATES.empty);
  if (n > 0 && untimedDurationCount === n)
    states.push(SUMMARY_STATES.allUntimed);
  if (untimedDurationCount > 0 && untimedDurationCount < n)
    states.push(SUMMARY_STATES.someUntimed);
  if (n > 0 && untimedDurationCount === 0)
    states.push(SUMMARY_STATES.noneUntimed);
  if (h.programs.some((x) => x.estimatedDuration === 0))
    states.push(SUMMARY_STATES.zeroMinutes);
  if (unscheduledCount > 0) states.push(SUMMARY_STATES.unscheduled);
  return states;
}

const SUMMARY_CONSTRUCTED = [
  {
    name: "演目なし",
    enters: [SUMMARY_STATES.empty],
    build: (): ProgramsHistory => ({ programs: [] }),
  },
  {
    name: "全部未定",
    enters: [SUMMARY_STATES.allUntimed],
    build: (): ProgramsHistory => ({ programs: [p(null), p(null)] }),
  },
  {
    name: "43 分と未定 1 件、時刻未定 1 件",
    enters: [SUMMARY_STATES.someUntimed, SUMMARY_STATES.unscheduled],
    build: (): ProgramsHistory => ({
      programs: [p(43), p(null, null)],
    }),
  },
  {
    name: "0 分と 10 分",
    enters: [SUMMARY_STATES.noneUntimed, SUMMARY_STATES.zeroMinutes],
    build: (): ProgramsHistory => ({ programs: [p(0), p(10)] }),
  },
];

oracleProperty({
  id: "program-view-P1-duration-totals",
  law: {
    statement:
      "すべての演目の並びについて、合計は所要が入った演目の和、未定の数は所要が null の演目の数、予定時刻未定の数は scheduledTime が null の演目の数",
    authority: `src/lib/program-view.ts の JSDoc「所要が未定の演目は合計に入れず、数だけ返す」と ProgramDurationSummary の各欄のコメント。${DECISION}: P1 を採用`,
    limits: "所要は 0〜180 の整数分、演目は 8 件まで",
  },
  owns: ["src/lib/program-view.ts#summarizeProgramDuration"],
  histories: {
    arbitrary: programsArb,
    states: Object.values(SUMMARY_STATES),
    runs: 100,
    fixedSeeds: [20261205],
    constructed: SUMMARY_CONSTRUCTED,
  },
  model: (h) => [["summary", totals(h.programs)] as const],
  reached: summaryReached,
  driver: (h, observe) =>
    guard(observe, () =>
      observe("summary", summarizeProgramDuration(h.programs)),
    ),
  check: (_h, observations, expected) => checkAll("P1", observations, expected),
  calibrations: [
    {
      name: "未定を 0 分として数えない（未定の数を落とす）",
      law: "P1",
      history: { constructed: "43 分と未定 1 件、時刻未定 1 件" },
      corrupt: (trace) =>
        corrupt(trace, "summary", {
          totalMinutes: 43,
          untimedDurationCount: 0,
          unscheduledCount: 1,
        }),
    },
  ],
});

function sentence(h: ProgramsHistory): string | null {
  const n = h.programs.length;
  if (n === 0) return null;
  const { totalMinutes, untimedDurationCount } = totals(h.programs);
  if (untimedDurationCount === n) return "所要はまだ入っていません";
  const base = `所要の合計 約 ${totalMinutes} 分`;
  return untimedDurationCount > 0
    ? `${base}（未定 ${untimedDurationCount} 件を除く）`
    : base;
}

oracleProperty({
  id: "program-view-P2-duration-sentence",
  law: {
    statement:
      "すべての演目の並びとその件数について、0 件なら null、全部未定なら「所要はまだ入っていません」、それ以外は「所要の合計 約 {合計} 分」で、未定が 1 件以上あれば「（未定 {n} 件を除く）」を添える",
    authority: `src/lib/program-view.ts の JSDoc「M6 の『所要の合計 約 43 分（未定 1 件を除く）』の材料」「合計の一文。演目が無ければ null」。${DECISION}: P2 を採用`,
    limits:
      "件数は呼び出し元と同じく演目の並びの長さを渡す（並びと違う件数は扱わない）",
  },
  owns: ["src/lib/program-view.ts#formatDurationSummary"],
  histories: {
    arbitrary: programsArb,
    states: Object.values(SUMMARY_STATES),
    runs: 100,
    fixedSeeds: [20261205],
    constructed: SUMMARY_CONSTRUCTED,
  },
  model: (h) => [["sentence", sentence(h)] as const],
  reached: summaryReached,
  driver: (h, observe) =>
    guard(observe, () =>
      observe(
        "sentence",
        formatDurationSummary(
          summarizeProgramDuration(h.programs),
          h.programs.length,
        ),
      ),
    ),
  check: (_h, observations, expected) => checkAll("P2", observations, expected),
  calibrations: [
    {
      name: "全部未定でも 0 分と出す",
      law: "P2",
      history: { constructed: "全部未定" },
      corrupt: (trace) =>
        corrupt(trace, "sentence", "所要の合計 約 0 分（未定 2 件を除く）"),
    },
  ],
});

// ============================================================
// P3: 一覧の見出し
// ============================================================

type HeadlineHistory = {
  type: (typeof TYPES)[number];
  titles: string[];
};

const headlineArb: fc.Arbitrary<HeadlineHistory> = fc.record({
  type: fc.constantFrom(...TYPES),
  // 曲名の中身は見出しの選び方に関わらないので、空を含む候補から選ぶ
  titles: fc.array(
    fc.constantFrom(
      "子犬のワルツ",
      "ノクターン",
      "エチュード",
      "休憩",
      "残っていた曲",
      "開会",
      "",
    ),
    { maxLength: 4 },
  ),
});

const HEADLINE_STATES = {
  noPieces: "曲が無い",
  performanceMany: "演奏で 2 曲以上",
  otherMany: "演奏以外で 2 件以上",
  single: "1 曲だけ",
} as const;

oracleProperty({
  id: "program-view-P3-headline",
  law: {
    statement:
      'すべての演目について、見出しは最初の曲名（無ければ ""）。残りの曲数は演奏なら曲数 − 1（0 未満にしない）、演奏以外は 0',
    authority: `src/lib/program-view.ts の JSDoc「一覧の見出し。演奏は『最初の曲 ほか n 曲』、それ以外はタイトル 1 つ（演奏以外も pieces に 1 件持つ）」。${DECISION}: P3 を採用`,
    limits: "曲は 4 件まで。曲名は空を含む 7 つの候補から選ぶ",
  },
  owns: ["src/lib/program-view.ts#selectProgramHeadline"],
  histories: {
    arbitrary: headlineArb,
    states: Object.values(HEADLINE_STATES),
    runs: 100,
    fixedSeeds: [20261205],
    constructed: [
      {
        name: "曲の無い演奏",
        enters: [HEADLINE_STATES.noPieces],
        build: (): HeadlineHistory => ({ type: "performance", titles: [] }),
      },
      {
        name: "演奏 3 曲",
        enters: [HEADLINE_STATES.performanceMany],
        build: (): HeadlineHistory => ({
          type: "performance",
          titles: ["子犬のワルツ", "ノクターン", "エチュード"],
        }),
      },
      {
        name: "曲が残った休憩",
        enters: [HEADLINE_STATES.otherMany],
        build: (): HeadlineHistory => ({
          type: "intermission",
          titles: ["休憩", "残っていた曲"],
        }),
      },
      {
        name: "あいさつ 1 件",
        enters: [HEADLINE_STATES.single],
        build: (): HeadlineHistory => ({ type: "greeting", titles: ["開会"] }),
      },
    ],
  },
  model: (h) => [
    [
      "headline",
      {
        title: h.titles.length > 0 ? h.titles[0] : "",
        moreCount:
          h.type === "performance" && h.titles.length > 1
            ? h.titles.length - 1
            : 0,
      },
    ] as const,
  ],
  reached: (h) => {
    const n = h.titles.length;
    const states: string[] = [];
    if (n === 0) states.push(HEADLINE_STATES.noPieces);
    if (n === 1) states.push(HEADLINE_STATES.single);
    if (n > 1 && h.type === "performance")
      states.push(HEADLINE_STATES.performanceMany);
    if (n > 1 && h.type !== "performance")
      states.push(HEADLINE_STATES.otherMany);
    return states;
  },
  driver: (h, observe) =>
    guard(observe, () =>
      observe(
        "headline",
        selectProgramHeadline({
          type: h.type,
          pieces: h.titles.map((title) => ({ title })),
        }),
      ),
    ),
  check: (_h, observations, expected) => checkAll("P3", observations, expected),
  calibrations: [
    {
      name: "曲の無い演奏で残りを -1 曲にする",
      law: "P3",
      history: { constructed: "曲の無い演奏" },
      corrupt: (trace) =>
        corrupt(trace, "headline", { title: "", moreCount: -1 }),
    },
  ],
});

// ============================================================
// P4: 並べ替えを出せるか
// ============================================================

type ReorderHistory = {
  canModify: boolean;
  filtered: boolean;
  rowCount: number;
  deleteSettling: boolean;
};

const REORDER_HISTORIES: ReorderHistory[] = [];
for (const canModify of [false, true])
  for (const filtered of [false, true])
    for (const rowCount of [0, 1, 2, 3])
      for (const deleteSettling of [false, true])
        REORDER_HISTORIES.push({
          canModify,
          filtered,
          rowCount,
          deleteSettling,
        });

/** 全行が見えていて確定しているか（削除の保留を除く 3 条件） */
const rowsSettled = (h: ReorderHistory) =>
  h.canModify && !h.filtered && h.rowCount >= 2;

const REORDER_STATES = {
  enabled: "並べ替えを出せる",
  onlyDelete: "削除の保留だけが止める",
  filteredWithDelete: "絞り込み中に削除の保留が重なる",
  tooFew: "行が 1 件以下",
  finished: "変更できない",
} as const;

oracleProperty({
  id: "program-view-P4-reorder",
  law: {
    statement:
      "すべての入力について、並べ替えは『変更可・絞り込みなし・2 行以上・削除の保留なし』のときだけ出せる。止めるときの理由は、削除の保留だけが止めているときに限り付く",
    authority: `src/lib/program-view.ts selectReorderAvailability の JSDoc（終了後・行が 1 件以下は理由を出さない／絞り込み中は絞り込みの印が理由を示す／削除の取り消し待ち・送信中は止める）。${DECISION}: P4 を採用`,
    limits: "理由の文言は見ない（あるか、空でないかだけ）。行数は 0〜3",
  },
  owns: ["src/lib/program-view.ts#selectReorderAvailability"],
  histories: {
    enumerated: REORDER_HISTORIES,
    states: Object.values(REORDER_STATES),
  },
  label: (h) =>
    `canModify=${h.canModify} filtered=${h.filtered} rows=${h.rowCount} deleteSettling=${h.deleteSettling}`,
  model: (h) => {
    const enabled = rowsSettled(h) && !h.deleteSettling;
    return [
      ["enabled", enabled],
      // 理由は文言を見ず、あるかどうか（あれば空でない文字列）だけを見る
      ["reason", enabled ? "none" : rowsSettled(h) ? "text" : null],
    ] as const;
  },
  reached: (h) => {
    const states: string[] = [];
    if (rowsSettled(h) && !h.deleteSettling)
      states.push(REORDER_STATES.enabled);
    if (rowsSettled(h) && h.deleteSettling)
      states.push(REORDER_STATES.onlyDelete);
    if (h.filtered && h.deleteSettling)
      states.push(REORDER_STATES.filteredWithDelete);
    if (h.rowCount < 2) states.push(REORDER_STATES.tooFew);
    if (!h.canModify) states.push(REORDER_STATES.finished);
    return states;
  },
  driver: (h, observe) =>
    guard(observe, () => {
      const result = selectReorderAvailability(h);
      observe("enabled", result.enabled);
      observe(
        "reason",
        !("reason" in result)
          ? "none"
          : typeof result.reason === "string" && result.reason.length > 0
            ? "text"
            : result.reason,
      );
    }),
  check: (_h, observations, expected) => checkAll("P4", observations, expected),
  calibrations: [
    {
      name: "絞り込み中でも削除の保留の理由を重ねる",
      law: "P4",
      history: {
        enumerated: "canModify=true filtered=true rows=3 deleteSettling=true",
      },
      corrupt: (trace) => corrupt(trace, "reason", "text"),
    },
  ],
});
