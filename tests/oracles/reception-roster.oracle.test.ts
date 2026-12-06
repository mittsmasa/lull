/*
 * この oracle は、受付の名簿から作る画面の形（名前で探す、招待を開く、終了後の後追いの
 * 一覧、送信中のキー）が reception.ts のコメントどおりに出ることを保証する。見るのは
 * searchRoster、selectGroup、flattenAttendees、filterAttendees、checkInKey、
 * bulkCheckInKey の戻り値。
 *
 * ```ts
 * searchRoster(roster, "山田\u3000太郎", fees) // → 「山田 太郎」の招待：空白と大文字小文字の違いは無視
 * searchRoster(roster, "  ", fees) // → []
 * searchRoster([欠席の山口, 出席の山田], "山", fees) // → 山田、山口（記録できる招待が先）
 * selectGroup(出席・同伴者 2 人, fees).title // → "山田 太郎 ほか 2 名"
 * filterAttendees(flattenAttendees(roster), "") // → 未来場の人だけ
 * ```
 *
 * 間違えやすいのは、検索の並びと未払いの印。名簿の順に当たりを出すと、欠席の招待が出席の
 * 招待より上に来て、受付が欠席の人を押してしまう。未払いの印も、記録できない招待（無効化
 * された出席など）に請求額が残って見えても付けない。
 *
 * 動く部品は 3 つ。検索語と名前を空白抜き・小文字にそろえる「正規化」、招待が記録できるか
 * とその理由（無効化 > 未回答 > 欠席）の「印」、招待ごとの「請求と受領」（payment の
 * 法則 L1〜L3、L5、L6 と同じ）。
 *
 * 法則は 5 つ。
 * R1：searchRoster が返すのは、正規化した検索語が本人名か同伴者名（同じく正規化）に
 *     含まれる招待だけ。正規化した検索語が空なら何も返さない。
 * R2：当たりは記録できる招待を先に、記録できない招待をあとに、それぞれ名簿の順で並べる。
 *     印は 無効化 > 未回答 > 欠席 の順で 1 つ。来場数は来場済みの人数と本人＋同伴者の人数。
 *     未払いの印は、記録できる招待で未受領額が 0 円より大きいときだけ。
 * R3：selectGroup は本人、同伴者の順に 1 人 1 行。本人の名前が無ければ「名前未登録」。
 *     懇親会は会に無ければ null、あれば本人は参加の回答どおり、同伴者は本人が参加で自分も
 *     参加のときだけ true。残り人数は未来場の人数、題は「名前 ほか n 名」（0 人なら名前
 *     だけ）。お金は請求額、受領あり、全額受領済み、未受領額。
 * R4：flattenAttendees は記録できる招待だけを名簿の順に本人、同伴者の順で 1 人 1 行にし、
 *     同伴者には本人の名前（無ければ「名前未登録」）を添える。filterAttendees は正規化した
 *     検索語が空なら未来場の人だけ、そうでなければ名前に検索語を含む人を来場済みも
 *     含めて、元の順で返す。
 * R5：同じ人は selectGroup と flattenAttendees で同じキーになり、別の人のキーとも一括の
 *     キーとも重ならない。
 * 法則が破れると、受付が名前で探せない、欠席の人を出席と取り違える、未払いでない組に
 * 「未払い」が付く、二重送信の防止がグループ表示と後追いの一覧で効かない、といった
 * ことが起きる。
 *
 * 履歴は、料金設定と招待 0〜5 件、検索語 1 つ。名前は「山田」「太郎」「Taro」「YAMADA」
 * 「花子」「ヤマダ」を半角・全角の空白やタブでつないだもので、本人の名前は無いことがある。
 * 招待は出欠、無効化、懇親会の回答、受領（0〜2 回）、同伴者 0〜2 人（来場と懇親会）を
 * 持つ。検索語は同じ語をつなぎ、大文字小文字を変えたもの、または空白だけのもの。
 * モデルは法則の文から期待値を出し、請求額は payment.oracle.model.ts の billing を使う。
 * Driver は 6 つの関数を呼び、戻り値をそのまま観測する。
 *
 * 限界：正規化が扱う空白は半角・全角の空白、タブ、改行に限る。半角カナとひらがなは
 * 区別したまま（そろえない）。名前の無い招待を「名前未登録」で検索しても当たらない。
 * id は crypto.randomUUID の形に限る（同伴者 id が "guest" や "bulk"、id に ":" を含むと
 * キーが重なる）。料金 0〜20000 円、受領 0〜30000 円。
 */
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type {
  ConstructedHistory,
  Observation,
  Verdict,
} from "@tanstack/oracles";
import fc from "fast-check";
import type { ReceptionRosterItem } from "../../src/lib/queries/invitations";
import {
  bulkCheckInKey,
  filterAttendees,
  flattenAttendees,
  searchRoster,
  selectGroup,
} from "../../src/lib/reception";
import { billing, type ModelSettings } from "./payment.oracle.model";

