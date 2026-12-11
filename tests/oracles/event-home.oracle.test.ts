/*
 * この oracle は、イベントのホーム（M3）と一覧（M1）に出すものが、会の段階と残りの
 * 仕事だけから決まることを保証する。src/lib/event-home.ts の selectNextAction・
 * selectDraftChecklist・selectEventCardFigure・selectRecentReplies の返り値を、
 * 段階と数から作ったモデルと比べる。
 *
 * ```ts
 * selectNextAction({ status: "draft", role, stats })   // → 演目が 1 件でもあれば公開へ（時刻未定でも）
 * selectNextAction({ status: "finished", stats })      // → 来場漏れ・返金待ち・未払いを「・」で並べる
 * selectDraftChecklist({ eventId, event, stats })      // → 日時と会場・料金・出演者・プログラムの 4 項目
 * selectEventCardFigure({ status: "ongoing", ... })    // → 来場 / 出席。メーターは出席が 1 人以上のときだけ
 * selectRecentReplies(invitations, viewer, { limit })  // → 回答済みで見られる招待を、新しい順に limit 件
 * ```
 *
 * 間違えやすいのは下書きの次の一手と、終了した会の行き先。下書きは演目が 1 件でもあれば
 * 公開へ進め、予定時刻が未定の演目が残っていても止めない（予定時刻は任意の項目）。
 * 終了した会は返金待ちと未払いが両方あれば返金待ちの絞り込み
 * へ、来場漏れだけなら受付の後追いへ行く。来場が予定より多くても、来場漏れは負に
 * ならず 0 名として消える。
 *
 * 動く部品は 3 つ。会の段階（下書き・公開中・開催中・終了）、見ている人の役割（主催者・
 * 出演者）、残りの仕事の数（演目・未回答・来場漏れ・返金待ち・未払い、出演者・招待中）。
 *
 * 法則は 4 つ。
 * H1 次の一手：下書きは、演目が無ければプログラムへ、あれば主催者には「招待状を公開
 *    する」、出演者には「主催者の公開を待つ」（どちらも行き先なし）。公開中は招待
 *    （未回答があれば補足）、開催中は受付。終了は、来場漏れ（予定 − 来場、負なら 0）・
 *    返金待ち・未払いのうち 0 より大きいものをこの順に「・」で並べ、行き先は返金待ち
 *    があれば refund、なければ未払いで unpaid、来場漏れだけなら受付の後追い、何も
 *    残っていなければ行き先なし。
 * H2 下書きのチェックリスト：日時と会場（常に済み）・料金（参加費か懇親会があれば
 *    済み、無ければ無料と知らせる）・出演者（1 人以上で済み）・プログラム（演目が 1 件
 *    以上で済み）の順に 4 項目。
 * H3 カードの数字：下書きは演目数、公開中は出席と座席（無制限ならメーターなし）、
 *    開催中と終了は来場と出席。メーターは開催中で出席が 1 人以上のときだけ。
 * H4 最近の回答：回答済み（出席か欠席）で無効化されていない、見られる招待（主催者は
 *    全部、出演者は自分の発行）を、回答の新しい順に limit 件。懇親会の人数は、懇親会が
 *    有効で出席の本人が参加するときの本人 + 参加する同伴者、ほかは 0。
 * 法則が破れると、演目がそろったのにプログラムへ戻され続ける、返金待ちを見落とす、
 * 出演者がほかの人の招待の回答を見る、といったことが起きる。
 *
 * 履歴は、法則ごとの入力（段階と数、会の設定、招待の並び）を生成したもの。モデル
 * （event-home.oracle.model.ts）は法則の文から返り値を出す。日付は暦から曜日を出し、
 * 円は 3 桁ごとにカンマを打つ。Driver は関数を呼び、返り値を記録する。Check は返り値
 * をモデルと比べる。最近の回答は、回答日時が同じ招待が limit の境目にあると、どれが
 * 残ってもよいので、回答日時の並びと、各行が見られる招待の写しかを比べる。
 *
 * 限界：開始日時は "YYYY-MM-DDTHH:mm" の形だけを生成する（書式の崩れた日時は書式の
 * 関数の受け持ち）。金額と人数は 0 以上の整数。
 */
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type {
  ConstructedHistory,
  Observation,
  Verdict,
} from "@tanstack/oracles";
import fc from "fast-check";
import {
  selectDraftChecklist,
  selectEventCardFigure,
  selectNextAction,
  selectRecentReplies,
} from "../../src/lib/event-home";
import {
  type CardInput,
  type ChecklistInput,
  expectedCard,
  expectedChecklist,
  expectedNextAction,
  expectedReplyTimes,
  type NextInput,
  type ReplyInput,
  replyEligible,
  replyOf,
  type Viewer,
} from "./event-home.oracle.model";

