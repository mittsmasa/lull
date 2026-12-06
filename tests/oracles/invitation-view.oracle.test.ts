/*
 * この oracle は、ゲストが招待状（/i/:token）を開いたときに出る画面と、回答シート
 * （?answer）を開けるかが、段階・回答・無効化・残席から一つに決まることを保証する。
 * 見るのは selectInvitationView の戻り値（kind と canAnswer）と isSeatFull の
 * 戻り値。対象は src/lib/invitation-view.ts の selectInvitationView と isSeatFull。
 *
 * ```ts
 * selectInvitationView({ eventStatus: "published", invitationStatus: "pending", isInvalidated: false, remainingSeats: 0 })
 *   // → { kind: "full", canAnswer: true }：欠席の回答はできる
 * selectInvitationView({ ..., invitationStatus: "accepted", remainingSeats: 0 })
 *   // → { kind: "accepted", canAnswer: true }：出席済みの人に満席は出さない
 * selectInvitationView({ eventStatus: "finished", invitationStatus: "accepted", isInvalidated: true, ... })
 *   // → { kind: "restricted", canAnswer: false }：無効化は思い出より先
 * isSeatFull(null) // → false：座席が無制限なら満席にならない
 * ```
 *
 * 間違えやすいのは、満席と無効化と出席が重なるとき。残席 0 は「未回答 × 公開中・開催中
 * × 無効化なし」にだけ効く。満席を先に見ると、無効化した招待に満席が出たり、もう席を
 * 持っている出席者に満席が出たりする。
 *
 * 動く部品は 3 つある。無効化（中身を出さない）、会の段階（下書き・公開中・開催中・
 * 終了）、ゲストの回答（未回答・出席・欠席）。残席は未回答の画面だけを分ける。
 *
 * 法則は 2 つ。
 * V1：画面は 無効化 → 下書き → 終了 → 回答 の順に一つに決まる。無効化なら出席は
 *     restricted、ほかは invalid。下書きなら preparing。終了なら出席は memory、ほかは
 *     expired。公開中・開催中で未回答なら、残席が null でなく 0 以下のとき full、
 *     ほかは before。欠席なら declined。出席なら公開中は accepted、開催中は dayof。
 *     isSeatFull は「残席が null でなく 0 以下」と同じ。
 * V2：回答シートを開けるのは、無効化なしで公開中・開催中のとき。未回答はどちらでも
 *     開け、回答済み（出席・欠席）は公開中だけ開ける。
 * 法則が破れると、無効化した招待の中身が見える、席を持つ出席者が満席で弾かれる、
 * 開催中に出欠を変えられる、といったことが起きる。
 *
 * 履歴は、段階 4 × 回答 3 × 無効化 2 × 残席 11 通りの 264 件をすべて並べる。残席は
 * null（無制限）、負の数、-0、0、小数、正の数、NaN、Infinity。モデル
 * （guest-view.oracle.model.ts）は法則の文から画面と回答シートの可否を出す。Driver は
 * 2 つの関数を呼び、戻り値をそのまま観測する。
 *
 * 限界：回答 action（respondToInvitation）が同じ条件で回答を受け付けるかは見ない
 * （回答の oracle が受け持つ）。残席の計算（getSeatSummary）は座席の oracle が受け持つ。
 */
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import {
  isSeatFull,
  selectInvitationView,
} from "../../src/lib/invitation-view";
import {
  expectedCanAnswer,
  expectedScreen,
  expectedSeatFull,
  type ModelEventStatus,
  type ModelInvitationStatus,
  type ScreenInput,
  type ScreenKind,
} from "./guest-view.oracle.model";

// ============================================================
// 履歴（すべての組み合わせ）
// ============================================================

const EVENT_STATUSES: ReadonlyArray<ModelEventStatus> = [
  "draft",
  "published",
  "ongoing",
  "finished",
];
const INVITATION_STATUSES: ReadonlyArray<ModelInvitationStatus> = [
  "pending",
  "accepted",
  "declined",
];
// 0 の前後（-1・-0・0.5・1）と、比較が外れる値（NaN・Infinity）を入れる
const SEATS: ReadonlyArray<number | null> = [
  null,
  -2,
  -1,
  -0,
  0,
  0.5,
  1,
  2,
  5,
  Number.NaN,
  Number.POSITIVE_INFINITY,
];

