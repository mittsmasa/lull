/*
 * この oracle は、管理画面の招待一覧（M7）と詳細（M8）が招待をどう見せ、どう絞り込むかを
 * 保証する。見るのは invitation-admin.ts の 15 の公開関数の戻り値: 見られる範囲、URL の
 * クエリの読み書き、一覧・件数・発行者の選択肢、削除・無効化・代理変更ができるか、
 * お金の印、出欠、名前、発表会全体の集計の 1 行。
 *
 * ```ts
 * canViewInvitation({ id: "m1", role: "admin" }, { memberId: "m2" }) // → false：知らない役割は出演者と同じ
 * parseInvitationQuery({ filter: ["refund", "all"], issuer: " m2 " }) // → { filter: "refund", issuer: "m2", q: "" }
 * parseInvitationQuery(new URLSearchParams(invitationQueryString(q))) // → q（既定値は文字列に出ない）
 * filterInvitations(rows, { filter: "unpaid", issuer: "m1", q: "山田" }, fees)
 *   // → 3 条件をすべて満たす行だけ、作成の新しい順（同時刻は入力順）
 * canDeleteInvitation({ invalidatedAt: 0, status: "declined", paidAmount: 0 }, "published")
 *   // → true。このとき selectAttendance も "invalid"
 * canInvalidate({ invalidatedAt: null }, "finished") // → false：終了後は無効にできない
 * canProxyChange({ invalidatedAt: null, status: "pending" }, "published") // → false：回答を待つ
 * ```
 *
 * 間違えやすいのは「無効化済み」の判定。無効化は invalidatedAt に時刻を入れて表すので、
 * 無効化済みかどうかは null かどうかで決まる。値の真偽で判定すると、0 や NaN の招待は
 * 一覧で「欠席」のまま出るのに、削除ボタンは出る。出欠（L11）と削除（L9）が同じ判定を
 * 使うことを、invalidatedAt が 0・-0・NaN の招待で確かめる。
 *
 * 無効化（L14）と代理変更（L15）は、サーバーの action を通すだけでは守れない。action は
 * 先に段階を確かめて断るので、画面のボタンの条件から段階が抜けても、action の結果は
 * 変わらない。終了した発表会にボタンが出て、押すと必ず断られる。ここでは関数を直に呼ぶ。
 *
 * 動く部品は 3 つある。招待 1 件の「段階」（出欠 4 種と、お金の印 3 種）。「発行者キー」
 * （memberId、削除されたメンバーの招待は removed にまとめる）。検索の「畳み込み」
 * （全角・半角、大文字・小文字、空白の違いを無視する）。一覧・件数・発行者の選択肢は
 * この 3 つから読む。
 *
 * 法則は 15 ある。
 * L1：招待を見られるのは、役割が organizer か、memberId が自分の id のときだけ。
 *     知らない役割は出演者と同じ狭い側。
 * L2：URL の filter は先頭の値が 6 種のどれかと完全一致なら採り、ほかは all。issuer は
 *     先頭を trim して空なら null。q は先頭を trim、無ければ空。
 * L3：L2 が出せるクエリは、invitationQueryString で文字列にして読み直すと同じクエリに
 *     戻る。既定値（all・null・空）の項目は文字列に出ず、ほかの項目は 1 回ずつ出る。
 * L4：効かせるクエリの issuer は、主催者で、かつ手元の行の発行者キーに一致するときだけ
 *     残る。filter と q は誰にでも効く。
 * L5：一覧は、発行者・段階・検索の 3 条件をすべて満たす行を、作成の新しい順に返す。
 *     作成日時が同じ行は入力の順を保つ。段階は、未回答・出席・欠席が出欠（無効は外れる）、
 *     未払い・返金待ちがお金の印。
 * L6：検索語を畳み込んだものが、宛名・メール・同伴者名のどれかを畳み込んだものに含まれれば
 *     一致。畳み込むと空になる検索語は全件に一致する。
 * L7：各チップの件数は、同じ発行者で検索なしの一覧の件数に等しい。
 * L8：発行者の選択肢は発行者キーごとに 1 つで、件数はその行数。ラベルはそのキーで最初に
 *     出た行の表示名、削除済みは「削除済みのメンバー」。件数の多い順、同数はラベル順、
 *     削除済みは最後。
 * L9：削除できるのは、無効化済みで、発表会が終わっておらず、返金待ちでない招待だけ。
 * L10：お金の印は、出席で不足なら未払い（残額 = 請求 − 受領）、出席で請求 > 0 かつ足りて
 *     いれば支払い済み、未出席で受領 > 0 なら返金待ち、ほかは無し。請求の内訳は payment
 *     の法則と一致する。
 * L11：無効化済みの招待の出欠は「無効」、ほかは status。
 * L12：名前は宛名（無ければ「（宛名なし）」）。宛名の印は宛名があって未回答のとき。
 *     「ほか n 名」は出席で同伴者がいるとき。
 * L13：集計の 1 行は「出席 a 名 / s 席（残り r 席）」か「出席 a 名（座席は無制限）」に
 *     未回答・欠席の組数を続けたもの。r は席 − 出席で、超過しても 0 で止まる。
 * L14：無効にできるのは、発表会が公開中か開催中で、招待がまだ無効化されていないとき
 *     だけ。回答（未回答・出席・欠席）と受領の有無では変わらない。
 * L15：出欠を代理で変えられるのは、無効にできる招待（L14）のうち回答済み（出席か欠席）
 *     のものだけ。
 * 法則が破れると、出演者がほかの出演者の招待を見る、ホームの ?filter=refund が効かない、
 * チップの件数と一覧の行数が食い違う、返金待ちの招待を消して受領の記録を失う、
 * 終了した発表会に無効化のボタンが出る、といったことが起きる。
 *
 * 履歴は、料金設定、招待 6 件まで、見ている人（3 人 × 5 つの役割）、URL の値、一覧に
 * 渡すクエリ、発表会の段階、集計の数を並べたもの。resolve は要件どおり、無効化された
 * 出席を欠席にし、出席でない招待の同伴者を消す。検索語の半分ほどは、行の宛名・メール・
 * 同伴者名から切り出して、全角・大文字・空白で変形したもの。モデル
 * （invitation-admin.oracle.model.ts）は法則の文から期待値を出す。Driver は本番の 15 関数を
 * 行の複製で呼び、戻り値をそのまま観測する。Check は法則ごとに、該当する観測をモデルと
 * 比べる。
 *
 * 限界：検索の文字は履歴の文字表（英数、全角英数、ひらがな、カタカナと一部の半角カナ、
 * 漢字、空白 5 種）に限る。ひらがなとカタカナは同じとみなさない。無効化済みで出席の招待は
 * 要件上生まれないので作らない。発行者で件数とラベルの両方が同じ選択肢どうしの順は
 * 決めていない（どの順でも受け入れる）。代理変更の役割の条件（主催者だけ）は呼び出し側が
 * 見るので、ここでは見ない。表示用のラベル表（attendanceLabels など）は見ない。
 */
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type { ConstructedHistory, Observation } from "@tanstack/oracles";
import fc from "fast-check";
import type { EventStatus, MemberRole } from "../../src/db/schema";
import {
  canDeleteInvitation,
  canInvalidate,
  canProxyChange,
  canViewInvitation,
  countInvitationFilters,
  filterInvitations,
  formatEventWideSummary,
  invitationQueryString,
  matchesInvitationKeyword,
  parseInvitationQuery,
  selectAttendance,
  selectInvitationMoney,
  selectInvitationName,
  selectInvitationQuery,
  selectIssuerOptions,
} from "../../src/lib/invitation-admin";
import {
  type AdminExpectation,
  type AdminPlan,
  expectedAdmin,
  FILTERS,
  fold,
  type ModelFilter,
  type ModelIssuer,
  type ModelQuery,
  type ModelRaw,
  type ModelReceipt,
  type ModelRow,
  parseRaw,
  REMOVED,
  selectQuery,
} from "./invitation-admin.oracle.model";