// ============================================================
// 共通
// ============================================================

const statusArb = fc.constantFrom<NextInput["status"]>(
  "draft",
  "published",
  "ongoing",
  "finished",
);
const eventIdArb = fc.constantFrom("e1", "ev-2");

/** undefined のキーを落とした、記録できる形にする（「無い」と「undefined」を区別しない） */
const plain = (value: unknown): unknown =>
  value === undefined ? null : JSON.parse(JSON.stringify(value));

function valueAt(
  observations: ReadonlyArray<Observation>,
  checkpoint: string,
): unknown {
  return observations.find((o) => o.checkpoint === checkpoint)?.value;
}

/** 本番が例外を投げたら違反、そうでなければ返り値をモデルと比べる */
function compareResult(law: string) {
  return (
    _plan: unknown,
    observations: ReadonlyArray<Observation>,
    expected: unknown,
  ): Verdict => {
    const error = valueAt(observations, "error");
    if (error !== undefined)
      return violation(
        "error",
        `本番が例外を投げた: ${JSON.stringify(error)}`,
        law,
      );
    return (
      differs(
        "result",
        law,
        valueAt(observations, "result"),
        plain(expected),
      ) ?? pass
    );
  };
}

function capture(run: () => unknown) {
  return (_plan: unknown, observe: (c: string, v: unknown) => void) => {
    try {
      observe("result", plain(run()));
    } catch (error) {
      observe("error", error instanceof Error ? error.message : String(error));
    }
  };
}

const replaceResult =
  (change: (value: unknown) => unknown) =>
  (trace: ReadonlyArray<Observation>): ReadonlyArray<Observation> =>
    trace.map((o) =>
      o.checkpoint === "result" ? { ...o, value: change(o.value) } : o,
    );

const AUTHORITY_DECISION =
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: 法則 H1〜H4 を採用";
const AUTHORITY_DRAFT =
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-11: 演目の予定時刻は任意。下書きは演目が 1 件でもあれば、主催者には公開を、出演者には主催者の公開を待つことを示す";

function generated<T>(
  arbitrary: fc.Arbitrary<T>,
  states: ReadonlyArray<string>,
  constructed: ReadonlyArray<ConstructedHistory<T>>,
) {
  return {
    arbitrary,
    states,
    runs: 200,
    fixedSeeds: [20261205],
    constructed,
  };
}

const at =
  <T>(history: T) =>
  (): T =>
    history;

// ============================================================
// H1 次の一手
// ============================================================

const count = (max: number) => fc.integer({ min: 0, max });
const nextArb: fc.Arbitrary<NextInput> = fc.record({
  eventId: eventIdArb,
  status: statusArb,
  role: fc.constantFrom<NextInput["role"]>("organizer", "performer"),
  stats: fc.record({
    programCount: count(6),
    invitationPending: count(4),
    expectedAttendees: count(30),
    totalAttendees: count(32),
    money: fc.record({ refundPendingCount: count(3), unpaidCount: count(3) }),
  }),
});

const NEXT = {
  draftEmpty: "下書き：演目がまだ無い",
  draftOrganizer: "下書き：演目があり、主催者が見る",
  draftPerformer: "下書き：演目があり、出演者が見る",
  publishedPending: "公開中：未回答がある",
  publishedAnswered: "公開中：未回答が無い",
  ongoing: "開催中",
  finishedRefundAndUnpaid: "終了：返金待ちと未払いが両方ある",
  finishedUnpaid: "終了：返金待ちは無く未払いがある",
  finishedMissingOnly: "終了：来場漏れだけ",
  finishedOverArrived: "終了：来場が予定より多く、ほかに何も無い",
} as const;

