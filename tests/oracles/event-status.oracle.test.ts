/*
 * この oracle は、会の段階（下書き・公開中・開催中・終了）ごとに、受付・会費受領・
 * 編集・削除を受け付けるかの判定と、ナビのタブの押せる・押せないが、段階表のとおりに
 * なることを保証する。見るのは canCheckIn・canReceivePayment・canEditEvent・
 * canDeleteEvent の返り値と、selectEventTabState が返すタブの状態。
 *
 * ```ts
 * canReceivePayment("finished")                 // → false: 会計は終了とともに締める
 * canCheckIn("finished")                        // → true: 来場漏れを後から記録する
 * selectEventTabState("reception", "finished")  // → { kind: "open", note: "後追い" }
 * selectEventTabState("invitations", "draft")   // → { kind: "locked", hint: "公開後", … }
 * ```
 *
 * 間違えやすいのは終了後。受付（来場の記録）は開いたままだが、会費の受領は締める。
 * 受付タブは開くが、印は「開催中」ではなく「後追い」になる。
 *
 * 動く部品は段階だけ。判定 4 つとタブ 5 つを、段階ごとに一度に見る。
 *
 * 法則は 1 つ。
 * S1：段階ごとに、受付・会費受領・編集・削除の判定と、各タブの状態が段階表のとおり。
 *   受付は開催中と終了、会費受領は開催中、編集は下書きと公開中、削除は下書きと終了。
 *   招待タブは下書きでだけ閉じ、受付タブは受付できない段階で閉じる。受付タブを
 *   開くときの印は、会費受領ができれば「開催中」、できなければ「後追い」。他のタブは
 *   いつも開く。
 * 法則が破れると、終了した会で会費を受け取れる、開催中に日時を変えられる、公開中の
 * 会を消せる、押せないタブが押せるように見える、といったことが起きる。
 *
 * 履歴は段階 1 つ。全部で 4 通りしかないので、どの段階も構成済みの履歴で必ず通る。
 *
 * 限界：終了後も受付できる（canCheckIn が finished を含む）のは event-status.ts の
 * JSDoc に従う。requirements.md L327 は受付を開催中だけと書いており、どちらに
 * そろえるかは未決（Q7）。サーバー側の編集・削除が同じ段階で断ることは guards
 * oracle の G1 が見る。ラベルや色の表（statusLabels など）は見ない。
 */
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type {
  ConstructedHistory,
  Observation,
  Verdict,
} from "@tanstack/oracles";
import fc from "fast-check";
import {
  canCheckIn,
  canDeleteEvent,
  canEditEvent,
  canReceivePayment,
  EVENT_TABS,
  type EventTabState,
  selectEventTabState,
} from "../../src/lib/event-status";

// ============================================================
// 履歴の文法
// ============================================================

const STAGES = ["draft", "published", "ongoing", "finished"] as const;
type Stage = (typeof STAGES)[number];
type StageHistory = { stage: Stage };

const historyArb: fc.Arbitrary<StageHistory> = fc.record({
  stage: fc.constantFrom(...STAGES),
});

// ============================================================
// モデル（段階表）
// ============================================================

type Gates = {
  checkIn: boolean;
  receivePayment: boolean;
  edit: boolean;
  delete: boolean;
};
type Expected = { gates: Gates; tabs: Record<string, EventTabState> };

/** 段階表。requirements.md L104・L116・L208・L327 と event-status.ts の JSDoc */
const TABLE: Record<Stage, Gates> = {
  draft: { checkIn: false, receivePayment: false, edit: true, delete: true },
  published: {
    checkIn: false,
    receivePayment: false,
    edit: true,
    delete: false,
  },
  ongoing: { checkIn: true, receivePayment: true, edit: false, delete: false },
  finished: { checkIn: true, receivePayment: false, edit: false, delete: true },
};

const LOCKED_INVITATIONS: EventTabState = {
  kind: "locked",
  hint: "公開後",
  reason: "招待状を公開すると、ゲストの招待を作れます。",
};
const LOCKED_RECEPTION: EventTabState = {
  kind: "locked",
  hint: "当日",
  reason: "開催を始めると、受付を開けます。",
};

function expectedStage(h: StageHistory): Expected {
  const gates = TABLE[h.stage];
  return {
    gates,
    tabs: {
      home: { kind: "open" },
      program: { kind: "open" },
      performers: { kind: "open" },
      invitations: h.stage === "draft" ? LOCKED_INVITATIONS : { kind: "open" },
      reception: !gates.checkIn
        ? LOCKED_RECEPTION
        : { kind: "open", note: gates.receivePayment ? "開催中" : "後追い" },
    },
  };
}

// ============================================================
// Driver と Check
// ============================================================

function driver(
  h: StageHistory,
  observe: (checkpoint: string, value: unknown) => void,
): void {
  observe("gates", {
    checkIn: canCheckIn(h.stage),
    receivePayment: canReceivePayment(h.stage),
    edit: canEditEvent(h.stage),
    delete: canDeleteEvent(h.stage),
  } satisfies Gates);
  observe(
    "tabs",
    Object.fromEntries(
      EVENT_TABS.map((tab) => [tab, selectEventTabState(tab, h.stage)]),
    ),
  );
}