// ============================================================
// 履歴の文法
// ============================================================

const NAMES = [
  "山田 太郎",
  "ﾔﾏﾀﾞ　Taro",
  "ＨＡＮＡ子",
  "井上 ゆか",
  "おばあちゃん",
  "タナカ",
  "パン屋",
  "Bob Smith",
] as const;
const EMAILS = [
  "TARO@Example.com",
  "hana@example.jp",
  "ｙａｍａｄａ＠ｍａｉｌ.com",
] as const;
const DISPLAY_NAMES = [
  "佐藤 花子",
  "高橋 健",
  "alice",
  "Bob",
  "あおき",
] as const;
const AMOUNTS = [0, 500, 1000, 3000, 6000] as const;
const FREE_KEYWORDS = [
  "",
  "  ",
  "　",
  "x",
  "やまだ",
  "ヤマダtaro",
  "hana 子",
  "hana\t子",
  "taro@example",
  "山田",
  "ﾊﾟﾝ",
  "zz",
] as const;

type RowSpec = {
  memberId: string | null;
  inviterDisplayName: string;
  guestName: string | null;
  guestEmail: string | null;
  status: ModelRow["status"];
  invalidatedAt: number | null;
  respondedAt: number | null;
  companionNames: string[];
  afterPartyAttendance: ModelRow["afterPartyAttendance"];
  afterPartyCompanionCount: number;
  receipts: ReceiptSpec[];
  createdAt: number;
};

type ReceiptSpec = { amount: number; method: ModelReceipt["method"] };

type KeywordSpec = {
  /** true なら行の値から切り出す。false か行が無ければ free を使う */
  pick: boolean;
  row: number;
  field: number;
  start: number;
  length: number;
  upper: boolean;
  wide: boolean;
  /** 2 文字目の前に挟む空白。null なら挟まない */
  gap: string | null;
  free: string;
};

type History = {
  fees: AdminPlan["fees"];
  rows: RowSpec[];
  viewer: { member: string; role: string };
  raw: ModelRaw;
  list: { filter: ModelFilter; issuer: string | null; keyword: KeywordSpec };
  eventStatus: AdminPlan["eventStatus"];
  summary: AdminPlan["summary"];
};

const feeArb = fc.constantFrom(0, 500, 1000, 3000);
const rowSpecArb: fc.Arbitrary<RowSpec> = fc.record({
  memberId: fc.constantFrom("m1", "m2", "m3", null),
  inviterDisplayName: fc.constantFrom(...DISPLAY_NAMES),
  guestName: fc.constantFrom(null, "", ...NAMES),
  guestEmail: fc.constantFrom(null, ...EMAILS),
  status: fc.constantFrom("pending", "accepted", "declined"),
  // 0・-0・NaN は「null でないが偽」の時刻。無効化の判定がそろっているかを見る
  invalidatedAt: fc.oneof(
    { arbitrary: fc.constant(null), weight: 3 },
    { arbitrary: fc.constantFrom(0, -0, Number.NaN, 5, 1700000000), weight: 2 },
  ),
  respondedAt: fc.constantFrom(null, 1, 9),
  companionNames: fc.array(fc.constantFrom(...NAMES), { maxLength: 3 }),
  afterPartyAttendance: fc.constantFrom("attending", "declined", null),
  afterPartyCompanionCount: fc.integer({ min: 0, max: 3 }),
  receipts: fc.array(
    fc.record({
      amount: fc.constantFrom(...AMOUNTS),
      method: fc.constantFrom("stripe", "cash", "electronic", "manual"),
    }),
    { maxLength: 3 },
  ),
  // 0〜5 に絞って、作成日時が同じ行を出やすくする
  createdAt: fc.integer({ min: 0, max: 5 }),
});

const rawFilterArb = fc.oneof(
  fc.constantFrom(
    ...FILTERS,
    "bogus",
    "REFUND",
    " refund",
    "toString",
    "constructor",
    "",
  ),
  fc.string({ maxLength: 6 }),
);
const rawIssuerArb = fc.oneof(
  fc.constantFrom("m1", "m2", " m2 ", "removed", "  ", "", "gone"),
  fc.string({ maxLength: 6 }),
);
const rawQArb = fc.oneof(
  fc.constantFrom("", "  山田 ", "taro", "a&b=c", "+%", " x ", "ＴＡＲＯ"),
  fc.string({ maxLength: 6 }),
);
/** URL の 1 項目: 無い、1 つ、同じ名前が複数（配列） */
const rawValueArb = (arb: fc.Arbitrary<string>) =>
  fc.oneof(
    fc.constant(undefined),
    arb,
    fc.array(arb, { minLength: 1, maxLength: 2 }),
  );

const keywordArb: fc.Arbitrary<KeywordSpec> = fc.record({
  pick: fc.boolean(),
  row: fc.nat({ max: 5 }),
  field: fc.nat({ max: 4 }),
  start: fc.nat({ max: 6 }),
  length: fc.integer({ min: 1, max: 4 }),
  upper: fc.boolean(),
  wide: fc.boolean(),
  gap: fc.constantFrom(null, " ", "\t", "\u3000"),
  free: fc.constantFrom(...FREE_KEYWORDS),
});

const historyArb: fc.Arbitrary<History> = fc.record({
  fees: fc.record({
    attendanceFee: feeArb,
    afterPartyEnabled: fc.boolean(),
    afterPartyFee: feeArb,
  }),
  rows: fc.array(rowSpecArb, { maxLength: 6 }),
  viewer: fc.record({
    member: fc.constantFrom("m1", "m2", "m3"),
    role: fc.constantFrom("organizer", "performer", "admin", "", "Organizer"),
  }),
  raw: fc.record({
    filter: rawValueArb(rawFilterArb),
    issuer: rawValueArb(rawIssuerArb),
    q: rawValueArb(rawQArb),
  }),
  list: fc.record({
    filter: fc.constantFrom(...FILTERS),
    issuer: fc.constantFrom(null, "m1", "m2", "m3", REMOVED, "gone"),
    keyword: keywordArb,
  }),
  eventStatus: fc.constantFrom("draft", "published", "ongoing", "finished"),
  summary: fc.record({
    attendees: fc.integer({ min: 0, max: 60 }),
    totalSeats: fc.oneof(fc.constant(null), fc.integer({ min: 0, max: 50 })),
    pendingGroups: fc.integer({ min: 0, max: 9 }),
    declinedGroups: fc.integer({ min: 0, max: 9 }),
  }),
});

// 検索語の変形（履歴の文法。モデルではない）。全角にするのは ASCII と、半角の表がある
// カタカナだけ。半角カナの表はモデルの畳み込みの表と同じ文字を持つ
const WIDE_KANA: Record<string, string> = {
  ダ: "ﾀﾞ",
  ガ: "ｶﾞ",
  パ: "ﾊﾟ",
  ヤ: "ﾔ",
  マ: "ﾏ",
  タ: "ﾀ",
  ナ: "ﾅ",
  カ: "ｶ",
  ハ: "ﾊ",
  コ: "ｺ",
  ン: "ﾝ",
};
function reshape(piece: string, spec: KeywordSpec): string {
  let out = Array.from(piece);
  if (spec.upper)
    out = out.map((ch) => (/[a-z]/.test(ch) ? ch.toUpperCase() : ch));
  if (spec.wide)
    out = out.map((ch) => {
      const code = ch.charCodeAt(0);
      if (code >= 0x21 && code <= 0x7e)
        return String.fromCharCode(code + 0xfee0);
      return WIDE_KANA[ch] ?? ch;
    });
  if (spec.gap !== null && out.length > 1) out.splice(1, 0, spec.gap);
  return out.join("");
}

