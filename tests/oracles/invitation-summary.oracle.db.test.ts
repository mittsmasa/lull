/*
 * この oracle は、招待状の要約 API（GET /invitations/:token/summary）が、招待状ページが
 * イベント名と日時を出す招待にだけ、出しているものと同じ中身を返すことを保証する。
 * test DB に会と招待を作り、Hono のルートに本物のリクエストを送って、ステータスと
 * 本文を比べる。対象は src/server/routes/invitations.ts と、それが読む
 * getInvitationSummaryByToken。
 *
 * ```ts
 * await invitationsRoute.request(`/${token}/summary`)
 *   // → 200 { eventName, startDatetime }：招待状ページが名前と日時を出す招待
 *   // → 200 { eventName, startDatetime: null }：無効化していない下書き（準備中）
 *   // → 404 { error: "not_found" }：token が無い、または招待状が「無効」
 * ```
 *
 * 間違えやすいのは、無効化した出席の招待。招待状ページは中身（プログラムや QR）を
 * 出さないが、イベント名と日時は出す（restricted）。無効化をまとめて 404 にすると、
 * 出席していたゲストの共有プレビューから会の名前が消える。逆に、下書きでも無効化した
 * 出席なら日時を返す（準備中より無効化が先）。
 *
 * 動く部品は 2 つある。招待状ページの画面（selectInvitationView が決める。無効・
 * 準備中・ほか）と、token に一致する招待があるか。
 *
 * 法則は 1 つ。
 * S1：招待が無い、または招待状が「無効」（無効化 × 未回答・欠席）なら、404 と
 *     { error: "not_found" } を返す。ほかは 200 と { eventName, startDatetime } を返し、
 *     startDatetime は無効化していない下書き（準備中）なら null、ほかは開演日時。
 * 法則が破れると、無効にした招待の会の名前が外から読める、準備中の会の日時が先に
 * 漏れる、といったことが起きる。
 *
 * 履歴は、段階 4 × 回答 3 × 無効化 2 の 24 件と、存在しない token の 1 件をすべて
 * 並べる。会の名前と開演日時は履歴ごとに変える。存在しない token の履歴でも招待は
 * 作り、その token に 1 文字足したものを送る。モデル（guest-view.oracle.model.ts の
 * expectedScreen）は法則の文から招待状の画面を出し、それから応答を決める。Driver は
 * 履歴ごとに test DB を空にし、factories で会と招待を作ってリクエストを送る。
 *
 * 限界：Cache-Control ヘッダーは見ない（tests/db/routes/invitation-summary.test.ts が見る）。残席は
 * 画面の「無効」に関係しないので作らない。
 */
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { invitationsRoute } from "@/server/routes/invitations";
import {
  addEventMember,
  addInvitation,
  createEvent,
  createUser,
} from "../db/factories";
import { resetDb } from "../db/reset";
import {
  expectedScreen,
  type ModelEventStatus,
  type ModelInvitationStatus,
} from "./guest-view.oracle.model";

// ============================================================
// 履歴（すべての組み合わせ）
// ============================================================

type SummaryHistory = {
  eventStatus: ModelEventStatus;
  invitationStatus: ModelInvitationStatus;
  isInvalidated: boolean;
  /** false なら、作った招待の token に 1 文字足して送る */
  tokenExists: boolean;
  eventName: string;
  startDatetime: string;
};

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

const EXISTING: ReadonlyArray<SummaryHistory> = EVENT_STATUSES.flatMap(
  (eventStatus, e) =>
    INVITATION_STATUSES.flatMap((invitationStatus, i) =>
      [false, true].map((isInvalidated, v) => ({
        eventStatus,
        invitationStatus,
        isInvalidated,
        tokenExists: true,
        eventName: `酒気帯びピアノの会 ${e}${i}${v}`,
        startDatetime: `2027-0${e + 1}-1${i}T19:0${v}`,
      })),
    ),
);
const MISSING: SummaryHistory = {
  eventStatus: "published",
  invitationStatus: "accepted",
  isInvalidated: false,
  tokenExists: false,
  eventName: "存在しない token の会",
  startDatetime: "2027-02-13T19:00",
};
const ALL: ReadonlyArray<SummaryHistory> = [...EXISTING, MISSING];

const label = (h: SummaryHistory) =>
  h.tokenExists
    ? `${h.eventStatus}×${h.invitationStatus}×${h.isInvalidated ? "無効化" : "有効"}`
    : "存在しない token";

// ============================================================
// Driver
// ============================================================