// ============================================================
// 履歴の文法
// ============================================================

type GenCompanion = {
  id: string;
  name: string;
  checkedIn: boolean;
  afterPartyAttending: boolean;
};
type GenItem = {
  id: string;
  guestName: string | null;
  status: "pending" | "accepted" | "declined";
  invalidated: boolean;
  checkedIn: boolean;
  afterPartyAttendance: "attending" | "declined" | null;
  receipts: number[];
  companions: GenCompanion[];
};
type RosterHistory = { fees: ModelSettings; items: GenItem[]; query: string };

const WORDS = ["山田", "太郎", "Taro", "YAMADA", "花子", "ヤマダ"];
const SEPARATORS = ["", " ", "　", "\t"];
/** 語を 1 つか、空白（無しを含む）でつないだ 2 つ */
const NAMES = [
  ...WORDS,
  ...WORDS.flatMap((a) =>
    SEPARATORS.flatMap((sep) => WORDS.map((b) => `${a}${sep}${b}`)),
  ),
];
const nameArb = fc.constantFrom(...NAMES);
const companionArb = (id: string): fc.Arbitrary<GenCompanion> =>
  fc.record({
    id: fc.constant(id),
    name: nameArb,
    checkedIn: fc.boolean(),
    afterPartyAttending: fc.boolean(),
  });
const itemArb = (id: string): fc.Arbitrary<GenItem> =>
  fc.record({
    id: fc.constant(id),
    guestName: fc.oneof(
      { arbitrary: nameArb, weight: 5 },
      { arbitrary: fc.constant(null), weight: 1 },
    ),
    status: fc.oneof(
      { arbitrary: fc.constant<GenItem["status"]>("accepted"), weight: 3 },
      { arbitrary: fc.constant<GenItem["status"]>("pending"), weight: 1 },
      { arbitrary: fc.constant<GenItem["status"]>("declined"), weight: 1 },
    ),
    invalidated: fc.oneof(
      { arbitrary: fc.constant(false), weight: 4 },
      { arbitrary: fc.constant(true), weight: 1 },
    ),
    checkedIn: fc.boolean(),
    afterPartyAttendance: fc.constantFrom<GenItem["afterPartyAttendance"]>(
      "attending",
      "declined",
      null,
    ),
    receipts: fc.array(fc.integer({ min: 0, max: 30000 }), { maxLength: 2 }),
    companions: fc.oneof(
      fc.tuple(),
      fc.tuple(companionArb("x1")),
      fc.tuple(companionArb("x1"), companionArb("x2")),
    ),
  });
const IDS = ["i1", "i2", "i3", "i4", "i5"];
const itemsArb: fc.Arbitrary<GenItem[]> = fc.oneof(
  ...IDS.map((_, n) =>
    n === 0 ? fc.tuple() : fc.tuple(...IDS.slice(0, n).map(itemArb)),
  ),
  fc.tuple(...IDS.map(itemArb)),
);
const queryArb: fc.Arbitrary<string> = fc.oneof(
  { arbitrary: nameArb, weight: 4 },
  {
    arbitrary: fc.constantFrom(
      ...[...new Set(NAMES.map((n) => n.toLowerCase()))].filter(
        (n) => !NAMES.includes(n),
      ),
    ),
    weight: 1,
  },
  { arbitrary: fc.constantFrom("", "  ", "　", "\t"), weight: 1 },
);
const historyArb: fc.Arbitrary<RosterHistory> = fc.record({
  fees: fc.record({
    attendanceFee: fc.integer({ min: 0, max: 20000 }),
    afterPartyEnabled: fc.boolean(),
    afterPartyFee: fc.integer({ min: 0, max: 20000 }),
  }),
  items: itemsArb,
  query: queryArb,
});