function keywordOf(spec: KeywordSpec, rows: ReadonlyArray<ModelRow>): string {
  if (!spec.pick || rows.length === 0) return spec.free;
  const row = rows[spec.row % rows.length];
  const fields = [row.guestName, row.guestEmail, ...row.companionNames].filter(
    (value): value is string => value !== null && value !== "",
  );
  if (fields.length === 0) return spec.free;
  const chars = Array.from(fields[spec.field % fields.length]);
  const start = spec.start % chars.length;
  return reshape(chars.slice(start, start + spec.length).join(""), spec);
}

/**
 * 行を要件どおりに整える。無効化された出席は欠席になり（requirements.md「accepted の招待を
 * 無効化した場合、ステータスは declined に変更され、同伴者データも削除される」）、出席で
 * ない招待は同伴者を持たない。受領の合計が paidAmount
 */
function toRow(spec: RowSpec, index: number): ModelRow {
  const status =
    spec.invalidatedAt !== null && spec.status === "accepted"
      ? "declined"
      : spec.status;
  const companionNames = status === "accepted" ? spec.companionNames : [];
  return {
    id: `i${index}`,
    guestName: spec.guestName,
    guestEmail: spec.guestEmail,
    status,
    invalidatedAt: spec.invalidatedAt,
    respondedAt: spec.respondedAt,
    memberId: spec.memberId,
    inviterDisplayName: spec.inviterDisplayName,
    companionCount: companionNames.length,
    companionNames,
    afterPartyAttendance: spec.afterPartyAttendance,
    afterPartyCompanionCount: Math.min(
      spec.afterPartyCompanionCount,
      companionNames.length,
    ),
    paidAmount: spec.receipts.reduce((sum, receipt) => sum + receipt.amount, 0),
    receipts: spec.receipts.map((receipt, k) => ({
      id: `r${index}-${k}`,
      amount: receipt.amount,
      method: receipt.method,
      receivedAt: k,
      checkoutSessionId:
        receipt.method === "stripe" ? `cs_r${index}-${k}` : null,
    })),
    createdAt: spec.createdAt,
  };
}

function resolve(history: History): AdminPlan {
  const rows = history.rows.map(toRow);
  const viewer = { id: history.viewer.member, role: history.viewer.role };
  const raw = history.raw;
  return {
    fees: history.fees,
    rows,
    viewer,
    raw,
    // L3 の対象は読み方が出せるクエリ。URL の値を法則どおりに読んだ 2 つを使う
    stringified: [parseRaw(raw), selectQuery({ raw, viewer, rows })],
    listQuery: {
      filter: history.list.filter,
      issuer: history.list.issuer,
      q: keywordOf(history.list.keyword, rows),
    },
    eventStatus: history.eventStatus,
    summary: history.summary,
  };
}

// ============================================================
// Driver
// ============================================================

/** 本番の 15 関数を行の複製で呼び、戻り値をそのまま記録する。例外は error:<checkpoint> に記録する */
function driver(
  plan: AdminPlan,
  observe: (checkpoint: string, value: unknown) => void,
): void {
  const rows = () => structuredClone(plan.rows);
  const call = (checkpoint: string, run: () => unknown) => {
    try {
      observe(checkpoint, run());
    } catch (error) {
      observe(
        `error:${checkpoint}`,
        error instanceof Error ? error.message : String(error),
      );
    }
  };
  const member = { id: plan.viewer.id, role: plan.viewer.role as MemberRole };
  const raw = structuredClone(plan.raw);
  call("view", () => rows().map((row) => canViewInvitation(member, row)));
  call("parsed", () => parseInvitationQuery(structuredClone(raw)));
  call("selected", () =>
    selectInvitationQuery(structuredClone(raw), {
      role: member.role,
      rows: rows(),
    }),
  );
  // 本番で文字列にし、本番で読み直す
  call("qs", () =>
    plan.stringified.map((query) => {
      const text = invitationQueryString({ ...query });
      const params = new URLSearchParams(text);
      return {
        text,
        back: parseInvitationQuery(Object.fromEntries(params)),
      };
    }),
  );
  const query = { ...plan.listQuery };
  call("list", () =>
    filterInvitations(rows(), query, plan.fees).map((row) => row.id),
  );
  call("keyword", () =>
    rows().map((row) => matchesInvitationKeyword(row, query.q)),
  );
  call("counts", () => countInvitationFilters(rows(), query.issuer, plan.fees));
  call("issuers", () => selectIssuerOptions(rows()));
  call("deletable", () =>
    rows().map((row) =>
      canDeleteInvitation(row, plan.eventStatus as EventStatus),
    ),
  );
  call("invalidatable", () =>
    rows().map((row) => canInvalidate(row, plan.eventStatus as EventStatus)),
  );
  call("proxyable", () =>
    rows().map((row) => canProxyChange(row, plan.eventStatus as EventStatus)),
  );
  call("money", () =>
    rows().map((row) => selectInvitationMoney(row, plan.fees)),
  );
  call("attendance", () => rows().map((row) => selectAttendance(row)));
  call("names", () => rows().map((row) => selectInvitationName(row)));
  call("summary", () => formatEventWideSummary({ ...plan.summary }));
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

/** 本番が例外を投げたら、どの法則でも違反にする。ほかは compare に任せる */
function judge(
  observations: ReadonlyArray<Observation>,
  law: string,
  compare: () => ReturnType<typeof differs>,
) {
  const error = observations.find((o) => o.checkpoint.startsWith("error:"));
  if (error)
    return violation(
      error.checkpoint,
      `本番が例外を投げた: ${JSON.stringify(error.value)}`,
      law,
    );
  return compare() ?? pass;
}

/** 同じ checkpoint をモデルの値と比べる */
const same =
  (
    checkpoint: string,
    law: string,
    pickExpected: (e: AdminExpectation) => unknown,
  ) =>
  (
    _plan: AdminPlan,
    observations: ReadonlyArray<Observation>,
    expected: AdminExpectation,
  ) =>
    judge(observations, law, () =>
      differs(
        checkpoint,
        law,
        valueAt(observations, checkpoint),
        pickExpected(expected),
      ),
    );

/** 既定値でない項目の名前（L3 で文字列に出るべき名前） */
function shownKeys(query: ModelQuery): string[] {
  const keys: string[] = [];
  if (query.filter !== "all") keys.push("filter");
  if (query.issuer !== null) keys.push("issuer");
  if (query.q !== "") keys.push("q");
  return keys;
}

/**
 * L8 の比較用に、件数とラベルが両方同じ選択肢の並びをキー順にそろえる。
 * 法則はその順を決めていないので、どの順でも受け入れる
 */
function canonicalIssuers(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  const list = value as ModelIssuer[];
  const out: ModelIssuer[] = [];
  let i = 0;
  while (i < list.length) {
    let j = i + 1;
    while (
      j < list.length &&
      list[j].key !== REMOVED &&
      list[i].key !== REMOVED &&
      list[j].count === list[i].count &&
      list[j].label === list[i].label
    )
      j++;
    out.push(
      ...list
        .slice(i, j)
        .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)),
    );
    i = j;
  }
  return out;
}

// ============================================================
// Reach
// ============================================================

