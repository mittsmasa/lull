/*
 * この oracle は、招待状の要約 API（GET /invitations/:token/summary）が、招待状ページが
 * イベント名と日時を出す招待にだけ、出しているものと同じ中身と会が終わったかを返し、
 * どの応答もキャッシュさせないことを保証する。test DB に会と招待を作り、Hono のルートに本物の
 * リクエストを送って、ステータス・本文・Cache-Control ヘッダーを比べる。対象は src/server/routes/invitations.ts と、それが読む
 * getInvitationSummaryByToken。
 *
 * ```ts
 * await invitationsRoute.request(`/${token}/summary`)
 *   // → 200 { eventName, startDatetime, ended: false }：招待状ページが名前と日時を出す招待
 *   // → 200 { eventName, startDatetime: null, ended: false }：無効化していない下書き（準備中）
 *   // → 200 { …, ended: true }：会が終わった（出欠・無効化に関わらない）
 *   // → 404 { error: "not_found" }：token が無い、または招待状が「無効」
 *   // → どの応答も Cache-Control に private と no-store を持つ
 * ```
 *
 * 間違えやすいのは、無効化した出席の招待。招待状ページは中身（プログラムや QR）を
 * 出さないが、イベント名と日時は出す（restricted）。無効化をまとめて 404 にすると、
 * 出席していたゲストの共有プレビューから会の名前が消える。逆に、下書きでも無効化した
 * 出席なら日時を返す（準備中より無効化が先）。ended は画面ではなく会の段階だけで
 * 決まる。終わった会で無効化した出席は画面が restricted でも ended は true になる。
 * トップはこの ended を見て、終わった会の招待状を端末から忘れる。
 *
 * 動く部品は 2 つある。招待状ページの画面（selectInvitationView が決める。無効・
 * 準備中・ほか）と、token に一致する招待があるか。
 *
 * 法則は 2 つ。
 * S1：招待が無い、または招待状が「無効」（無効化 × 未回答・欠席）なら、404 と
 *     { error: "not_found" } を返す。ほかは 200 と { eventName, startDatetime, ended }
 *     を返し、startDatetime は無効化していない下書き（準備中）なら null、ほかは開演日時。
 *     ended は会の段階が終了なら true、ほかは false。
 * S2：200 でも 404 でも、応答の Cache-Control は private と no-store の指示を持つ
 *     （ほかの指示が並んでもよい。大文字小文字は問わない）。
 * 法則が破れると、無効にした招待の会の名前が外から読める、準備中の会の日時が先に
 * 漏れる、終わった会の招待状がトップに残り続ける、会の名前を変えても無効化しても
 * 古い要約が CDN やブラウザに残る、といったことが起きる。
 *
 * 履歴は、段階 4 × 回答 3 × 無効化 2 の 24 件と、存在しない token の 1 件をすべて
 * 並べる。会の名前と開演日時は履歴ごとに変える。存在しない token の履歴でも招待は
 * 作り、その token に 1 文字足したものを送る。モデル（guest-view.oracle.model.ts の
 * expectedScreen）は法則の文から招待状の画面を出し、それから応答を決める。ended だけは
 * 画面を通さず、履歴の会の段階から決める。Driver は
 * 履歴ごとに test DB を空にし、factories で会と招待を作ってリクエストを送る。
 * Cache-Control はカンマで区切った指示の名前（= より前）の集まりとして比べる。
 *
 * 限界：残席は画面の「無効」に関係しないので作らない。Cache-Control の指示の値
 * （max-age=0 など）は見ない。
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
    observe("cacheControl", res.headers.get("Cache-Control"));
  } catch (error) {
    observe("error", error instanceof Error ? error.message : String(error));
  }
}

// ============================================================
// Model と Check
// ============================================================

type Expected = {
  status: number;
  body: unknown;
  /** S2：どの応答も持つ Cache-Control の指示 */
  cacheDirectives: ReadonlyArray<string>;
};

/** S2：名前・日時の変更や無効化をすぐ反映させるため、どの応答もキャッシュさせない */
const NO_CACHE = ["private", "no-store"] as const;

/** S1：招待状の画面から応答を決める */
function model(history: SummaryHistory): Expected {
  const notFound = {
    status: 404,
    body: { error: "not_found" },
    cacheDirectives: NO_CACHE,
  };
  if (!history.tokenExists) return notFound;
  const screen = expectedScreen({ ...history, remainingSeats: null });
  if (screen === "invalid") return notFound;
  return {
    status: 200,
    body: {
      eventName: history.eventName,
      startDatetime: screen === "preparing" ? null : history.startDatetime,
      ended: history.eventStatus === "finished",
    },
    cacheDirectives: NO_CACHE,
  };
}

/** Cache-Control の値から、指示の名前（小文字、= より前）を取り出す */
function directivesOf(header: unknown): Set<string> {
  if (typeof header !== "string") return new Set();
  return new Set(
    header
      .split(",")
      .map((d) => d.split("=")[0].trim().toLowerCase())
      .filter((d) => d !== ""),
  );
}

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