/** 生成した招待を名簿の行にする（受領の合計を paidAmount にそろえる） */
function rosterOf(history: RosterHistory): ReceptionRosterItem[] {
  return history.items.map((g) => ({
    id: g.id,
    guestName: g.guestName,
    inviterDisplayName: `招待者 ${g.id}`,
    status: g.status,
    invalidated: g.invalidated,
    checkedIn: g.checkedIn,
    checkedInAt: g.checkedIn ? 100 : null,
    afterPartyAttendance: g.afterPartyAttendance,
    paymentMethod: null,
    paidAmount: g.receipts.reduce((sum, amount) => sum + amount, 0),
    receipts: g.receipts.map((amount, k) => ({
      id: `${g.id}-p${k}`,
      amount,
      method: "stripe" as const,
      receivedAt: k,
      checkoutSessionId: null,
    })),
    companions: g.companions.map((c) => ({
      id: c.id,
      name: c.name,
      checkedIn: c.checkedIn,
      checkedInAt: c.checkedIn ? 200 : null,
      afterPartyAttending: c.afterPartyAttending,
    })),
  }));
}

// ============================================================
// モデル
// ============================================================

const NO_NAME = "名前未登録";
const BLANKS = [" ", "　", "\t", "\n"];
/** 正規化: 空白を抜いて小文字にする */
const fold = (text: string) =>
  text
    .split("")
    .filter((ch) => !BLANKS.includes(ch))
    .join("")
    .toLowerCase();

type Block = "invalidated" | "pending" | "declined" | null;
type ModelTarget = { type: "guest" } | { type: "companion"; id: string };
type ModelHit = {
  id: string;
  blockCode: Block;
  arrived: number;
  total: number;
  unpaid: boolean;
};
type ModelGroup = {
  invitationId: string;
  title: string;
  guestName: string;
  inviter: string;
  persons: {
    target: ModelTarget;
    name: string;
    afterParty: boolean | null;
    checkedIn: boolean;
    checkedInAt: number | null;
  }[];
  remaining: number;
  payment: {
    billing: ReturnType<typeof billing>;
    received: { paidAmount: number; receipts: ReceptionRosterItem["receipts"] };
    paid: boolean;
    fullyPaid: boolean;
    due: number;
  };
};
type ModelAttendee = {
  invitationId: string;
  target: ModelTarget;
  name: string;
  companionOf: string | null;
  inviter: string;
  checkedIn: boolean;
  checkedInAt: number | null;
};
type RosterExpectation = {
  search: ModelHit[];
  groups: ModelGroup[];
  attendees: ModelAttendee[];
  filtered: ModelAttendee[];
};

/** R2: 記録できない理由は 無効化 > 未回答 > 欠席 */
function blockOf(item: ReceptionRosterItem): Block {
  if (item.invalidated) return "invalidated";
  if (item.status === "accepted") return null;
  return item.status;
}

function groupOf(item: ReceptionRosterItem, fees: ModelSettings): ModelGroup {
  const guestName = item.guestName ?? NO_NAME;
  const party = fees.afterPartyEnabled;
  const guestAttends = item.afterPartyAttendance === "attending";
  const persons: ModelGroup["persons"] = [
    {
      target: { type: "guest" },
      name: guestName,
      afterParty: party ? guestAttends : null,
      checkedIn: item.checkedIn,
      checkedInAt: item.checkedInAt,
    },
    ...item.companions.map((c) => ({
      target: { type: "companion" as const, id: c.id },
      name: c.name,
      afterParty: party ? guestAttends && c.afterPartyAttending : null,
      checkedIn: c.checkedIn,
      checkedInAt: c.checkedInAt,
    })),
  ];
  const bill = billing(fees, {
    status: item.status,
    companionCount: item.companions.length,
    afterPartyAttendance: item.afterPartyAttendance,
    afterPartyCompanionCount: item.companions.filter(
      (c) => c.afterPartyAttending,
    ).length,
  });
  const paid = item.receipts.length > 0;
  return {
    invitationId: item.id,
    title:
      item.companions.length === 0
        ? guestName
        : `${guestName} ほか ${item.companions.length} 名`,
    guestName,
    inviter: item.inviterDisplayName,
    persons,
    remaining: persons.filter((p) => !p.checkedIn).length,
    payment: {
      billing: bill,
      received: { paidAmount: item.paidAmount, receipts: item.receipts },
      paid,
      fullyPaid: paid && item.paidAmount >= bill.total,
      due: Math.max(0, bill.total - item.paidAmount),
    },
  };
}