function reachedNext(input: NextInput): Iterable<string> {
  const s = input.stats;
  const missing = s.expectedAttendees - s.totalAttendees;
  const { refundPendingCount: refund, unpaidCount: unpaid } = s.money;
  const states: string[] = [];
  if (input.status === "draft")
    states.push(
      s.programCount === 0
        ? NEXT.draftEmpty
        : input.role === "organizer"
          ? NEXT.draftOrganizer
          : NEXT.draftPerformer,
    );
  if (input.status === "published")
    states.push(
      s.invitationPending > 0 ? NEXT.publishedPending : NEXT.publishedAnswered,
    );
  if (input.status === "ongoing") states.push(NEXT.ongoing);
  if (input.status === "finished") {
    if (refund > 0 && unpaid > 0) states.push(NEXT.finishedRefundAndUnpaid);
    if (refund === 0 && unpaid > 0) states.push(NEXT.finishedUnpaid);
    if (refund === 0 && unpaid === 0 && missing > 0)
      states.push(NEXT.finishedMissingOnly);
    if (refund === 0 && unpaid === 0 && missing < 0)
      states.push(NEXT.finishedOverArrived);
  }
  return states;
}

const nextStats = (overrides: Partial<NextInput["stats"]>) => ({
  programCount: 6,
  invitationPending: 4,
  expectedAttendees: 28,
  totalAttendees: 26,
  money: { refundPendingCount: 1, unpaidCount: 0 },
  ...overrides,
});
const nextAt = (
  status: NextInput["status"],
  stats: Partial<NextInput["stats"]>,
  role: NextInput["role"] = "organizer",
): NextInput => ({ eventId: "e1", status, role, stats: nextStats(stats) });

const NEXT_CONSTRUCTED: ConstructedHistory<NextInput>[] = [
  {
    name: "下書きで演目 0 件",
    enters: [NEXT.draftEmpty],
    build: at(nextAt("draft", { programCount: 0 }, "performer")),
  },
  {
    name: "下書きで演目 1 件を主催者が見る",
    enters: [NEXT.draftOrganizer],
    build: at(nextAt("draft", { programCount: 1 })),
  },
  {
    name: "下書きで演目 6 件を出演者が見る",
    enters: [NEXT.draftPerformer],
    build: at(nextAt("draft", {}, "performer")),
  },
  {
    name: "公開中で未回答 4 組",
    enters: [NEXT.publishedPending],
    build: at(nextAt("published", {})),
  },
  {
    name: "公開中で未回答 0 組",
    enters: [NEXT.publishedAnswered],
    build: at(nextAt("published", { invitationPending: 0 })),
  },
  {
    name: "開催中",
    enters: [NEXT.ongoing],
    build: at(nextAt("ongoing", {})),
  },
  {
    name: "終了で来場漏れ 2 名・返金待ち 2 組・未払い 1 組",
    enters: [NEXT.finishedRefundAndUnpaid],
    build: at(
      nextAt("finished", { money: { refundPendingCount: 2, unpaidCount: 1 } }),
    ),
  },
  {
    name: "終了で来場漏れ 2 名・未払い 3 組",
    enters: [NEXT.finishedUnpaid],
    build: at(
      nextAt("finished", { money: { refundPendingCount: 0, unpaidCount: 3 } }),
    ),
  },
  {
    name: "終了で来場漏れ 2 名だけ",
    enters: [NEXT.finishedMissingOnly],
    build: at(
      nextAt("finished", { money: { refundPendingCount: 0, unpaidCount: 0 } }),
    ),
  },
  {
    name: "終了で予定 2 名に来場 5 名",
    enters: [NEXT.finishedOverArrived],
    build: at(
      nextAt("finished", {
        expectedAttendees: 2,
        totalAttendees: 5,
        money: { refundPendingCount: 0, unpaidCount: 0 },
      }),
    ),
  },
];