function valueAt(
  observations: ReadonlyArray<Observation>,
  checkpoint: string,
): unknown {
  return observations.find((o) => o.checkpoint === checkpoint)?.value;
}

function check(
  _h: StageHistory,
  observations: ReadonlyArray<Observation>,
  expected: Expected,
): Verdict {
  return (
    differs("gates", "S1", valueAt(observations, "gates"), expected.gates) ??
    differs("tabs", "S1", valueAt(observations, "tabs"), expected.tabs) ??
    pass
  );
}

// ============================================================
// Reach
// ============================================================

const STATES = {
  draft: "下書き",
  published: "公開中",
  ongoing: "開催中",
  finished: "終了",
} as const satisfies Record<Stage, string>;
type StateName = (typeof STATES)[Stage];
const ALL_STATES = Object.values(STATES) as StateName[];

const CONSTRUCTED: Record<Stage, ConstructedHistory<StageHistory>> = {
  draft: {
    name: "下書きの会",
    enters: [STATES.draft],
    build: () => ({ stage: "draft" }),
  },
  published: {
    name: "公開中の会",
    enters: [STATES.published],
    build: () => ({ stage: "published" }),
  },
  ongoing: {
    name: "開催中の会",
    enters: [STATES.ongoing],
    build: () => ({ stage: "ongoing" }),
  },
  finished: {
    name: "終了した会",
    enters: [STATES.finished],
    build: () => ({ stage: "finished" }),
  },
};

/** checkpoint の観測値を書き換えた trace を返す */
function corrupt<T>(
  trace: ReadonlyArray<Observation>,
  checkpoint: string,
  change: (value: T) => T,
): ReadonlyArray<Observation> {
  return trace.map((o) =>
    o.checkpoint === checkpoint ? { ...o, value: change(o.value as T) } : o,
  );
}

oracleProperty({
  id: "event-status-S1-stage-table",
  law: {
    statement:
      "段階ごとに、受付・会費受領・編集・削除の判定と各タブの状態が段階表のとおり。受付は開催中と終了、会費受領は開催中、編集は下書きと公開中、削除は下書きと終了。招待タブは下書きでだけ閉じ、受付タブは受付できない段階で閉じ、開くときの印は会費受領ができれば「開催中」、できなければ「後追い」。他のタブはいつも開く",
    authority:
      "docs/requirements.md L104・L116・L208・L327（段階ごとにできること）、src/lib/event-status.ts の JSDoc（canCheckIn は来場漏れの後追いのため finished を含む、会計は終了とともに締める、selectEventTabState の規則）。Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: 段階表の法則 S1 を採用",
    limits:
      "終了後の受付は event-status.ts の JSDoc に従い、requirements.md L327（開催中だけ）とのずれは未決（Q7）。サーバー側の編集・削除の判定は guards oracle の G1 が見る。ラベルと色の表は見ない",
  },
  owns: [
    "src/lib/event-status.ts#canCheckIn",
    "src/lib/event-status.ts#canReceivePayment",
    "src/lib/event-status.ts#canEditEvent",
    "src/lib/event-status.ts#canDeleteEvent",
    "src/lib/event-status.ts#selectEventTabState",
  ],
  histories: {
    arbitrary: historyArb,
    states: ALL_STATES,
    runs: 20,
    fixedSeeds: [20261205],
    constructed: STAGES.map((stage) => CONSTRUCTED[stage]),
  },
  model: (h: StageHistory) => expectedStage(h),
  reached: (h: StageHistory) => [STATES[h.stage]],
  driver,
  check,
  calibrations: [
    {
      name: "calibration: S1 終了した会で会費を受け取れる",
      law: "S1",
      history: { constructed: CONSTRUCTED.finished.name },
      corrupt: (trace) =>
        corrupt<Gates>(trace, "gates", (g) => ({ ...g, receivePayment: true })),
    },
    {
      name: "calibration: S1 公開中の会を削除できる",
      law: "S1",
      history: { constructed: CONSTRUCTED.published.name },
      corrupt: (trace) =>
        corrupt<Gates>(trace, "gates", (g) => ({ ...g, delete: true })),
    },
    {
      name: "calibration: S1 終了後の受付タブに「開催中」の印が付く",
      law: "S1",
      history: { constructed: CONSTRUCTED.finished.name },
      corrupt: (trace) =>
        corrupt<Record<string, EventTabState>>(trace, "tabs", (t) => ({
          ...t,
          reception: { kind: "open", note: "開催中" },
        })),
    },
    {
      name: "calibration: S1 下書きで招待タブが開く",
      law: "S1",
      history: { constructed: CONSTRUCTED.draft.name },
      corrupt: (trace) =>
        corrupt<Record<string, EventTabState>>(trace, "tabs", (t) => ({
          ...t,
          invitations: { kind: "open" },
        })),
    },
  ],
});