async function driver(
  history: SummaryHistory,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> {
  try {
    await resetDb();
    const user = await createUser();
    const event = await createEvent({
      status: history.eventStatus,
      name: history.eventName,
      startDatetime: history.startDatetime,
    });
    const memberId = await addEventMember({
      eventId: event.id,
      userId: user.id,
      role: "organizer",
    });
    const invitation = await addInvitation({
      eventId: event.id,
      memberId,
      status: history.invitationStatus,
      invalidatedAt: history.isInvalidated ? 1 : undefined,
    });
    const token = history.tokenExists
      ? invitation.token
      : `${invitation.token}x`;
    const res = await invitationsRoute.request(`/${token}/summary`);
    observe("status", res.status);
    observe("body", await res.json());
  } catch (error) {
    observe("error", error instanceof Error ? error.message : String(error));
  }
}

// ============================================================
// Model と Check
// ============================================================

type Expected = { status: number; body: unknown };

/** S1：招待状の画面から応答を決める */
function model(history: SummaryHistory): Expected {
  if (!history.tokenExists)
    return { status: 404, body: { error: "not_found" } };
  const screen = expectedScreen({ ...history, remainingSeats: null });
  if (screen === "invalid")
    return { status: 404, body: { error: "not_found" } };
  return {
    status: 200,
    body: {
      eventName: history.eventName,
      startDatetime: screen === "preparing" ? null : history.startDatetime,
    },
  };
}

function valueAt(
  observations: ReadonlyArray<Observation>,
  checkpoint: string,
): unknown {
  return observations.find((o) => o.checkpoint === checkpoint)?.value;
}

function check(
  _history: SummaryHistory,
  observations: ReadonlyArray<Observation>,
  expected: Expected,
): Verdict {
  const error = valueAt(observations, "error");
  if (error !== undefined)
    return violation(
      "error",
      `本番が例外を投げた: ${JSON.stringify(error)}`,
      "S1",
    );
  return (
    differs("status", "S1", valueAt(observations, "status"), expected.status) ??
    differs("body", "S1", valueAt(observations, "body"), expected.body) ??
    pass
  );
}

// ============================================================
// Reach
// ============================================================

const STATES = {
  invalid: "招待状が「無効」（404）",
  restricted: "無効化した出席（名前と日時を返す）",
  restrictedDraft: "下書きで無効化した出席（無効化が準備中より先）",
  preparing: "準備中（日時を返さない）",
  missing: "token が無い",
} as const;

function reached(history: SummaryHistory): Iterable<string> {
  const states = new Set<string>();
  if (!history.tokenExists) {
    states.add(STATES.missing);
    return states;
  }
  const screen = expectedScreen({ ...history, remainingSeats: null });
  if (screen === "invalid") states.add(STATES.invalid);
  if (screen === "restricted") states.add(STATES.restricted);
  if (screen === "restricted" && history.eventStatus === "draft")
    states.add(STATES.restrictedDraft);
  if (screen === "preparing") states.add(STATES.preparing);
  return states;
}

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
  id: "invitation-summary-S1-body",
  law: {
    statement:
      '招待が無い、または招待状が「無効」（無効化 × 未回答・欠席）なら、404 と { error: "not_found" } を返す。ほかは 200 と { eventName, startDatetime } を返し、startDatetime は無効化していない下書き（準備中）なら null、ほかは開演日時',
    authority:
      "src/server/routes/invitations.ts のコメント「下書き（「準備中」）のページは名前だけを出し、日時は出さない」、invalid のとき 404 を返す分岐。既存テスト「招待状ページが「無効」（イベント名を出さない）を出す招待は返さない」「招待状ページがイベント名と日時を出している招待は、どちらも返す」。Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: 要約 API は招待状ページが出す名前と日時だけを返す（法則 S1 を採用、Cache-Control は法則にしない）",
    limits:
      "Cache-Control ヘッダーは見ない（tests/db/routes/invitation-summary.test.ts が見る）。残席は作らない（「無効」に関係しない）。存在しない token は 1 通り（作った token に 1 文字足したもの）",
  },
  owns: [
    "src/server/routes/invitations.ts",
    "src/lib/queries/invitations.ts#getInvitationSummaryByToken",
  ],
  histories: {
    enumerated: ALL,
    states: Object.values(STATES),
  },
  label,
  model,
  reached: (history) => reached(history),
  driver,
  check,
  calibrations: [
    {
      name: "無効化した出席を 404 にする",
      law: "S1",
      history: { enumerated: "published×accepted×無効化" },
      corrupt: (trace) => corrupt(trace, "status", 404),
    },
    {
      name: "準備中の会の日時を返す",
      law: "S1",
      history: { enumerated: "draft×pending×有効" },
      corrupt: (trace) =>
        corrupt(trace, "body", {
          eventName: "酒気帯びピアノの会 000",
          startDatetime: "2027-01-10T19:00",
        }),
    },
  ],
});