oracleProperty({
  id: "event-home-H1-next-action",
  law: {
    statement:
      "どの段階と役割と数でも、selectNextAction は段階で行き先を決める。下書きは、演目が 0 件ならプログラムへ、1 件以上なら主催者には「招待状を公開する」、出演者には「主催者の公開を待つ」（どちらも行き先なし、補足に演目の数）。公開中は招待の発行（未回答があれば補足）、開催中は受付。終了は、来場漏れ（予定 − 来場、負なら 0）・返金待ち・未払いのうち 0 より大きいものをこの順に「・」で並べ、行き先は返金待ちがあれば refund の絞り込み、なければ未払いで unpaid、来場漏れだけなら受付の後追い、何も残っていなければ行き先なし",
    authority: `src/lib/event-home.ts selectNextAction の JSDoc「公開中 → 招待、開催中 → 受付 / 終了 → 返金待ち・未払いがあれば招待（絞り込み済み）、来場漏れだけなら受付の後追い」、event-home.test.ts の例（返金待ちは refund、未払いは unpaid、何も無ければ行き先なし）。${AUTHORITY_DECISION}。下書き: ${AUTHORITY_DRAFT}`,
    limits: "金額と人数は 0 以上の整数",
  },
  owns: ["src/lib/event-home.ts#selectNextAction"],
  histories: generated(nextArb, Object.values(NEXT), NEXT_CONSTRUCTED),
  model: (input: NextInput) => expectedNextAction(input),
  reached: (input: NextInput) => reachedNext(input),
  driver: (input: NextInput, observe) =>
    capture(() => selectNextAction(input))(input, observe),
  check: compareResult("H1"),
  calibrations: [
    {
      name: "演目があるのに、主催者をプログラムへ戻す",
      law: "H1",
      history: { constructed: "下書きで演目 1 件を主催者が見る" },
      corrupt: replaceResult(() => ({
        heading: "次にやること",
        title: "プログラムを仕上げる",
        detail: "演目は 1 件。公開の前に並びを確かめてください。",
        link: {
          href: "/events/e1/program",
          label: "プログラムへ",
          tone: "primary",
        },
      })),
    },
    {
      name: "出演者にも公開を促す",
      law: "H1",
      history: { constructed: "下書きで演目 6 件を出演者が見る" },
      corrupt: replaceResult((v) => ({
        ...(v as Record<string, unknown>),
        title: "招待状を公開する",
      })),
    },
    {
      name: "返金待ちと未払いが両方あるのに、未払いの絞り込みへ送る",
      law: "H1",
      history: {
        constructed: "終了で来場漏れ 2 名・返金待ち 2 組・未払い 1 組",
      },
      corrupt: replaceResult((v) => ({
        ...(v as Record<string, unknown>),
        link: {
          href: "/events/e1/invitations?filter=unpaid",
          label: "招待で確認する",
          tone: "secondary",
        },
      })),
    },
  ],
});

// ============================================================
// H2 下書きのチェックリスト
// ============================================================

type ChecklistHistory = {
  eventId: string;
  date: { year: number; month: number; day: number; hour: number };
  venue: string;
  totalSeats: number | null;
  attendanceFee: number;
  afterPartyEnabled: boolean;
  afterPartyFee: number;
  showProgram: boolean;
  stats: ChecklistInput["stats"];
};

const pad = (n: number) => String(n).padStart(2, "0");
function resolveChecklist(h: ChecklistHistory): ChecklistInput {
  const { year, month, day, hour } = h.date;
  return {
    eventId: h.eventId,
    event: {
      startDatetime: `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:30`,
      venue: h.venue,
      totalSeats: h.totalSeats,
      attendanceFee: h.attendanceFee,
      afterPartyEnabled: h.afterPartyEnabled,
      afterPartyFee: h.afterPartyFee,
      showProgram: h.showProgram,
    },
    stats: h.stats,
  };
}

const feeArb = fc.oneof(
  { arbitrary: fc.constant(0), weight: 2 },
  { arbitrary: fc.integer({ min: 1, max: 2_000_000 }), weight: 3 },
);
const checklistArb: fc.Arbitrary<ChecklistHistory> = fc.record({
  eventId: eventIdArb,
  date: fc.record({
    year: fc.integer({ min: 2026, max: 2028 }),
    month: fc.integer({ min: 1, max: 12 }),
    day: fc.integer({ min: 1, max: 28 }),
    hour: fc.integer({ min: 0, max: 23 }),
  }),
  venue: fc.constantFrom("喫茶と酒 ふくろう", "ホール"),
  totalSeats: fc.oneof(fc.constant(null), count(120)),
  attendanceFee: feeArb,
  afterPartyEnabled: fc.boolean(),
  afterPartyFee: feeArb,
  showProgram: fc.boolean(),
  stats: fc.record({
    performerCount: count(5),
    performerInvitationPendingCount: count(3),
    programCount: count(6),
  }),
});

const CHECK = {
  free: "料金なし（参加費 0 円・懇親会なし）",
  partyOnly: "参加費 0 円で懇親会あり",
  feeAndParty: "参加費と懇親会の両方（4 桁以上の金額）",
  unlimited: "座席が無制限",
  nobody: "出演者も招待中もいない",
  invitedOnly: "出演者はいないが招待中がいる",
  noPrograms: "演目が無い",
  hasPrograms: "演目がある",
} as const;