function model(history: RosterHistory): RosterExpectation {
  const roster = rosterOf(history);
  const q = fold(history.query);
  // R1: 正規化した検索語が、本人名か同伴者名に含まれる招待
  const matching =
    q === ""
      ? []
      : roster.filter((item) =>
          [item.guestName ?? "", ...item.companions.map((c) => c.name)].some(
            (name) => fold(name).includes(q),
          ),
        );
  const hits = matching.map((item): ModelHit => {
    const block = blockOf(item);
    const people = [item.checkedIn, ...item.companions.map((c) => c.checkedIn)];
    return {
      id: item.id,
      blockCode: block,
      arrived: people.filter(Boolean).length,
      total: people.length,
      unpaid: block === null && groupOf(item, history.fees).payment.due > 0,
    };
  });
  // R4: 記録できる招待だけを 1 人 1 行に
  const attendees = roster
    .filter((item) => blockOf(item) === null)
    .flatMap((item): ModelAttendee[] => {
      const guestName = item.guestName ?? NO_NAME;
      return [
        {
          invitationId: item.id,
          target: { type: "guest" },
          name: guestName,
          companionOf: null,
          inviter: item.inviterDisplayName,
          checkedIn: item.checkedIn,
          checkedInAt: item.checkedInAt,
        },
        ...item.companions.map((c) => ({
          invitationId: item.id,
          target: { type: "companion" as const, id: c.id },
          name: c.name,
          companionOf: guestName,
          inviter: item.inviterDisplayName,
          checkedIn: c.checkedIn,
          checkedInAt: c.checkedInAt,
        })),
      ];
    });
  return {
    // R2: 記録できる招待を先に、それぞれ名簿の順
    search: [
      ...hits.filter((h) => h.blockCode === null),
      ...hits.filter((h) => h.blockCode !== null),
    ],
    groups: roster.map((item) => groupOf(item, history.fees)),
    attendees,
    filtered:
      q === ""
        ? attendees.filter((a) => !a.checkedIn)
        : attendees.filter((a) => fold(a.name).includes(q)),
  };
}

// ============================================================
// Driver と Check
// ============================================================

function driver(
  history: RosterHistory,
  observe: (checkpoint: string, value: unknown) => void,
): void {
  try {
    const roster = rosterOf(history);
    observe(
      "search",
      searchRoster(roster, history.query, history.fees).map((h) => ({
        id: h.item.id,
        blockCode: h.blockCode,
        arrived: h.arrived,
        total: h.total,
        unpaid: h.unpaid,
        same: h.item === roster.find((item) => item.id === h.item.id),
      })),
    );
    observe(
      "groups",
      roster.map((item) => selectGroup(item, history.fees)),
    );
    const attendees = flattenAttendees(roster);
    observe("attendees", attendees);
    observe("filtered", filterAttendees(attendees, history.query));
    observe(
      "bulk",
      roster.map((item) => bulkCheckInKey(item.id)),
    );
  } catch (error) {
    observe("error", error instanceof Error ? error.message : String(error));
  }
}

const valueAt = (
  observations: ReadonlyArray<Observation>,
  checkpoint: string,
) => observations.find((o) => o.checkpoint === checkpoint)?.value;

type ObservedPerson = { key: string; target: ModelTarget };
type ObservedGroup = ModelGroup & {
  persons: (ModelGroup["persons"][number] & ObservedPerson)[];
};
type ObservedAttendee = ModelAttendee & ObservedPerson;

/** キーを外して比べる（キーは R5 が見る） */
const withoutKeys = <T extends { key?: string }>(rows: ReadonlyArray<T>) =>
  rows.map(({ key: _key, ...rest }) => rest);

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
  blankFolded: "検索語の空白を抜くと当たる",
  caseFolded: "大文字小文字をそろえると当たる",
  companionOnly: "同伴者名でだけ当たる",
  blankQuery: "空白だけの検索語",
  blockedFirstInRoster: "名簿で記録できない招待が先にある当たり",
  invalidatedDeclined: "無効化された欠席・未回答",
  blockedWithDue: "記録できない招待に未受領額が残る",
  unpaidHit: "未払いの印が付く当たり",
  noName: "本人の名前が無い招待",
  partyCompanionGuestDeclined: "本人が懇親会に出ず、同伴者が参加の回答",
  partyDisabled: "懇親会の無い会",
  overpaid: "過受領の招待",
  filterChecked: "検索語で来場済みの人も絞り込む",
} as const;
type StateName = (typeof STATES)[keyof typeof STATES];
const ALL_STATES = Object.values(STATES) as StateName[];