function checkBody(
  _history: SummaryHistory,
  observations: ReadonlyArray<Observation>,
  expected: Expected,
): Verdict {
  return guarded(
    observations,
    "S1",
    () =>
      differs(
        "status",
        "S1",
        valueAt(observations, "status"),
        expected.status,
      ) ?? differs("body", "S1", valueAt(observations, "body"), expected.body),
  );
}

/** S2：持つべき指示のうち、応答に無いものが無いこと */
function checkCache(
  _history: SummaryHistory,
  observations: ReadonlyArray<Observation>,
  expected: Expected,
): Verdict {
  return guarded(observations, "S2", () => {
    const header = valueAt(observations, "cacheControl");
    const present = directivesOf(header);
    const missing = expected.cacheDirectives.filter((d) => !present.has(d));
    return missing.length === 0
      ? undefined
      : differs(
          "cacheControl",
          "S2",
          header,
          expected.cacheDirectives.join(", "),
        );
  });
}

// ============================================================
// Reach
// ============================================================

const STATES = {
  invalid: "招待状が「無効」（404）",
  restricted: "無効化した出席（名前と日時を返す）",
  restrictedDraft: "下書きで無効化した出席（無効化が準備中より先）",
  preparing: "準備中（日時を返さない）",
  ended: "会が終わった（ended が true）",
  endedRestricted: "終わった会で無効化した出席（画面は restricted でも ended）",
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
  if (history.eventStatus === "finished") states.add(STATES.ended);
  if (screen === "restricted" && history.eventStatus === "finished")
    states.add(STATES.endedRestricted);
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

const shared = {
  histories: {
    enumerated: ALL,
    states: Object.values(STATES),
  },
  label,
  model,
  reached: (history: SummaryHistory) => reached(history),
  driver,
};

oracleProperty({
  ...shared,
  id: "invitation-summary-S1-body",
  law: {
    statement:
      '招待が無い、または招待状が「無効」（無効化 × 未回答・欠席）なら、404 と { error: "not_found" } を返す。ほかは 200 と { eventName, startDatetime, ended } を返し、startDatetime は無効化していない下書き（準備中）なら null、ほかは開演日時。ended は会の段階が終了なら true、ほかは false',
    authority:
      "src/server/routes/invitations.ts のコメント「下書き（「準備中」）のページは名前だけを出し、日時は出さない」、invalid のとき 404 を返す分岐。既存テスト「招待状ページが「無効」（イベント名を出さない）を出す招待は返さない」「招待状ページがイベント名と日時を出している招待は、どちらも返す」。Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: 要約 API は招待状ページが出す名前と日時だけを返す（法則 S1 を採用）。Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-18: トップは終わった会の招待状を出さない。そのため要約 API は会が終わったか（ended）を返す",
    limits:
      "残席は作らない（「無効」に関係しない）。存在しない token は 1 通り（作った token に 1 文字足したもの）",
  },
  owns: [
    "src/server/routes/invitations.ts",
    "src/lib/queries/invitations.ts#getInvitationSummaryByToken",
  ],
  check: checkBody,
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
          ended: false,
        }),
    },
    {
      name: "終わった会で ended を false にする",
      law: "S1",
      history: { enumerated: "finished×accepted×有効" },
      corrupt: (trace) =>
        corrupt(trace, "body", {
          eventName: "酒気帯びピアノの会 310",
          startDatetime: "2027-04-11T19:00",
          ended: false,
        }),
    },
    {
      name: "終わった会で無効化した出席の ended を false にする",
      law: "S1",
      history: { enumerated: "finished×accepted×無効化" },
      corrupt: (trace) =>
        corrupt(trace, "body", {
          eventName: "酒気帯びピアノの会 311",
          startDatetime: "2027-04-11T19:01",
          ended: false,
        }),
    },
    {
      name: "公開中の会で ended を true にする",
      law: "S1",
      history: { enumerated: "published×accepted×有効" },
      corrupt: (trace) =>
        corrupt(trace, "body", {
          eventName: "酒気帯びピアノの会 110",
          startDatetime: "2027-02-11T19:00",
          ended: true,
        }),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "invitation-summary-S2-no-cache",
  law: {
    statement:
      "200 でも 404 でも、応答の Cache-Control は private と no-store の指示を持つ（ほかの指示が並んでもよい。大文字小文字は問わない）",
    authority:
      "src/server/routes/invitations.ts のコメント「名前・日時の変更や無効化をすぐ反映させる」と、その直後の Cache-Control: private, no-store。Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-06: 単体テストを残さず法則を広げて置き換える（要約 API の応答はキャッシュさせない、を法則 S2 にする）",
    limits:
      "指示の値（max-age=0 など）は見ない。ヘッダーを付けるのが Hono のルートであることだけを見て、配信の途中（Vercel の CDN）での扱いは見ない",
  },
  owns: ["src/server/routes/invitations.ts"],
  check: checkCache,
  calibrations: [
    {
      name: "404 の応答にキャッシュの指示を付けない",
      law: "S2",
      history: { enumerated: "存在しない token" },
      corrupt: (trace) => corrupt(trace, "cacheControl", null),
    },
    {
      name: "private だけで no-store を付けない",
      law: "S2",
      history: { enumerated: "published×pending×有効" },
      corrupt: (trace) => corrupt(trace, "cacheControl", "private, max-age=60"),
    },
  ],
});