function reachedChecklist(input: ChecklistInput): Iterable<string> {
  const { event: e, stats: s } = input;
  const states: string[] = [];
  if (e.attendanceFee === 0 && !e.afterPartyEnabled) states.push(CHECK.free);
  if (e.attendanceFee === 0 && e.afterPartyEnabled)
    states.push(CHECK.partyOnly);
  if (e.attendanceFee >= 1000 && e.afterPartyEnabled && e.afterPartyFee >= 1000)
    states.push(CHECK.feeAndParty);
  if (e.totalSeats === null) states.push(CHECK.unlimited);
  if (s.performerCount === 0)
    states.push(
      s.performerInvitationPendingCount === 0
        ? CHECK.nobody
        : CHECK.invitedOnly,
    );
  states.push(s.programCount === 0 ? CHECK.noPrograms : CHECK.hasPrograms);
  return states;
}

const designExample: ChecklistHistory = {
  eventId: "e1",
  date: { year: 2027, month: 2, day: 13, hour: 19 },
  venue: "喫茶と酒 ふくろう",
  totalSeats: 40,
  attendanceFee: 1000,
  afterPartyEnabled: true,
  afterPartyFee: 3000,
  showProgram: true,
  stats: {
    performerCount: 4,
    performerInvitationPendingCount: 1,
    programCount: 6,
  },
};

const CHECK_CONSTRUCTED: ConstructedHistory<ChecklistHistory>[] = [
  {
    name: "デザインの例（2027/2/13 19:30、1,000 円と懇親会 3,000 円、演目 6 件）",
    enters: [CHECK.feeAndParty, CHECK.hasPrograms],
    build: at(designExample),
  },
  {
    name: "料金なし・座席無制限・出演者も演目も無い",
    enters: [CHECK.free, CHECK.unlimited, CHECK.nobody, CHECK.noPrograms],
    build: at({
      ...designExample,
      totalSeats: null,
      attendanceFee: 0,
      afterPartyEnabled: false,
      stats: {
        performerCount: 0,
        performerInvitationPendingCount: 0,
        programCount: 0,
      },
    }),
  },
  {
    name: "参加費 0 円で懇親会あり、招待中だけ、演目 3 件",
    enters: [CHECK.partyOnly, CHECK.invitedOnly, CHECK.hasPrograms],
    build: at({
      ...designExample,
      attendanceFee: 0,
      showProgram: false,
      stats: {
        performerCount: 0,
        performerInvitationPendingCount: 2,
        programCount: 3,
      },
    }),
  },
];

oracleProperty({
  id: "event-home-H2-draft-checklist",
  law: {
    statement:
      "どの会の設定と数でも、selectDraftChecklist は日時と会場（常に済み）・料金（参加費か懇親会があれば済み、無ければ「無料で公開されます」）・出演者（1 人以上参加で済み）・プログラム（演目が 1 件以上で済み）の順に 4 項目を返す。各項目の説明は日時（曜日つき）・会場・座席数、円の金額、参加と招待中の人数、演目の数と招待状に表示するか",
    authority: `src/lib/event-home.ts selectDraftChecklist の JSDoc（4 項目の済みの条件）、event-home.test.ts の「デザインの例（3 / 4）を組み立てる」の文面。${AUTHORITY_DECISION}。プログラムの済み: ${AUTHORITY_DRAFT}`,
    limits:
      "開始日時は YYYY-MM-DDTHH:mm の形だけ（崩れた日時は書式の関数の受け持ち）。金額と人数は 0 以上の整数",
  },
  owns: ["src/lib/event-home.ts#selectDraftChecklist"],
  histories: generated(checklistArb, Object.values(CHECK), CHECK_CONSTRUCTED),
  resolve: resolveChecklist,
  model: (input: ChecklistInput) => expectedChecklist(input),
  reached: (input: ChecklistInput) => reachedChecklist(input),
  driver: (input: ChecklistInput, observe) =>
    capture(() => selectDraftChecklist(input))(input, observe),
  check: compareResult("H2"),
  calibrations: [
    {
      name: "演目があるのに、プログラムを済みにしない",
      law: "H2",
      history: { constructed: CHECK_CONSTRUCTED[0].name },
      corrupt: replaceResult((v) =>
        (v as Array<Record<string, unknown>>).map((item) =>
          item.key === "program" ? { ...item, done: false } : item,
        ),
      ),
    },
  ],
});