function reached(
  history: RosterHistory,
  _trace: ReadonlyArray<Observation>,
  expected: RosterExpectation,
): Iterable<string> {
  const states = new Set<StateName>();
  const roster = rosterOf(history);
  const q = fold(history.query);
  const raw = history.query;
  if (q === "" && raw !== "") states.add(STATES.blankQuery);
  for (const item of roster) {
    const names = [item.guestName ?? "", ...item.companions.map((c) => c.name)];
    if (q !== "") {
      if (
        names.some((n) => fold(n).includes(q)) &&
        !names.some((n) => n.toLowerCase().includes(raw.toLowerCase()))
      )
        states.add(STATES.blankFolded);
      if (
        names.some((n) => fold(n).includes(q)) &&
        !names.some((n) =>
          n
            .split(/[ 　\t\n]/)
            .join("")
            .includes(raw.split(/[ 　\t\n]/).join("")),
        )
      )
        states.add(STATES.caseFolded);
      if (
        !fold(item.guestName ?? "").includes(q) &&
        item.companions.some((c) => fold(c.name).includes(q))
      )
        states.add(STATES.companionOnly);
    }
    if (item.invalidated && item.status !== "accepted")
      states.add(STATES.invalidatedDeclined);
    if (item.guestName === null) states.add(STATES.noName);
    if (
      history.fees.afterPartyEnabled &&
      item.afterPartyAttendance !== "attending" &&
      item.companions.some((c) => c.afterPartyAttending)
    )
      states.add(STATES.partyCompanionGuestDeclined);
    if (
      !history.fees.afterPartyEnabled &&
      item.afterPartyAttendance === "attending"
    )
      states.add(STATES.partyDisabled);
  }
  for (const group of expected.groups) {
    const item = roster.find((x) => x.id === group.invitationId);
    if (item && blockOf(item) !== null && group.payment.due > 0)
      states.add(STATES.blockedWithDue);
    if (group.payment.received.paidAmount > group.payment.billing.total)
      states.add(STATES.overpaid);
  }
  if (expected.search.some((h) => h.unpaid)) states.add(STATES.unpaidHit);
  const order = expected.search.map((h) =>
    roster.findIndex((x) => x.id === h.id),
  );
  if (order.some((v, k) => k > 0 && v < order[k - 1]))
    states.add(STATES.blockedFirstInRoster);
  if (q !== "" && expected.filtered.some((a) => a.checkedIn))
    states.add(STATES.filterChecked);
  return states;
}

// ============================================================
// 状態に入る構成済み履歴
// ============================================================

const FEES: ModelSettings = {
  attendanceFee: 1000,
  afterPartyEnabled: true,
  afterPartyFee: 3000,
};
const base = (id: string, over: Partial<GenItem> = {}): GenItem => ({
  id,
  guestName: "山田 太郎",
  status: "accepted",
  invalidated: false,
  checkedIn: false,
  afterPartyAttendance: null,
  receipts: [],
  companions: [],
  ...over,
});
const comp = (id: string, name: string, over: Partial<GenCompanion> = {}) => ({
  id,
  name,
  checkedIn: false,
  afterPartyAttending: false,
  ...over,
});
const built =
  (items: GenItem[], query: string, fees: Partial<ModelSettings> = {}) =>
  (): RosterHistory => ({ fees: { ...FEES, ...fees }, items, query });