const STATES = {
  organizerAll: "主催者がほかの人と削除済みの招待を見る",
  unknownRole: "知らない役割が自分とほかの人の招待を見る",
  rawArray: "URL の項目が複数の値を持つ",
  rawUnknown: "URL の filter が 6 種のどれでもない",
  issuerPadded: "URL の issuer に前後の空白",
  encoded: "クエリ文字列に符号化の要る値",
  issuerKnown: "主催者が手元にある発行者で絞る",
  removedIssuer: "削除済みのまとまりで絞る",
  issuerUnknown: "主催者が手元に無い発行者を指す",
  nonOrganizerIssuer: "主催者でない人が手元にある発行者を指す",
  tie: "一覧に作成日時が同じ行が並ぶ",
  layered: "3 条件を重ねて一部の行だけ残る",
  kwFolded: "畳み込んではじめて一致する検索",
  kwCompanion: "同伴者名だけに一致する検索",
  kwEmail: "メールだけに一致する検索",
  kwSpace: "空白を含む検索語で一致",
  kwTab: "タブを含む検索語で一致",
  kwEmpty: "畳み込むと空になる検索語",
  countsIssuer: "発行者で絞った件数",
  labelDiffers: "同じ発行者で表示名が違う",
  removedGroup: "削除済みとほかの発行者が並ぶ",
  countTie: "件数が同じ発行者が並ぶ",
  falsyInvalidated: "無効化日時が 0・-0・NaN",
  deletable: "削除できる招待",
  refundBlocked: "返金待ちで削除できない無効化済みの招待",
  finishedInvalidated: "終了した発表会の無効化済みの招待",
  openPending: "公開中の未回答の有効な招待",
  openAnswered: "公開中の出席と欠席の有効な招待",
  openPaid: "公開中の受領のある有効な招待",
  openInvalidated: "公開中の無効化済みの回答済みの招待",
  ongoingActive: "開催中の回答済みの有効な招待",
  draftActive: "下書きの回答済みの有効な招待",
  finishedActive: "終了した発表会の回答済みの有効な招待",
  unpaid: "未払いの印",
  paid: "支払い済みの印",
  free: "請求 0 円の出席",
  refund: "返金待ちの印",
  noName: "宛名なし",
  addressLabel: "回答前の宛名",
  companions: "出席の同伴者",
  overCapacity: "出席が席数を超える",
  exactFull: "出席が席数ちょうど",
  unlimited: "座席が無制限",
} as const;
type StateName = (typeof STATES)[keyof typeof STATES];

const firstRaw = (value: ModelRaw[keyof ModelRaw]) =>
  Array.isArray(value) ? value[0] : value;
const literalHit = (row: ModelRow, q: string) =>
  [row.guestName, row.guestEmail, ...row.companionNames].some(
    (value) => value !== null && value.includes(q),
  );
const foldHit = (value: string | null, q: string) =>
  value !== null && fold(value).includes(fold(q));

/** 計画とモデルの期待値から、履歴が入った状態を数える */
function reached(
  plan: AdminPlan,
  _trace: ReadonlyArray<Observation>,
  expected: AdminExpectation,
): Iterable<string> {
  const states = new Set<StateName>();
  const { rows, viewer, raw, listQuery } = plan;
  const organizer = viewer.role === "organizer";
  if (organizer && rows.some((r) => r.memberId !== viewer.id))
    states.add(STATES.organizerAll);
  if (
    viewer.role !== "organizer" &&
    viewer.role !== "performer" &&
    rows.some((r) => r.memberId === viewer.id) &&
    rows.some((r) => r.memberId !== viewer.id)
  )
    states.add(STATES.unknownRole);
  if (Object.values(raw).some((v) => Array.isArray(v) && v.length > 1))
    states.add(STATES.rawArray);
  const rawFilter = firstRaw(raw.filter);
  if (
    rawFilter !== undefined &&
    rawFilter !== "" &&
    !FILTERS.some((f) => f === rawFilter)
  )
    states.add(STATES.rawUnknown);
  const rawIssuer = firstRaw(raw.issuer);
  if (
    rawIssuer !== undefined &&
    rawIssuer.trim() !== "" &&
    rawIssuer !== rawIssuer.trim()
  )
    states.add(STATES.issuerPadded);
  const parsed = expected.parsed;
  if (
    parsed.filter !== "all" &&
    parsed.issuer !== null &&
    /[&=+% ]/.test(parsed.q)
  )
    states.add(STATES.encoded);
  if (organizer && expected.selected.issuer !== null)
    states.add(STATES.issuerKnown);
  if (expected.selected.issuer === REMOVED) states.add(STATES.removedIssuer);
  if (organizer && parsed.issuer !== null && expected.selected.issuer === null)
    states.add(STATES.issuerUnknown);
  if (
    !organizer &&
    parsed.issuer !== null &&
    rows.some((r) => (r.memberId ?? REMOVED) === parsed.issuer)
  )
    states.add(STATES.nonOrganizerIssuer);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const listed = expected.list.map((id) => byId.get(id));
  if (listed.some((r, i) => i > 0 && r?.createdAt === listed[i - 1]?.createdAt))
    states.add(STATES.tie);
  if (
    listQuery.issuer !== null &&
    listQuery.filter !== "all" &&
    fold(listQuery.q) !== "" &&
    listed.length > 0 &&
    listed.length < rows.length
  )
    states.add(STATES.layered);
  const q = listQuery.q;
  if (fold(q) !== "") {
    rows.forEach((row, i) => {
      if (!expected.keyword[i]) return;
      if (!literalHit(row, q)) states.add(STATES.kwFolded);
      const byName = foldHit(row.guestName, q);
      const byEmail = foldHit(row.guestEmail, q);
      if (!byName && !byEmail) states.add(STATES.kwCompanion);
      if (!byName && byEmail && !row.companionNames.some((n) => foldHit(n, q)))
        states.add(STATES.kwEmail);
      if (/\s/.test(q)) states.add(STATES.kwSpace);
      if (q.includes("\t")) states.add(STATES.kwTab);
    });
  } else if (q !== "") states.add(STATES.kwEmpty);
  if (
    listQuery.issuer !== null &&
    rows.some((r) => (r.memberId ?? REMOVED) !== listQuery.issuer)
  )
    states.add(STATES.countsIssuer);
  const names = new Map<string, Set<string>>();
  for (const row of rows) {
    if (row.memberId === null) continue;
    const set = names.get(row.memberId) ?? new Set<string>();
    set.add(row.inviterDisplayName);
    names.set(row.memberId, set);
  }
  if ([...names.values()].some((set) => set.size > 1))
    states.add(STATES.labelDiffers);
  if (
    rows.some((r) => r.memberId === null) &&
    rows.some((r) => r.memberId !== null)
  )
    states.add(STATES.removedGroup);
  const counted = expected.issuers.filter((o) => o.key !== REMOVED);
  if (counted.some((o, i) => i > 0 && o.count === counted[i - 1].count))
    states.add(STATES.countTie);
  rows.forEach((row, i) => {
    const invalidated = row.invalidatedAt !== null;
    if (invalidated && !row.invalidatedAt) states.add(STATES.falsyInvalidated);
    if (expected.deletable[i]) states.add(STATES.deletable);
    if (invalidated && row.paidAmount > 0 && plan.eventStatus !== "finished")
      states.add(STATES.refundBlocked);
    if (invalidated && row.paidAmount === 0 && plan.eventStatus === "finished")
      states.add(STATES.finishedInvalidated);
    const answered = row.status !== "pending";
    if (plan.eventStatus === "published") {
      if (invalidated) {
        if (answered) states.add(STATES.openInvalidated);
      } else {
        if (!answered) states.add(STATES.openPending);
        if (row.paidAmount > 0) states.add(STATES.openPaid);
      }
    } else if (!invalidated && answered) {
      states.add(
        {
          draft: STATES.draftActive,
          ongoing: STATES.ongoingActive,
          finished: STATES.finishedActive,
        }[plan.eventStatus],
      );
    }
    const money = expected.money[i];
    if (money.mark === "unpaid") states.add(STATES.unpaid);
    if (money.mark === "paid") states.add(STATES.paid);
    if (money.mark === "refund") states.add(STATES.refund);
    if (row.status === "accepted" && money.billingTotal === 0)
      states.add(STATES.free);
    if (row.guestName === null) states.add(STATES.noName);
    if (expected.names[i].isAddressLabel) states.add(STATES.addressLabel);
    if (expected.names[i].companions !== null) states.add(STATES.companions);
  });
  if (
    plan.eventStatus === "published" &&
    (["accepted", "declined"] as const).every((status) =>
      rows.some((r) => r.status === status && r.invalidatedAt === null),
    )
  )
    states.add(STATES.openAnswered);
  const { attendees, totalSeats } = plan.summary;
  if (totalSeats === null) states.add(STATES.unlimited);
  else if (attendees > totalSeats) states.add(STATES.overCapacity);
  else if (attendees === totalSeats) states.add(STATES.exactFull);
  return states;
}

