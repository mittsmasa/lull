/*
 * この oracle は、受付を開くか（selectReceptionMode）と、受付の一覧に出席以外の招待を
 * どこまで載せるか（receptionRosterScope）が、会の段階と役割から reception.ts の
 * コメントどおりに決まることを保証する。対象は selectReceptionMode と
 * receptionRosterScope の戻り値。
 *
 * ```ts
 * selectReceptionMode("ongoing") // → "live"：カメラから始める
 * selectReceptionMode("finished") // → "followup"：未来場の一覧から始める
 * selectReceptionMode("published") // → "closed"：開催前は受付を開けない
 * receptionRosterScope("performer", "finished") // → "own"：出演者は自分の発行分だけ
 * receptionRosterScope("organizer", "finished") // → "all"
 * ```
 *
 * 間違えやすいのは、終了後の出演者。来場の記録は終了後もできる（後追い）ので受付は開くが、
 * 会計は終了で締まるため、一覧の範囲は開催中と違って自分の発行分に絞られる。
 * 「受付を開ける段階」と「会費を受け取れる段階」の 2 つの判定が、段階ごとに組み合わさる。
 *
 * 法則は 2 つ。
 * M1：開催中なら live、終了後なら followup、下書きと公開中なら closed。
 * M2：主催者はいつも all。出演者は開催中だけ all、それ以外は own。
 * 法則が破れると、開催前に受付が開いて来場を記録できたり、終了後の出演者にほかの人の
 * 欠席・未回答が見えたりする。
 *
 * 履歴は、4 つの段階と 2 つの役割の組み合わせ 8 通りをすべて並べたもの。モデルは法則の
 * 文を表にして期待値を出す。Driver は 2 つの関数を呼び、戻り値をそのまま観測する。
 *
 * 限界：開催前に一覧の範囲を決めることはない（ページが一覧を取らない）が、
 * receptionRosterScope は型が許す全段階で調べる。
 */
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import type { EventStatus, MemberRole } from "../../src/db/schema";
import {
  receptionRosterScope,
  selectReceptionMode,
} from "../../src/lib/reception";

type ModeHistory = { status: EventStatus; role: MemberRole };
type ModeExpectation = {
  mode: "live" | "followup" | "closed";
  scope: "all" | "own";
};

const STATUSES: ReadonlyArray<EventStatus> = [
  "draft",
  "published",
  "ongoing",
  "finished",
];
const ROLES: ReadonlyArray<MemberRole> = ["organizer", "performer"];
const ALL_HISTORIES: ReadonlyArray<ModeHistory> = STATUSES.flatMap((status) =>
  ROLES.map((role) => ({ status, role })),
);

/** M1 と M2 の文を、そのまま表にしたもの */
const MODE_BY_STATUS: Record<EventStatus, ModeExpectation["mode"]> = {
  draft: "closed",
  published: "closed",
  ongoing: "live",
  finished: "followup",
};
function model(history: ModeHistory): ModeExpectation {
  return {
    mode: MODE_BY_STATUS[history.status],
    scope:
      history.role === "organizer" || history.status === "ongoing"
        ? "all"
        : "own",
  };
}

function driver(
  history: ModeHistory,
  observe: (checkpoint: string, value: unknown) => void,
): void {
  observe("mode", selectReceptionMode(history.status));
  observe("scope", receptionRosterScope(history.role, history.status));
}

const valueAt = (
  observations: ReadonlyArray<Observation>,
  checkpoint: string,
) => observations.find((o) => o.checkpoint === checkpoint)?.value;

/** checkpoint の値を差し替えた trace（calibration 用） */
const replaced = (
  trace: ReadonlyArray<Observation>,
  checkpoint: string,
  value: unknown,
) => trace.map((o) => (o.checkpoint === checkpoint ? { ...o, value } : o));

const STATES = {
  beforeEvent: "開催前",
  performerAfter: "終了後の出演者",
} as const;

function reached(history: ModeHistory): Iterable<string> {
  const states: string[] = [];
  if (history.status === "draft" || history.status === "published")
    states.push(STATES.beforeEvent);
  if (history.status === "finished" && history.role === "performer")
    states.push(STATES.performerAfter);
  return states;
}

const label = (history: ModeHistory) => `${history.role} ${history.status}`;
const AUTHORITY_DECISION =
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: reception.ts と event-status.ts のコメントを根拠に法則 M1・M2 を採用";
const LIMITS =
  "開催前は受付ページが一覧を取らないが、receptionRosterScope は全段階で調べる";

oracleProperty({
  id: "reception-mode-M1-mode",
  law: {
    statement:
      "受付の段階は、開催中なら live、終了後なら followup、下書きと公開中なら closed",
    authority: `src/lib/reception.ts selectReceptionMode の JSDoc「開催中はカメラ、終了後は未来場の一覧から始める。それ以外は受付を開けない」、src/lib/event-status.ts canCheckIn の JSDoc「終了後に判明した来場漏れを後から記録できるよう finished を含む」と canReceivePayment の JSDoc「会計は終了とともに締める」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/reception.ts#selectReceptionMode"],
  histories: {
    enumerated: ALL_HISTORIES,
    states: [STATES.beforeEvent],
    measured: [STATES.performerAfter],
  },
  label,
  model,
  reached,
  driver,
  check: (_history, observations, expected) =>
    differs("mode", "M1", valueAt(observations, "mode"), expected.mode) ?? pass,
  calibrations: [
    {
      name: "公開中でも受付を開く",
      law: "M1",
      history: { enumerated: "organizer published" },
      corrupt: (trace) => replaced(trace, "mode", "live"),
    },
  ],
});

oracleProperty({
  id: "reception-mode-M2-scope",
  law: {
    statement:
      "受付の一覧の範囲は、主催者ならいつも all、出演者なら開催中だけ all、それ以外は own",
    authority: `src/lib/reception.ts receptionRosterScope の JSDoc「開催中: 主催者も出演者も all」「終了後: 主催者は all、出演者は own」「開催前は（中略）来ても狭い own にする」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/reception.ts#receptionRosterScope"],
  histories: {
    enumerated: ALL_HISTORIES,
    states: [STATES.performerAfter],
    measured: [STATES.beforeEvent],
  },
  label,
  model,
  reached,
  driver,
  check: (_history, observations, expected) =>
    differs("scope", "M2", valueAt(observations, "scope"), expected.scope) ??
    pass,
  calibrations: [
    {
      name: "終了後の出演者にも全員分を載せる",
      law: "M2",
      history: { enumerated: "performer finished" },
      corrupt: (trace) => replaced(trace, "scope", "all"),
    },
  ],
});