// ============================================================
// H3 カードの数字
// ============================================================

const cardArb: fc.Arbitrary<CardInput> = fc.record({
  status: statusArb,
  totalSeats: fc.oneof(fc.constant(null), count(60)),
  programCount: count(10),
  attendeeCount: count(60),
  checkedInCount: count(60),
});

const CARD = {
  draft: "下書き",
  publishedUnlimited: "公開中で座席が無制限",
  publishedSeats: "公開中で座席数がある",
  ongoingEmpty: "開催中で出席 0 人",
  ongoing: "開催中で出席がいる",
  finished: "終了",
} as const;

function reachedCard(c: CardInput): Iterable<string> {
  switch (c.status) {
    case "draft":
      return [CARD.draft];
    case "published":
      return [
        c.totalSeats === null ? CARD.publishedUnlimited : CARD.publishedSeats,
      ];
    case "ongoing":
      return [c.attendeeCount === 0 ? CARD.ongoingEmpty : CARD.ongoing];
    case "finished":
      return [CARD.finished];
  }
}

const card = (overrides: Partial<CardInput>): CardInput => ({
  status: "draft",
  totalSeats: 40,
  programCount: 4,
  attendeeCount: 28,
  checkedInCount: 18,
  ...overrides,
});

const CARD_CONSTRUCTED: ConstructedHistory<CardInput>[] = [
  { name: "下書き・演目 4 件", enters: [CARD.draft], build: at(card({})) },
  {
    name: "公開中・座席無制限",
    enters: [CARD.publishedUnlimited],
    build: at(card({ status: "published", totalSeats: null })),
  },
  {
    name: "公開中・出席 28 / 40 席",
    enters: [CARD.publishedSeats],
    build: at(card({ status: "published" })),
  },
  {
    name: "開催中・出席 0 人",
    enters: [CARD.ongoingEmpty],
    build: at(card({ status: "ongoing", attendeeCount: 0, checkedInCount: 0 })),
  },
  {
    name: "開催中・来場 18 / 28 名",
    enters: [CARD.ongoing],
    build: at(card({ status: "ongoing" })),
  },
  {
    name: "終了・来場 18 / 28 名",
    enters: [CARD.finished],
    build: at(card({ status: "finished" })),
  },
];

oracleProperty({
  id: "event-home-H3-card-figure",
  law: {
    statement:
      "どの段階と数でも、selectEventCardFigure は下書きなら演目数、公開中なら出席と座席数（座席の埋まりのメーターつき。無制限なら出席だけでメーターなし）、開催中と終了なら来場 / 出席を返す。来場の進み具合のメーターは開催中で出席が 1 人以上のときだけ",
    authority: `src/lib/event-home.ts selectEventCardFigure の JSDoc「下書き: 演目数 / 公開中: 出席と座席 / 開催中・終了: 来場と出席」、event-home.test.ts の「開催中は来場の進み具合、終了は数字だけ」「無制限ならメーターなし」。${AUTHORITY_DECISION}`,
    limits: "人数と座席数は 0 以上の整数",
  },
  owns: ["src/lib/event-home.ts#selectEventCardFigure"],
  histories: generated(cardArb, Object.values(CARD), CARD_CONSTRUCTED),
  model: (input: CardInput) => expectedCard(input),
  reached: (input: CardInput) => reachedCard(input),
  driver: (input: CardInput, observe) =>
    capture(() => selectEventCardFigure(input))(input, observe),
  check: compareResult("H3"),
  calibrations: [
    {
      name: "出席 0 人の開催中にメーターを出す",
      law: "H3",
      history: { constructed: "開催中・出席 0 人" },
      corrupt: replaceResult((v) => ({
        ...(v as Record<string, unknown>),
        meter: { value: 0, max: 0, label: "来場の進み具合" },
      })),
    },
  ],
});

// ============================================================
// H4 最近の回答
// ============================================================

type RepliesHistory = {
  invitations: Array<Omit<ReplyInput, "id">>;
  viewer: Viewer;
  limit: number;
  afterPartyEnabled: boolean;
};
type RepliesPlan = Omit<RepliesHistory, "invitations"> & {
  invitations: ReplyInput[];
};