// ============================================================
// 状態に入る構成済み履歴
// ============================================================

/** 文法が作れる既定の行。テストごとに関係する値だけを上書きする */
const row = (overrides: Partial<RowSpec> = {}): RowSpec => ({
  memberId: "m1",
  inviterDisplayName: "佐藤 花子",
  guestName: null,
  guestEmail: null,
  status: "pending",
  invalidatedAt: null,
  respondedAt: null,
  companionNames: [],
  afterPartyAttendance: null,
  afterPartyCompanionCount: 0,
  receipts: [],
  createdAt: 0,
  ...overrides,
});

/** 行の値から切り出さず、free をそのまま検索語にする */
const freeKeyword = (g: History, free: string): KeywordSpec => ({
  ...g.list.keyword,
  pick: false,
  free,
});

/** 有効な招待を、未回答・出席・欠席・受領のある未回答・受領のある出席の順に並べる */
const activeRows: RowSpec[] = [
  row(),
  row({ status: "accepted" }),
  row({ status: "declined" }),
  row({ receipts: [{ amount: 1000, method: "manual" }] }),
  row({ status: "accepted", receipts: [{ amount: 1000, method: "cash" }] }),
];

const noRaw: ModelRaw = { filter: undefined, issuer: undefined, q: undefined };

const C = {
  organizer: {
    name: "主催者が他人と削除済みの招待を見て削除済みで絞る",
    enters: [
      STATES.organizerAll,
      STATES.issuerKnown,
      STATES.removedIssuer,
      STATES.removedGroup,
    ],
    build: (g: History): History => ({
      ...g,
      viewer: { member: "m3", role: "organizer" },
      rows: [row(), row({ memberId: "m2" }), row({ memberId: null })],
      raw: { ...noRaw, issuer: "removed" },
    }),
  },
  unknownRole: {
    name: "知らない役割 Organizer が発行者 m2 を指す",
    enters: [STATES.unknownRole, STATES.nonOrganizerIssuer],
    build: (g: History): History => ({
      ...g,
      viewer: { member: "m1", role: "Organizer" },
      rows: [row(), row({ memberId: "m2" })],
      raw: { ...noRaw, issuer: "m2" },
    }),
  },
  rawEdges: {
    name: "URL に複数の filter、空白付きの issuer、符号化の要る q",
    enters: [
      STATES.rawArray,
      STATES.issuerPadded,
      STATES.encoded,
      STATES.issuerKnown,
    ],
    build: (g: History): History => ({
      ...g,
      viewer: { member: "m1", role: "organizer" },
      rows: [row({ memberId: "m2" })],
      raw: { filter: ["refund", "all"], issuer: " m2 ", q: "a&b=c" },
    }),
  },
  rawUnknown: {
    name: "URL の filter が REFUND で issuer が手元に無い",
    enters: [STATES.rawUnknown, STATES.issuerUnknown],
    build: (g: History): History => ({
      ...g,
      viewer: { member: "m1", role: "organizer" },
      rows: [row()],
      raw: { ...noRaw, filter: "REFUND", issuer: "gone" },
    }),
  },
  tie: {
    name: "作成日時 3 の行が 2 つと 4 の行",
    enters: [STATES.tie],
    build: (g: History): History => ({
      ...g,
      rows: [
        row({ createdAt: 3 }),
        row({ createdAt: 3, memberId: "m2" }),
        row({ createdAt: 4 }),
      ],
      list: { filter: "all", issuer: null, keyword: freeKeyword(g, "") },
    }),
  },
  layered: {
    name: "未払い・発行者 m1・山田 を重ねる",
    enters: [STATES.layered, STATES.countsIssuer, STATES.unpaid],
    build: (g: History): History => ({
      ...g,
      fees: { attendanceFee: 1000, afterPartyEnabled: false, afterPartyFee: 0 },
      rows: [
        row({ status: "accepted", guestName: "山田 太郎", createdAt: 1 }),
        row({ status: "accepted", guestName: "井上 ゆか", createdAt: 2 }),
        row({ status: "accepted", guestName: "山田 太郎", memberId: "m2" }),
        row({ status: "declined", guestName: "山田 太郎", createdAt: 3 }),
      ],
      list: { filter: "unpaid", issuer: "m1", keyword: freeKeyword(g, "山田") },
    }),
  },
  kwFold: {
    name: "半角カナと全角空白の宛名を ヤマダtaro で探す",
    enters: [STATES.kwFolded],
    build: (g: History): History => ({
      ...g,
      rows: [row({ guestName: "ﾔﾏﾀﾞ　Taro" }), row({ guestName: "タナカ" })],
      list: { ...g.list, keyword: freeKeyword(g, "ヤマダtaro") },
    }),
  },
  kwCompanion: {
    name: "全角の同伴者名を hana 子 で探す",
    enters: [STATES.kwCompanion, STATES.kwSpace, STATES.kwFolded],
    build: (g: History): History => ({
      ...g,
      rows: [
        row({
          status: "accepted",
          guestName: "おばあちゃん",
          companionNames: ["ＨＡＮＡ子"],
        }),
      ],
      list: { ...g.list, keyword: freeKeyword(g, "hana 子") },
    }),
  },
  kwTab: {
    name: "全角の同伴者名を hana<タブ>子 で探す",
    enters: [STATES.kwTab, STATES.kwCompanion],
    build: (g: History): History => ({
      ...g,
      rows: [
        row({
          status: "accepted",
          guestName: "おばあちゃん",
          companionNames: ["ＨＡＮＡ子"],
        }),
      ],
      list: { ...g.list, keyword: freeKeyword(g, "hana\t子") },
    }),
  },
  kwEmail: {
    name: "大文字のメールを taro@example で探す",
    enters: [STATES.kwEmail],
    build: (g: History): History => ({
      ...g,
      rows: [row({ guestName: "タナカ", guestEmail: "TARO@Example.com" })],
      list: { ...g.list, keyword: freeKeyword(g, "taro@example") },
    }),
  },
  kwEmpty: {
    name: "全角空白だけの検索語",
    enters: [STATES.kwEmpty],
    build: (g: History): History => ({
      ...g,
      rows: [row({ guestName: "タナカ" })],
      list: { ...g.list, keyword: freeKeyword(g, "　") },
    }),
  },
  issuers: {
    name: "同じ発行者で表示名が違い、件数が並ぶ",
    enters: [STATES.labelDiffers, STATES.removedGroup, STATES.countTie],
    build: (g: History): History => ({
      ...g,
      rows: [
        row({ memberId: "m2", inviterDisplayName: "高橋 健" }),
        row({ memberId: "m2", inviterDisplayName: "alice" }),
        row({ memberId: "m1", inviterDisplayName: "Bob" }),
        row({ memberId: "m1", inviterDisplayName: "Bob" }),
        row({ memberId: "m3", inviterDisplayName: "あおき" }),
        row({ memberId: null, inviterDisplayName: "佐藤 花子" }),
      ],
    }),
  },
  falsy: {
    name: "無効化日時が 0・-0・NaN の招待",
    enters: [STATES.falsyInvalidated, STATES.deletable],
    build: (g: History): History => ({
      ...g,
      eventStatus: "published",
      rows: [
        row({ status: "declined", invalidatedAt: 0 }),
        row({ invalidatedAt: -0 }),
        row({ invalidatedAt: Number.NaN }),
      ],
    }),
  },
  refundBlocked: {
    name: "無効化した未回答に 1000 円の受領が残る",
    enters: [STATES.refundBlocked, STATES.refund],
    build: (g: History): History => ({
      ...g,
      eventStatus: "published",
      rows: [
        row({
          invalidatedAt: 5,
          receipts: [{ amount: 1000, method: "manual" }],
        }),
      ],
    }),
  },
  finished: {
    name: "終了した発表会の無効化済みの欠席",
    enters: [STATES.finishedInvalidated],
    build: (g: History): History => ({
      ...g,
      eventStatus: "finished",
      rows: [row({ status: "declined", invalidatedAt: 5 })],
    }),
  },
  openActive: {
    name: "公開中の有効な招待を回答ごとに並べる",
    enters: [STATES.openPending, STATES.openAnswered, STATES.openPaid],
    build: (g: History): History => ({
      ...g,
      eventStatus: "published",
      rows: activeRows,
    }),
  },
  openInvalidated: {
    name: "公開中の無効化済みの未回答・欠席",
    enters: [STATES.openInvalidated],
    build: (g: History): History => ({
      ...g,
      eventStatus: "published",
      rows: [
        row({ invalidatedAt: 5 }),
        row({ status: "declined", invalidatedAt: 5 }),
      ],
    }),
  },
  ongoingActive: {
    name: "開催中の有効な招待",
    enters: [STATES.ongoingActive],
    build: (g: History): History => ({
      ...g,
      eventStatus: "ongoing",
      rows: activeRows,
    }),
  },
  draftActive: {
    name: "下書きの有効な招待",
    enters: [STATES.draftActive],
    build: (g: History): History => ({
      ...g,
      eventStatus: "draft",
      rows: activeRows,
    }),
  },
  finishedActive: {
    name: "終了した発表会の有効な招待",
    enters: [STATES.finishedActive],
    build: (g: History): History => ({
      ...g,
      eventStatus: "finished",
      rows: activeRows,
    }),
  },
  money: {
    name: "一部受領・全額受領・欠席で受領",
    enters: [STATES.unpaid, STATES.paid, STATES.refund],
    build: (g: History): History => ({
      ...g,
      fees: {
        attendanceFee: 1000,
        afterPartyEnabled: true,
        afterPartyFee: 3000,
      },
      rows: [
        row({
          status: "accepted",
          companionNames: ["井上 ゆか"],
          receipts: [{ amount: 1000, method: "stripe" }],
        }),
        row({
          status: "accepted",
          receipts: [{ amount: 1000, method: "manual" }],
        }),
        row({
          status: "declined",
          receipts: [{ amount: 500, method: "cash" }],
        }),
      ],
    }),
  },
  free: {
    name: "無料の発表会の出席",
    enters: [STATES.free],
    build: (g: History): History => ({
      ...g,
      fees: { attendanceFee: 0, afterPartyEnabled: false, afterPartyFee: 0 },
      rows: [row({ status: "accepted", respondedAt: 1 })],
    }),
  },
  names: {
    name: "宛名なしの出席と、回答前の宛名",
    enters: [STATES.noName, STATES.addressLabel, STATES.companions],
    build: (g: History): History => ({
      ...g,
      rows: [
        row({
          status: "accepted",
          respondedAt: 1,
          companionNames: ["井上 ゆか", "タナカ"],
        }),
        row({ guestName: "おばあちゃん" }),
      ],
    }),
  },
  over: {
    name: "40 席に出席 41 名",
    enters: [STATES.overCapacity],
    build: (g: History): History => ({
      ...g,
      summary: { ...g.summary, attendees: 41, totalSeats: 40 },
    }),
  },
  full: {
    name: "40 席に出席 40 名",
    enters: [STATES.exactFull],
    build: (g: History): History => ({
      ...g,
      summary: { ...g.summary, attendees: 40, totalSeats: 40 },
    }),
  },
  unlimited: {
    name: "座席が無制限",
    enters: [STATES.unlimited],
    build: (g: History): History => ({
      ...g,
      summary: { ...g.summary, totalSeats: null },
    }),
  },
} satisfies Record<string, ConstructedHistory<History>>;