const ALL: ReadonlyArray<ScreenInput> = EVENT_STATUSES.flatMap((eventStatus) =>
  INVITATION_STATUSES.flatMap((invitationStatus) =>
    [false, true].flatMap((isInvalidated) =>
      SEATS.map((remainingSeats) => ({
        eventStatus,
        invitationStatus,
        isInvalidated,
        remainingSeats,
      })),
    ),
  ),
);

const seatsLabel = (seats: number | null) =>
  seats === null ? "無制限" : Object.is(seats, -0) ? "-0" : String(seats);
const label = (h: ScreenInput) =>
  `${h.eventStatus}×${h.invitationStatus}×${h.isInvalidated ? "無効化" : "有効"}×残席${seatsLabel(h.remainingSeats)}`;

// ============================================================
// Driver
// ============================================================

function driver(
  history: ScreenInput,
  observe: (checkpoint: string, value: unknown) => void,
): void {
  try {
    const view = selectInvitationView(history);
    observe("kind", view.kind);
    observe("canAnswer", view.canAnswer);
    observe("seatFull", isSeatFull(history.remainingSeats));
  } catch (error) {
    observe("error", error instanceof Error ? error.message : String(error));
  }
}

// ============================================================
// Check
// ============================================================

type Expected = { kind: ScreenKind; canAnswer: boolean; seatFull: boolean };

function valueAt(
  observations: ReadonlyArray<Observation>,
  checkpoint: string,
): unknown {
  return observations.find((o) => o.checkpoint === checkpoint)?.value;
}

/** 本番が例外を投げた履歴は、どの法則でも違反にする */
function guarded(
  observations: ReadonlyArray<Observation>,
  law: string,
  compare: () => Verdict | undefined,
): Verdict {
  const error = valueAt(observations, "error");
  if (error !== undefined)
    return violation(
      "error",
      `本番が例外を投げた: ${JSON.stringify(error)}`,
      law,
    );
  return compare() ?? pass;
}

// ============================================================
// Reach
// ============================================================

const STATES = {
  full: "未回答で満席",
  invalidBeforeFull: "無効化した未回答で残席 0（無効が満席より先）",
  acceptedNotFull: "出席で残席 0（満席を出さない）",
  restrictedAfterEnd: "終了後に無効化した出席（思い出より無効が先）",
  declinedLocked: "開催中の欠席（出欠を変えられない）",
  dayof: "開催中の出席",
} as const;
type StateName = (typeof STATES)[keyof typeof STATES];
const ALL_STATES = Object.values(STATES) as StateName[];

function reached(history: ScreenInput): Iterable<string> {
  const states = new Set<StateName>();
  const open =
    history.eventStatus === "published" || history.eventStatus === "ongoing";
  const zero = history.remainingSeats === 0;
  if (expectedScreen(history) === "full") states.add(STATES.full);
  if (
    history.isInvalidated &&
    history.invitationStatus === "pending" &&
    open &&
    zero
  )
    states.add(STATES.invalidBeforeFull);
  if (
    !history.isInvalidated &&
    history.invitationStatus === "accepted" &&
    open &&
    zero
  )
    states.add(STATES.acceptedNotFull);
  if (
    history.isInvalidated &&
    history.invitationStatus === "accepted" &&
    history.eventStatus === "finished"
  )
    states.add(STATES.restrictedAfterEnd);
  if (
    !history.isInvalidated &&
    history.invitationStatus === "declined" &&
    history.eventStatus === "ongoing"
  )
    states.add(STATES.declinedLocked);
  if (expectedScreen(history) === "dayof") states.add(STATES.dayof);
  return states;
}

function histories(states: ReadonlyArray<StateName>) {
  return {
    enumerated: ALL,
    states,
    measured: ALL_STATES.filter((state) => !states.includes(state)),
  };
}

const AUTHORITY_DECISION =
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: invitation-view.ts のコメントを根拠に法則 V1・V2 を採用";
const LIMITS =
  "残席は 11 通り（null・-2・-1・-0・0・0.5・1・2・5・NaN・Infinity）。回答 action の受け付けと残席の計算は見ない";