const CONSTRUCTED: Record<StateName, ConstructedHistory<RosterHistory>> = {
  [STATES.blankFolded]: {
    name: "全角空白とタブの違いを無視して当てる",
    enters: [STATES.blankFolded],
    build: built([base("i1", { guestName: "山田\t太郎" })], "山田　太郎"),
  },
  [STATES.caseFolded]: {
    name: "小文字の検索語で大文字の名前に当てる",
    enters: [STATES.caseFolded],
    build: built([base("i1", { guestName: "Taro YAMADA" })], "taro yamada"),
  },
  [STATES.companionOnly]: {
    name: "同伴者の名前でだけ当てる",
    enters: [STATES.companionOnly],
    build: built(
      [base("i1", { guestName: "太郎", companions: [comp("x1", "花子")] })],
      "花子",
    ),
  },
  [STATES.blankQuery]: {
    name: "全角空白だけの検索語",
    enters: [STATES.blankQuery],
    build: built([base("i1"), base("i2", { checkedIn: true })], "　"),
  },
  [STATES.blockedFirstInRoster]: {
    name: "欠席の山田が名簿で先にある",
    enters: [STATES.blockedFirstInRoster],
    build: built(
      [
        base("i1", { status: "declined" }),
        base("i2", { guestName: "山田 花子", checkedIn: true }),
        base("i3", { status: "pending" }),
        base("i4"),
      ],
      "山田",
    ),
  },
  [STATES.invalidatedDeclined]: {
    name: "無効化された欠席と未回答",
    enters: [STATES.invalidatedDeclined],
    build: built(
      [
        base("i1", { status: "declined", invalidated: true }),
        base("i2", { status: "pending", invalidated: true }),
      ],
      "山田",
    ),
  },
  [STATES.blockedWithDue]: {
    name: "無効化された出席に請求が残る",
    enters: [STATES.blockedWithDue],
    build: built([base("i1", { invalidated: true })], "山田"),
  },
  [STATES.unpaidHit]: {
    name: "一部受領の出席に未払いの印",
    enters: [STATES.unpaidHit],
    build: built([base("i1", { receipts: [400] })], "山田"),
  },
  [STATES.noName]: {
    name: "本人の名前が無い招待と同伴者",
    enters: [STATES.noName],
    build: built(
      [base("i1", { guestName: null, companions: [comp("x1", "花子")] })],
      "花子",
    ),
  },
  [STATES.partyCompanionGuestDeclined]: {
    name: "本人が懇親会に出ず、同伴者だけ参加の回答",
    enters: [STATES.partyCompanionGuestDeclined],
    build: built(
      [
        base("i1", {
          afterPartyAttendance: "declined",
          companions: [comp("x1", "花子", { afterPartyAttending: true })],
        }),
      ],
      "山田",
    ),
  },
  [STATES.partyDisabled]: {
    name: "懇親会の無い会に参加の回答が残る",
    enters: [STATES.partyDisabled],
    build: built([base("i1", { afterPartyAttendance: "attending" })], "山田", {
      afterPartyEnabled: false,
    }),
  },
  [STATES.overpaid]: {
    name: "請求 1000 円に 5000 円受領",
    enters: [STATES.overpaid],
    build: built([base("i1", { receipts: [5000] })], "山田"),
  },
  [STATES.filterChecked]: {
    name: "検索語で来場済みの本人と未来場の同伴者を絞る",
    enters: [STATES.filterChecked],
    build: built(
      [
        base("i1", {
          checkedIn: true,
          companions: [comp("x1", "山田 花子"), comp("x2", "太郎")],
        }),
      ],
      "山田",
    ),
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

const replaced = (
  trace: ReadonlyArray<Observation>,
  checkpoint: string,
  change: (value: unknown) => unknown,
) =>
  trace.map((o) =>
    o.checkpoint === checkpoint ? { ...o, value: change(o.value) } : o,
  );

const AUTHORITY_DECISION =
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: reception.ts のコメントを根拠に法則 R1〜R5 を採用";
const LIMITS =
  "正規化する空白は半角・全角の空白、タブ、改行。半角カナとひらがなはそろえない。名前の無い招待を「名前未登録」で検索しても当たらない。id は crypto.randomUUID の形（同伴者 id が guest や bulk、id に : を含むとキーが重なる）。招待 5 件、同伴者 2 人、受領 2 回、料金 0〜20000 円、受領 0〜30000 円";

const shared = { model, reached, driver };
const searchIds = (v: unknown) =>
  (v as ModelHit[] | undefined)?.map((h) => h.id);

// ============================================================
// 法則
// ============================================================

oracleProperty({
  ...shared,
  id: "reception-roster-R1-search-hits",
  law: {
    statement:
      "searchRoster が返すのは、空白（全角を含む）を除いて小文字にそろえた検索語が、本人名か同伴者名（同じくそろえる）に含まれる招待だけで、そろえた検索語が空なら何も返さない",
    authority: `src/lib/reception.ts searchRoster の JSDoc「本人名か同伴者名の部分一致。空の検索語は何も返さない」、normalize のコメント「空白（全角含む）を除き、小文字にそろえる」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/reception.ts#searchRoster"],
  histories: histories([
    STATES.blankFolded,
    STATES.caseFolded,
    STATES.companionOnly,
    STATES.blankQuery,
  ]),
  check: (_history, observations, expected) =>
    guarded(observations, "R1", () => {
      const observed = valueAt(observations, "search") as
        | (ModelHit & { same: boolean })[]
        | undefined;
      return (
        differs(
          "search",
          "R1",
          [...(searchIds(observed) ?? [])].sort(),
          [...(searchIds(expected.search) ?? [])].sort(),
        ) ??
        differs(
          "search",
          "R1",
          observed?.every((h) => h.same),
          true,
        )
      );
    }),
  calibrations: [
    {
      name: "全角空白の検索語で当たらない",
      law: "R1",
      history: { constructed: CONSTRUCTED[STATES.blankFolded].name },
      corrupt: (trace) => replaced(trace, "search", () => []),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "reception-roster-R2-search-order",
  law: {
    statement:
      "当たりは記録できる招待（出席で無効化なし）を先に、記録できない招待をあとに、それぞれ名簿の順で並べる。記録できない理由は 無効化 > 未回答 > 欠席 の順で 1 つ。来場数は来場済みの人数と本人＋同伴者の人数。未払いの印は記録できる招待で未受領額が 0 円より大きいときだけ",
    authority: `src/lib/reception.ts searchRoster の JSDoc「記録できる招待を先に、同じ組の中は元の並びを保つ」、rosterBlockCode の JSDoc「無効化は欠席より先に見る（無効化すると欠席になるため）」、SearchHit.unpaid のコメント「未払いがあるか（記録できる招待だけ）」、countArrived の JSDoc。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/lib/reception.ts#searchRoster",
    "src/lib/reception.ts#rosterBlockCode",
    "src/lib/reception.ts#countArrived",
  ],
  histories: histories([
    STATES.blockedFirstInRoster,
    STATES.invalidatedDeclined,
    STATES.blockedWithDue,
    STATES.unpaidHit,
  ]),
  check: (_history, observations, expected) =>
    guarded(observations, "R2", () =>
      differs(
        "search",
        "R2",
        (
          valueAt(observations, "search") as (ModelHit & { same: boolean })[]
        ).map(({ same: _same, ...hit }) => hit),
        expected.search,
      ),
    ),
  calibrations: [
    {
      name: "欠席の招待を名簿の順のまま先に出す",
      law: "R2",
      history: { constructed: CONSTRUCTED[STATES.blockedFirstInRoster].name },
      corrupt: (trace) =>
        replaced(trace, "search", (v) =>
          [...(v as ModelHit[])].sort((a, b) => a.id.localeCompare(b.id)),
        ),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "reception-roster-R3-group",
  law: {
    statement:
      "selectGroup は本人、同伴者の順に 1 人 1 行。本人の名前が無ければ「名前未登録」、懇親会は会に無ければ null、あれば本人は参加の回答どおり、同伴者は本人が参加で自分も参加のときだけ true。残り人数は未来場の人数、題は「名前 ほか n 名」（同伴者 0 人なら名前だけ）。お金は現在の料金と回答から出した請求額、受領あり、全額受領済み、未受領額",
    authority: `src/lib/reception.ts selectGroup のコメント「本人が懇親会に出ないとき、同伴者だけ出ることはない」、GroupPerson.afterParty のコメント「懇親会が無い会では null」、GroupView.remaining のコメント、groupTitle の JSDoc「「山田 太郎 ほか 2 名」」、selectGroupPayment の JSDoc「請求は保存値でなく現在の設定と回答から出す（サーバーと同じ calcBilling）」、GroupPayment.due のコメント「過受領は 0」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/lib/reception.ts#selectGroup",
    "src/lib/reception.ts#selectGroupPayment",
    "src/lib/reception.ts#groupTitle",
  ],
  histories: histories([
    STATES.noName,
    STATES.partyCompanionGuestDeclined,
    STATES.partyDisabled,
    STATES.overpaid,
    STATES.unpaidHit,
  ]),
  check: (_history, observations, expected) =>
    guarded(observations, "R3", () =>
      differs(
        "groups",
        "R3",
        (valueAt(observations, "groups") as (ObservedGroup | undefined)[]).map(
          (g) =>
            Array.isArray(g?.persons)
              ? { ...g, persons: withoutKeys(g.persons) }
              : g,
        ),
        expected.groups,
      ),
    ),
  calibrations: [
    {
      name: "本人が懇親会に出ないのに同伴者を懇親会に出す",
      law: "R3",
      history: {
        constructed: CONSTRUCTED[STATES.partyCompanionGuestDeclined].name,
      },
      corrupt: (trace) =>
        replaced(trace, "groups", (v) =>
          (v as ObservedGroup[]).map((g) => ({
            ...g,
            persons: g.persons.map((p, k) =>
              k === 0 ? p : { ...p, afterParty: true },
            ),
          })),
        ),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "reception-roster-R4-followup",
  law: {
    statement:
      "flattenAttendees は記録できる招待だけを名簿の順に本人、同伴者の順で 1 人 1 行にし、同伴者には本人の名前（無ければ「名前未登録」）を添える。filterAttendees はそろえた検索語が空なら未来場の人だけ、そうでなければ名前に検索語を含む人を来場済みも含めて元の順で返す",
    authority: `src/lib/reception.ts flattenAttendees の JSDoc「記録できる招待を本人と同伴者の 1 人 1 行に平らにする」、Attendee.companionOf のコメント「同伴者なら本人の名前」、filterAttendees の JSDoc「検索語が空なら未来場の人だけ、あれば記録済みも含めて名前で絞る」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/lib/reception.ts#flattenAttendees",
    "src/lib/reception.ts#filterAttendees",
    "src/lib/reception.ts#acceptsCheckIn",
  ],
  histories: histories([
    STATES.noName,
    STATES.filterChecked,
    STATES.blankQuery,
    STATES.invalidatedDeclined,
  ]),
  check: (_history, observations, expected) =>
    guarded(
      observations,
      "R4",
      () =>
        differs(
          "attendees",
          "R4",
          withoutKeys(valueAt(observations, "attendees") as ObservedAttendee[]),
          expected.attendees,
        ) ??
        differs(
          "filtered",
          "R4",
          withoutKeys(valueAt(observations, "filtered") as ObservedAttendee[]),
          expected.filtered,
        ),
    ),
  calibrations: [
    {
      name: "空白だけの検索語で来場済みの人も出す",
      law: "R4",
      history: { constructed: CONSTRUCTED[STATES.blankQuery].name },
      corrupt: (trace) => {
        const all = trace.find((o) => o.checkpoint === "attendees")?.value;
        return replaced(trace, "filtered", () => all);
      },
    },
  ],
});

oracleProperty({
  ...shared,
  id: "reception-roster-R5-keys",
  law: {
    statement:
      "同じ人（招待と、本人か同伴者 id）は selectGroup と flattenAttendees で同じキーになり、別の人のキーとも一括のキーとも重ならない",
    authority: `src/lib/reception.ts checkInKey の JSDoc「グループ表示と後追いの一覧で同じ値になるので、どちらから押しても同じ人の二重送信を止められる」、bulkCheckInKey の JSDoc「「残り n 名の来場を記録」（一括）の送信中キー」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/lib/reception.ts#checkInKey",
    "src/lib/reception.ts#bulkCheckInKey",
  ],
  histories: histories([STATES.noName, STATES.filterChecked]),
  check: (_history, observations) =>
    guarded(observations, "R5", () => {
      const groups = valueAt(observations, "groups") as ObservedGroup[];
      const attendees = valueAt(
        observations,
        "attendees",
      ) as ObservedAttendee[];
      const bulk = valueAt(observations, "bulk") as string[];
      const personKey = (invitationId: string, target: ModelTarget) =>
        `${invitationId}/${target.type === "guest" ? "" : target.id}`;
      const groupKeys = new Map<string, string>();
      for (const g of groups)
        for (const p of g.persons)
          groupKeys.set(personKey(g.invitationId, p.target), p.key);
      const keys = [...groupKeys.values(), ...bulk];
      return (
        differs(
          "attendees",
          "R5",
          attendees.map((a) => a.key),
          attendees.map((a) =>
            groupKeys.get(personKey(a.invitationId, a.target)),
          ),
        ) ?? differs("groups", "R5", new Set(keys).size, keys.length)
      );
    }),
  calibrations: [
    {
      name: "後追いの一覧で同伴者のキーを本人のキーにする",
      law: "R5",
      history: { constructed: CONSTRUCTED[STATES.filterChecked].name },
      corrupt: (trace) =>
        replaced(trace, "attendees", (v) =>
          (v as ObservedAttendee[]).map((a, _k, all) => ({
            ...a,
            key: all[0].key,
          })),
        ),
    },
  ],
});