type ConstructedName = keyof typeof C;
const ALL_STATES = Object.values(STATES);

function histories(names: ReadonlyArray<ConstructedName>) {
  const states = [...new Set(names.flatMap((n) => C[n].enters))];
  return {
    arbitrary: historyArb,
    states,
    measured: ALL_STATES.filter((state) => !states.includes(state)),
    runs: 100,
    fixedSeeds: [20261205],
    constructed: names.map((n) => C[n]),
  };
}

/** checkpoint の観測値を書き換えた trace を返す。該当が無ければ undefined */
function corrupt(
  trace: ReadonlyArray<Observation>,
  checkpoint: string,
  change: (value: unknown) => unknown,
): ReadonlyArray<Observation> | undefined {
  let changed = false;
  const next = trace.map((o) => {
    if (changed || o.checkpoint !== checkpoint) return o;
    changed = true;
    return { ...o, value: change(o.value) };
  });
  return changed ? next : undefined;
}

/** 配列の観測の i 番目だけを書き換える */
const at =
  (i: number, change: (value: unknown) => unknown) => (value: unknown) =>
    (value as unknown[]).map((v, k) => (k === i ? change(v) : v));

const DECISION =
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: L1〜L13 を採用";
const LIMITS =
  "招待は 6 件まで、料金は 0・500・1000・3000 円、受領は 1 件 0〜6000 円で 3 件まで（方法は 4 種、Stripe には Checkout セッション ID）。検索の文字は履歴の文字表に限り、ひらがなとカタカナは同じとみなさない。無効化済みで出席の招待は要件上生まれないので作らない";

const shared = {
  resolve,
  model: (plan: AdminPlan) => expectedAdmin(plan),
  reached,
  driver,
};

// ============================================================
// 法則
// ============================================================