const shared = {
  label,
  model: (history: ScreenInput): Expected => ({
    kind: expectedScreen(history),
    canAnswer: expectedCanAnswer(history),
    seatFull: expectedSeatFull(history.remainingSeats),
  }),
  reached: (history: ScreenInput) => reached(history),
  driver,
};

/** 名前の checkpoint の値を書き換えた trace を返す */
function corrupt(
  trace: ReadonlyArray<Observation>,
  checkpoint: string,
  value: unknown,
): ReadonlyArray<Observation> {
  return trace.map((o) => (o.checkpoint === checkpoint ? { ...o, value } : o));
}

// ============================================================
// 法則
// ============================================================

oracleProperty({
  ...shared,
  id: "invitation-view-V1-screen",
  law: {
    statement:
      "画面は 無効化 → 下書き → 終了 → 回答 の順に一つに決まる。無効化なら出席は restricted、ほかは invalid。下書きなら preparing。終了なら出席は memory、ほかは expired。公開中・開催中で未回答なら、残席が null でなく 0 以下のとき full、ほかは before。欠席なら declined。出席なら公開中は accepted、開催中は dayof。isSeatFull は「残席が null でなく 0 以下」と同じ",
    authority: `src/lib/invitation-view.ts の JSDoc「表示の優先順（K4）: 無効化 → 下書き → 終了 → 回答」「無効化された招待では中身を出さない（K3）」、InvitationViewKind の各 kind の型コメント、isSeatFull の JSDoc「残席が 0 以下か。座席が無制限（null）なら満席にならない」。既存テスト「出席済みの人には満席を出さない（自分の席は確保済み）」「無効化された招待は満席より無効が先」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/lib/invitation-view.ts#selectInvitationView",
    "src/lib/invitation-view.ts#isSeatFull",
  ],
  histories: histories([
    STATES.full,
    STATES.invalidBeforeFull,
    STATES.acceptedNotFull,
    STATES.restrictedAfterEnd,
    STATES.dayof,
  ]),
  check: (_history, observations, expected) =>
    guarded(
      observations,
      "V1",
      () =>
        differs("kind", "V1", valueAt(observations, "kind"), expected.kind) ??
        differs(
          "seatFull",
          "V1",
          valueAt(observations, "seatFull"),
          expected.seatFull,
        ),
    ),
  calibrations: [
    {
      name: "無効化した未回答に満席を出す",
      law: "V1",
      history: {
        enumerated: label({
          eventStatus: "published",
          invitationStatus: "pending",
          isInvalidated: true,
          remainingSeats: 0,
        }),
      },
      corrupt: (trace) => corrupt(trace, "kind", "full"),
    },
    {
      name: "座席が無制限なのに満席と答える",
      law: "V1",
      history: {
        enumerated: label({
          eventStatus: "published",
          invitationStatus: "pending",
          isInvalidated: false,
          remainingSeats: null,
        }),
      },
      corrupt: (trace) => corrupt(trace, "seatFull", true),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "invitation-view-V2-can-answer",
  law: {
    statement:
      "回答シートを開けるのは、無効化なしで公開中・開催中のとき。未回答はどちらでも開け、回答済み（出席・欠席）は公開中だけ開ける",
    authority: `src/lib/invitation-view.ts InvitationView の JSDoc「canAnswer は回答 action の受け付け条件と同じ（未回答は公開中・開催中、回答済みは公開中だけ）」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/invitation-view.ts#selectInvitationView"],
  histories: histories([STATES.declinedLocked, STATES.full, STATES.dayof]),
  check: (_history, observations, expected) =>
    guarded(observations, "V2", () =>
      differs(
        "canAnswer",
        "V2",
        valueAt(observations, "canAnswer"),
        expected.canAnswer,
      ),
    ),
  calibrations: [
    {
      name: "開催中の欠席でも出欠を変えられる",
      law: "V2",
      history: {
        enumerated: label({
          eventStatus: "ongoing",
          invitationStatus: "declined",
          isInvalidated: false,
          remainingSeats: null,
        }),
      },
      corrupt: (trace) => corrupt(trace, "canAnswer", true),
    },
  ],
});