const replyInputArb = fc.record({
  guestName: fc.oneof(fc.constant(null), fc.constantFrom("山田", "佐藤")),
  status: fc.constantFrom<ReplyInput["status"]>(
    "pending",
    "accepted",
    "declined",
  ),
  invalidatedAt: fc.oneof(
    { arbitrary: fc.constant(null), weight: 3 },
    { arbitrary: fc.constant(5), weight: 1 },
  ),
  respondedAt: fc.oneof(fc.constant(null), fc.integer({ min: 1, max: 4 })),
  memberId: fc.constantFrom<string | null>("m1", "m2", null),
  companionCount: count(2),
  afterPartyAttendance: fc.constantFrom<ReplyInput["afterPartyAttendance"]>(
    "attending",
    "declined",
    null,
  ),
  afterPartyCompanionCount: count(2),
  inviterDisplayName: fc.constantFrom("主催", "出演A"),
});

const repliesArb: fc.Arbitrary<RepliesHistory> = fc.record({
  invitations: fc.array(replyInputArb, { maxLength: 7 }),
  viewer: fc.record({
    id: fc.constantFrom("m1", "m2"),
    role: fc.constantFrom<Viewer["role"]>("organizer", "performer"),
  }),
  limit: count(5),
  afterPartyEnabled: fc.boolean(),
});

const resolveReplies = (h: RepliesHistory): RepliesPlan => ({
  ...h,
  invitations: h.invitations.map((i, k) => ({ ...i, id: `inv${k}` })),
});

const REPLY = {
  tieAtLimit: "回答日時が同じ招待が limit の境目にある",
  performerFilters: "出演者が、ほかの人の回答済みの招待を外す",
  hidden: "未回答・無効化・回答日時なしの招待が外れる",
  partyHeads: "懇親会が有効で、出席の本人と同伴者が懇親会に参加する",
} as const;

function reachedReplies(plan: RepliesPlan): Iterable<string> {
  const states: string[] = [];
  const eligible = plan.invitations.filter((i) =>
    replyEligible(plan.viewer, i),
  );
  const times = expectedReplyTimes(plan.invitations, plan.viewer, plan.limit);
  const cut = times.at(-1);
  if (
    plan.limit > 0 &&
    eligible.length > plan.limit &&
    cut !== undefined &&
    eligible.filter((i) => i.respondedAt === cut).length >
      times.filter((t) => t === cut).length
  )
    states.push(REPLY.tieAtLimit);
  if (
    plan.viewer.role === "performer" &&
    plan.invitations.some(
      (i) =>
        replyEligible({ ...plan.viewer, role: "organizer" }, i) &&
        i.memberId !== plan.viewer.id,
    )
  )
    states.push(REPLY.performerFilters);
  if (
    plan.invitations.some((i) => i.status === "pending") &&
    plan.invitations.some((i) => i.invalidatedAt !== null) &&
    plan.invitations.some((i) => i.respondedAt === null)
  )
    states.push(REPLY.hidden);
  if (
    plan.afterPartyEnabled &&
    eligible
      .slice(0, plan.limit)
      .some(
        (i) =>
          i.status === "accepted" &&
          i.afterPartyAttendance === "attending" &&
          i.afterPartyCompanionCount > 0,
      )
  )
    states.push(REPLY.partyHeads);
  return states;
}

const reply = (
  overrides: Partial<Omit<ReplyInput, "id">>,
): Omit<ReplyInput, "id"> => ({
  guestName: "山田",
  status: "accepted",
  invalidatedAt: null,
  respondedAt: 2,
  memberId: "m1",
  companionCount: 0,
  afterPartyAttendance: null,
  afterPartyCompanionCount: 0,
  inviterDisplayName: "主催",
  ...overrides,
});