oracleProperty({
  ...shared,
  id: "invitation-admin-L1-view-scope",
  law: {
    statement:
      "招待を見られるのは、役割が organizer か、招待の memberId が自分の id のときだけ。知らない役割は出演者と同じ狭い側",
    authority: `src/lib/invitation-admin.ts canViewInvitation の JSDoc「主催者は全件、それ以外（出演者・知らない役割）は自分が発行した分だけ」。${DECISION}`,
    limits: `${LIMITS}。役割は organizer・performer・admin・空・Organizer の 5 つ`,
  },
  owns: ["src/lib/invitation-admin.ts#canViewInvitation"],
  histories: histories(["organizer", "unknownRole"]),
  check: same("view", "L1", (e) => e.view),
  calibrations: [
    {
      name: "知らない役割にほかの人の招待を見せる",
      law: "L1",
      history: { constructed: C.unknownRole.name },
      corrupt: (trace) =>
        corrupt(
          trace,
          "view",
          at(1, () => true),
        ),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "invitation-admin-L2-parse-query",
  law: {
    statement:
      "URL の filter は先頭の値が 6 種のどれかと完全一致なら採り、ほかは all。issuer は先頭を trim して空なら null。q は先頭を trim し、無ければ空",
    authority: `src/lib/invitation-admin.ts parseInvitationQuery の JSDoc「知らない値は既定（すべて・全員・空）に倒す」。${DECISION}`,
    limits: `${LIMITS}。URL の値は固定の候補と 6 文字までの任意の文字列`,
  },
  owns: ["src/lib/invitation-admin.ts#parseInvitationQuery"],
  histories: histories(["rawEdges", "rawUnknown"]),
  check: same("parsed", "L2", (e) => e.parsed),
  calibrations: [
    {
      name: "複数の filter の先頭を読まずに all にする",
      law: "L2",
      history: { constructed: C.rawEdges.name },
      corrupt: (trace) =>
        corrupt(trace, "parsed", (v) => ({
          ...(v as ModelQuery),
          filter: "all",
        })),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "invitation-admin-L3-query-round-trip",
  law: {
    statement:
      "読み方（L2・L4）が出せるクエリは、invitationQueryString で文字列にして parseInvitationQuery で読み直すと同じクエリに戻る。既定値（all・null・空）の項目は文字列に出ず、ほかの項目は 1 回ずつ出る",
    authority: `src/lib/invitation-admin.ts invitationQueryString の JSDoc「既定の値を省いたクエリ文字列」と parseInvitationQuery の JSDoc。${DECISION}`,
    limits: `${LIMITS}。項目の並び順は見ない`,
  },
  owns: ["src/lib/invitation-admin.ts#invitationQueryString"],
  histories: histories(["rawEdges", "organizer"]),
  check: (plan, observations) =>
    judge(observations, "L3", () => {
      const seen = valueAt(observations, "qs") as
        | Array<{ text: string; back: unknown }>
        | undefined;
      for (const [i, query] of plan.stringified.entries()) {
        const entry = seen?.[i];
        const params = new URLSearchParams(entry?.text ?? "");
        const keys = [...params.keys()].sort();
        const owed = shownKeys(query).sort();
        const shape =
          differs(`qs#${i}`, "L3", keys, owed) ??
          differs(`qs#${i}`, "L3", entry?.back, query);
        if (shape) return shape;
      }
      return undefined;
    }),
  calibrations: [
    {
      name: "既定でない filter を文字列から落とす",
      law: "L3",
      history: { constructed: C.rawEdges.name },
      corrupt: (trace) =>
        corrupt(
          trace,
          "qs",
          at(0, (v) => ({
            ...(v as { text: string }),
            text: (v as { text: string }).text.replace(/filter=[^&]*&?/, ""),
          })),
        ),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "invitation-admin-L4-effective-query",
  law: {
    statement:
      "一覧で効かせるクエリの issuer は、主催者で、かつ手元の行の発行者キー（memberId、削除済みは removed）に一致するときだけ残る。filter と q は誰にでも効く",
    authority: `src/lib/invitation-admin.ts selectInvitationQuery の JSDoc（発行者の絞り込みは主催者だけ、手元の行に無い発行者は「全員」に倒す、出欠・お金の絞り込みと検索は誰にでも効かせる）。${DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/invitation-admin.ts#selectInvitationQuery"],
  histories: histories(["organizer", "unknownRole", "rawUnknown", "rawEdges"]),
  check: same("selected", "L4", (e) => e.selected),
  calibrations: [
    {
      name: "主催者の削除済みの絞り込みを全員に倒す",
      law: "L4",
      history: { constructed: C.organizer.name },
      corrupt: (trace) =>
        corrupt(trace, "selected", (v) => ({
          ...(v as ModelQuery),
          issuer: null,
        })),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "invitation-admin-L5-filtered-list",
  law: {
    statement:
      "一覧は、発行者・段階・検索の 3 条件をすべて満たす行を、作成の新しい順に返す。作成日時が同じ行は入力の順を保つ。段階は、未回答・出席・欠席が出欠（無効は外れる）、未払い・返金待ちがお金の印",
    authority: `src/lib/invitation-admin.ts filterInvitations の JSDoc「絞り込んだ行を新しい順に並べる」と matchesInvitationFilter。同時刻の並びは Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: 入力の順を保つ。${DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/invitation-admin.ts#filterInvitations"],
  histories: histories(["tie", "layered", "falsy", "money"]),
  check: same("list", "L5", (e) => e.list),
  calibrations: [
    {
      name: "同時刻の行の順を入れ替える",
      law: "L5",
      history: { constructed: C.tie.name },
      corrupt: (trace) =>
        corrupt(trace, "list", (v) => {
          const ids = [...(v as string[])];
          [ids[1], ids[2]] = [ids[2], ids[1]];
          return ids;
        }),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "invitation-admin-L6-keyword",
  law: {
    statement:
      "検索語を畳み込んだもの（全角・半角、大文字・小文字、空白の違いを無視）が、宛名・メール・同伴者名のどれかを畳み込んだものに含まれれば一致。畳み込むと空になる検索語は全件に一致する",
    authority: `src/lib/invitation-admin.ts matchesInvitationKeyword の JSDoc「検索語が宛名・メール・同伴者の名前のどれかに含まれるか」と normalize の JSDoc「全角・半角、大文字・小文字、空白の違いを無視して比べる」。${DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/invitation-admin.ts#matchesInvitationKeyword"],
  histories: histories([
    "kwFold",
    "kwCompanion",
    "kwTab",
    "kwEmail",
    "kwEmpty",
  ]),
  check: same("keyword", "L6", (e) => e.keyword),
  calibrations: [
    {
      name: "半角カナの宛名を全角の検索語で見つけない",
      law: "L6",
      history: { constructed: C.kwFold.name },
      corrupt: (trace) =>
        corrupt(
          trace,
          "keyword",
          at(0, () => false),
        ),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "invitation-admin-L7-chip-counts",
  law: {
    statement:
      "各チップ（6 種）の件数は、同じ発行者で検索なしの一覧の件数に等しい",
    authority: `src/lib/invitation-admin.ts countInvitationFilters の JSDoc「発行者の絞り込みだけを効かせ、名前検索は数に入れない」。${DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/invitation-admin.ts#countInvitationFilters"],
  histories: histories(["layered", "money", "falsy"]),
  check: same("counts", "L7", (e) => e.counts),
  calibrations: [
    {
      name: "未払いのチップを 1 件多く数える",
      law: "L7",
      history: { constructed: C.layered.name },
      corrupt: (trace) =>
        corrupt(trace, "counts", (v) => ({
          ...(v as Record<string, number>),
          unpaid: (v as Record<string, number>).unpaid + 1,
        })),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "invitation-admin-L8-issuer-options",
  law: {
    statement:
      "発行者の選択肢は発行者キーごとに 1 つで、件数はその行数。ラベルはそのキーで最初に出た行の表示名、削除済みは「削除済みのメンバー」。件数の多い順、同数はラベル順（日本語の照合）、削除済みは最後",
    authority: `src/lib/invitation-admin.ts selectIssuerOptions の JSDoc「発行の多い順、削除されたメンバーの分は 1 つにまとめて最後に置く」。ラベルの選び方は Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: 最初に出た行の表示名。${DECISION}`,
    limits: `${LIMITS}。件数とラベルの両方が同じ選択肢どうしの順は決めていない`,
  },
  owns: ["src/lib/invitation-admin.ts#selectIssuerOptions"],
  histories: histories(["issuers", "organizer"]),
  check: (_plan, observations, expected) =>
    judge(observations, "L8", () =>
      differs(
        "issuers",
        "L8",
        canonicalIssuers(valueAt(observations, "issuers")),
        canonicalIssuers(expected.issuers),
      ),
    ),
  calibrations: [
    {
      name: "後から出た表示名をラベルにする",
      law: "L8",
      history: { constructed: C.issuers.name },
      corrupt: (trace) =>
        corrupt(trace, "issuers", (v) =>
          (v as ModelIssuer[]).map((o) =>
            o.key === "m2" ? { ...o, label: "alice" } : o,
          ),
        ),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "invitation-admin-L9-deletable",
  law: {
    statement:
      "削除できるのは、無効化済み（invalidatedAt が null でない）で、発表会が終わっておらず、返金待ちでない招待だけ",
    authority: `src/lib/invitation-admin.ts canDeleteInvitation の JSDoc「無効化済みで、発表会が終わっておらず、返金待ちの受領が残っていないものだけ」。返金待ちは payment の L9。${DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/invitation-admin.ts#canDeleteInvitation"],
  histories: histories(["falsy", "refundBlocked", "finished"]),
  check: same("deletable", "L9", (e) => e.deletable),
  calibrations: [
    {
      name: "返金待ちの無効化済みの招待を削除させる",
      law: "L9",
      history: { constructed: C.refundBlocked.name },
      corrupt: (trace) =>
        corrupt(
          trace,
          "deletable",
          at(0, () => true),
        ),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "invitation-admin-L10-money-mark",
  law: {
    statement:
      "お金の印は、出席で不足なら未払い（残額 = 請求 − 受領）、出席で請求 > 0 かつ足りていれば支払い済み、未出席で受領 > 0 なら返金待ち、ほかは無し。請求の内訳と受領は payment の法則と一致する",
    authority: `src/lib/invitation-admin.ts MoneyMark と InvitationMoney の JSDoc（未払い・返金待ちは要対応、支払い済みは完了、残額は mark が unpaid のとき）。請求と返金待ちは payment.oracle.test.ts の L1〜L3・L5・L9。${DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/invitation-admin.ts#selectInvitationMoney"],
  histories: histories(["money", "free", "refundBlocked"]),
  check: same("money", "L10", (e) => e.money),
  calibrations: [
    {
      name: "一部受領の出席を支払い済みにする",
      law: "L10",
      history: { constructed: C.money.name },
      corrupt: (trace) =>
        corrupt(
          trace,
          "money",
          at(0, (v) => ({ ...(v as object), mark: "paid", due: 0 })),
        ),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "invitation-admin-L11-attendance",
  law: {
    statement:
      "無効化済み（invalidatedAt が null でない）の招待の出欠は「無効」、ほかは status",
    authority: `src/lib/invitation-admin.ts Attendance の JSDoc「無効化された招待は status に関わらず「無効」」と requirements.md「invalidatedAt タイムスタンプで無効化を管理」。0・NaN の扱いは Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: 削除（L9）と同じく null かどうかで決める。${DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/invitation-admin.ts#selectAttendance"],
  histories: histories(["falsy", "finished"]),
  check: same("attendance", "L11", (e) => e.attendance),
  calibrations: [
    {
      name: "無効化日時が 0 の欠席を欠席のまま見せる",
      law: "L11",
      history: { constructed: C.falsy.name },
      corrupt: (trace) =>
        corrupt(
          trace,
          "attendance",
          at(0, () => "declined"),
        ),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "invitation-admin-L12-name",
  law: {
    statement:
      "名前は宛名（null なら「（宛名なし）」）。宛名の印は宛名があって未回答（respondedAt が null）のとき。「ほか n 名」は出席で同伴者が n > 0 人のとき",
    authority: `src/lib/invitation-admin.ts selectInvitationName の JSDoc「回答前は発行時の宛名（無ければ「（宛名なし）」）… 回答前の名前は「宛名」と添えて、回答者の名前と見分ける」。${DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/invitation-admin.ts#selectInvitationName"],
  histories: histories(["names"]),
  check: same("names", "L12", (e) => e.names),
  calibrations: [
    {
      name: "出席の同伴者を見せない",
      law: "L12",
      history: { constructed: C.names.name },
      corrupt: (trace) =>
        corrupt(
          trace,
          "names",
          at(0, (v) => ({ ...(v as object), companions: null })),
        ),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "invitation-admin-L13-event-summary",
  law: {
    statement:
      "集計の 1 行は「出席 a 名 / s 席（残り r 席）」か「出席 a 名（座席は無制限）」に「・未回答 p 組・欠席 d 組」を続けたもの。r は席 − 出席で、超過しても 0 で止まる",
    authority: `src/lib/invitation-admin.ts formatEventWideSummary の JSDoc の例「出席 28 名 / 40 席（残り 12 席）・未回答 4 組・欠席 2 組」と totalSeats の「null は無制限」。残り席の 0 止めは Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05。${DECISION}`,
    limits: "出席 0〜60 名、席 0〜50、組数 0〜9",
  },
  owns: ["src/lib/invitation-admin.ts#formatEventWideSummary"],
  histories: histories(["over", "full", "unlimited"]),
  check: same("summary", "L13", (e) => e.summary),
  calibrations: [
    {
      name: "超過で残り席を負にする",
      law: "L13",
      history: { constructed: C.over.name },
      corrupt: (trace) =>
        corrupt(trace, "summary", (v) =>
          (v as string).replace("残り 0 席", "残り -1 席"),
        ),
    },
  ],
});

const DECISION_ACTIONS =
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-29: L14・L15 を採用";

oracleProperty({
  ...shared,
  id: "invitation-admin-L14-invalidatable",
  law: {
    statement:
      "どの招待と段階でも、無効にできるのは、発表会が公開中か開催中で、招待がまだ無効化されていない（invalidatedAt が null の）ときだけ。回答（未回答・出席・欠席）と受領の有無では変わらない",
    authority: `docs/requirements.md「リンク無効化: published / ongoing で可能。finished では不可」と「招待無効化後の出席ステータス」（accepted・pending・declined のどれも無効化できる）。受領の有無で変わらないことは次の決定による。${DECISION_ACTIONS}`,
    limits: LIMITS,
  },
  owns: ["src/lib/invitation-admin.ts#canInvalidate"],
  histories: histories([
    "openActive",
    "openInvalidated",
    "ongoingActive",
    "draftActive",
    "finishedActive",
    "falsy",
  ]),
  check: same("invalidatable", "L14", (e) => e.invalidatable),
  calibrations: [
    {
      name: "終了した発表会の招待を無効にさせる",
      law: "L14",
      history: { constructed: C.finishedActive.name },
      corrupt: (trace) =>
        corrupt(
          trace,
          "invalidatable",
          at(0, () => true),
        ),
    },
    {
      name: "未回答の招待を無効にさせない",
      law: "L14",
      history: { constructed: C.openActive.name },
      corrupt: (trace) =>
        corrupt(
          trace,
          "invalidatable",
          at(0, () => false),
        ),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "invitation-admin-L15-proxy-changeable",
  law: {
    statement:
      "どの招待と段階でも、出欠を代理で変えられるのは、無効にできる招待（L14）のうち回答済み（出席か欠席）のものだけ",
    authority: `docs/requirements.md「pending の場合は代理変更不可（ゲスト本人の回答を待つ）」と「無効化済みの招待に対して、主催者の代理変更は不可」。段階が無効化と同じことは次の決定による。${DECISION_ACTIONS}`,
    limits: `${LIMITS}。役割の条件（主催者だけ）は呼び出し側が見るので、ここでは見ない`,
  },
  owns: ["src/lib/invitation-admin.ts#canProxyChange"],
  histories: histories([
    "openActive",
    "openInvalidated",
    "ongoingActive",
    "draftActive",
    "finishedActive",
    "falsy",
  ]),
  check: same("proxyable", "L15", (e) => e.proxyable),
  calibrations: [
    {
      name: "終了した発表会の出席を代理で変えさせる",
      law: "L15",
      history: { constructed: C.finishedActive.name },
      corrupt: (trace) =>
        corrupt(
          trace,
          "proxyable",
          at(1, () => true),
        ),
    },
    {
      name: "未回答の招待を代理で変えさせる",
      law: "L15",
      history: { constructed: C.openActive.name },
      corrupt: (trace) =>
        corrupt(
          trace,
          "proxyable",
          at(0, () => true),
        ),
    },
  ],
});