const REPLY_CONSTRUCTED: ConstructedHistory<RepliesHistory>[] = [
  {
    name: "回答日時 3 の招待 3 件を、limit 2 で切る",
    enters: [REPLY.tieAtLimit, REPLY.partyHeads],
    build: at({
      invitations: [
        reply({ respondedAt: 3 }),
        reply({
          respondedAt: 3,
          afterPartyAttendance: "attending",
          afterPartyCompanionCount: 1,
          companionCount: 1,
        }),
        reply({ respondedAt: 3, status: "declined" }),
        reply({ respondedAt: 1 }),
      ],
      viewer: { id: "m1", role: "organizer" },
      limit: 2,
      afterPartyEnabled: true,
    }),
  },
  {
    name: "出演者 m2 が、未回答・無効化・ほかの人の招待の混ざった一覧を見る",
    enters: [REPLY.performerFilters, REPLY.hidden],
    build: at({
      invitations: [
        reply({ memberId: "m2", respondedAt: 1 }),
        reply({ memberId: "m1", respondedAt: 4 }),
        reply({ memberId: "m2", status: "pending", respondedAt: null }),
        reply({ memberId: "m2", invalidatedAt: 5, respondedAt: 4 }),
        reply({ memberId: "m2", status: "declined", respondedAt: 3 }),
      ],
      viewer: { id: "m2", role: "performer" },
      limit: 5,
      afterPartyEnabled: false,
    }),
  },
];

/**
 * 回答日時の並びがモデルどおりで、各行が「見られる招待」の写しであり、同じ招待が
 * 2 回出ないこと。同じ回答日時のどれが残るかは問わない
 */
function checkReplies(
  plan: RepliesPlan,
  observations: ReadonlyArray<Observation>,
): Verdict {
  const error = valueAt(observations, "error");
  if (error !== undefined)
    return violation(
      "error",
      `本番が例外を投げた: ${JSON.stringify(error)}`,
      "H4",
    );
  const rows = (valueAt(observations, "result") ?? []) as Array<
    Record<string, unknown>
  >;
  const times = differs(
    "result",
    "H4",
    rows.map((r) => r.respondedAt),
    expectedReplyTimes(plan.invitations, plan.viewer, plan.limit),
  );
  if (times) return times;
  const seen = new Set<unknown>();
  for (const row of rows) {
    const source = plan.invitations.find((i) => i.id === row.id);
    if (!source || !replyEligible(plan.viewer, source) || seen.has(row.id))
      return violation(
        "result",
        `見られない招待か重なった招待 ${String(row.id)} が並んでいる`,
        "H4",
      );
    seen.add(row.id);
    const copy = differs(
      "result",
      "H4",
      row,
      plain(replyOf(source, plan.afterPartyEnabled)),
    );
    if (copy) return copy;
  }
  return pass;
}

oracleProperty({
  id: "event-home-H4-recent-replies",
  law: {
    statement:
      "どの招待の並びと見る人でも、selectRecentReplies は回答済み（出席か欠席）で無効化されていない、見る人が見られる招待（主催者は全部、出演者は自分が発行したもの）を、回答の新しい順に limit 件返す。回答日時が同じ招待が limit の境目にあれば、どれが残ってもよい。懇親会の人数は、懇親会が有効で出席の本人が参加するときの本人 + 参加する同伴者、ほかは 0",
    authority: `src/lib/event-home.ts selectRecentReplies の JSDoc「回答済み（出席・欠席）で無効化されていない招待だけ / 見られる範囲は canViewInvitation（招待一覧と同じ規則）/ 回答の新しい順に limit 件」、RecentReply.afterPartyCount の JSDoc「本人を含む。countAfterPartyHeads」。${AUTHORITY_DECISION}`,
    limits: "招待は 7 件まで、回答日時は 1〜4（同じ日時を起こすため）",
  },
  owns: ["src/lib/event-home.ts#selectRecentReplies"],
  histories: generated(repliesArb, Object.values(REPLY), REPLY_CONSTRUCTED),
  resolve: resolveReplies,
  model: (plan: RepliesPlan) =>
    expectedReplyTimes(plan.invitations, plan.viewer, plan.limit),
  reached: (plan: RepliesPlan) => reachedReplies(plan),
  driver: (plan: RepliesPlan, observe) =>
    capture(() =>
      selectRecentReplies(plan.invitations, plan.viewer, {
        limit: plan.limit,
        afterPartyEnabled: plan.afterPartyEnabled,
      }),
    )(plan, observe),
  check: (plan, observations) => checkReplies(plan, observations),
  calibrations: [
    {
      name: "出演者に、ほかの人が発行した招待の回答を見せる",
      law: "H4",
      history: { constructed: REPLY_CONSTRUCTED[1].name },
      corrupt: replaceResult((v) => [
        {
          id: "inv1",
          name: "山田",
          companionCount: 0,
          status: "accepted",
          afterPartyCount: 0,
          inviterDisplayName: "主催",
          respondedAt: 4,
        },
        ...(v as unknown[]),
      ]),
    },
  ],
});
