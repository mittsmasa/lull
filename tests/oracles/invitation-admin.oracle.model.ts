// invitation-admin.oracle.test.ts のモデル。本番コード（src/）を import しない。
// 型も本番から借りず、法則が語る形だけをここで定義する（禁止パターン B4）。
// 請求額は payment の oracle のモデル（billing）を使う。お金の印（L10）は
// payment の法則と矛盾しないことを約束しているので、同じモデルから読む。
// 用語は本番に合わせる（filter、issuer、attendance、mark）。

import {
  billing,
  type ModelSettings,
  refundPending,
} from "./payment.oracle.model";

export const FILTERS = [
  "all",
  "pending",
  "accepted",
  "declined",
  "unpaid",
  "refund",
] as const;
export type ModelFilter = (typeof FILTERS)[number];

/** 削除されたメンバーの招待をまとめる発行者キー */
export const REMOVED = "removed";
export const REMOVED_LABEL = "削除済みのメンバー";

export type ModelReceipt = {
  id: string;
  amount: number;
  method: "stripe" | "cash" | "electronic" | "manual";
  receivedAt: number;
  /** Stripe の受領なら Checkout セッション ID */
  checkoutSessionId: string | null;
};

/** 一覧の 1 行（getInvitationsByEventId の戻り値のうち、一覧が読む列） */
export type ModelRow = {
  id: string;
  guestName: string | null;
  guestEmail: string | null;
  status: "pending" | "accepted" | "declined";
  invalidatedAt: number | null;
  respondedAt: number | null;
  memberId: string | null;
  inviterDisplayName: string;
  companionCount: number;
  companionNames: string[];
  afterPartyAttendance: "attending" | "declined" | null;
  afterPartyCompanionCount: number;
  paidAmount: number;
  receipts: ModelReceipt[];
  createdAt: number;
};

export type ModelQuery = {
  filter: ModelFilter;
  issuer: string | null;
  q: string;
};

export type RawValue = string | string[] | undefined;
export type ModelRaw = { filter: RawValue; issuer: RawValue; q: RawValue };

export type ModelEventStatus = "draft" | "published" | "ongoing" | "finished";

export type ModelSummaryInput = {
  attendees: number;
  totalSeats: number | null;
  pendingGroups: number;
  declinedGroups: number;
};

export type AdminPlan = {
  fees: ModelSettings;
  rows: ModelRow[];
  /** 管理画面を見ているメンバー。role は知らない値も入る */
  viewer: { id: string; role: string };
  /** URL の searchParams */
  raw: ModelRaw;
  /** L3 で文字列にして読み直すクエリ。読み方（L2・L4）が出せる形だけ */
  stringified: ModelQuery[];
  /** 一覧・件数に直接渡すクエリ（L5〜L7） */
  listQuery: ModelQuery;
  eventStatus: ModelEventStatus;
  summary: ModelSummaryInput;
};

export type ModelMark = "unpaid" | "refund" | "paid" | null;
export type ModelMoney = {
  billing: ReturnType<typeof billing>;
  billingTotal: number;
  paidAmount: number;
  receipts: ModelReceipt[];
  mark: ModelMark;
  due: number;
};
export type ModelAttendance = "pending" | "accepted" | "declined" | "invalid";
export type ModelName = {
  name: string;
  isAddressLabel: boolean;
  companions: string | null;
};
export type ModelIssuer = { key: string; label: string; count: number };

export type AdminExpectation = {
  view: boolean[];
  parsed: ModelQuery;
  selected: ModelQuery;
  list: string[];
  keyword: boolean[];
  counts: Record<ModelFilter, number>;
  issuers: ModelIssuer[];
  deletable: boolean[];
  invalidatable: boolean[];
  proxyable: boolean[];
  money: ModelMoney[];
  attendance: ModelAttendance[];
  names: ModelName[];
  summary: string;
};

// ============================================================
// 招待 1 件の段階・発行者キー・検索
// ============================================================

/** L1: 主催者は全件、それ以外の役割（知らない役割も）は自分が発行した分だけ */
export function canView(viewer: AdminPlan["viewer"], row: ModelRow): boolean {
  return viewer.role === "organizer" || row.memberId === viewer.id;
}

/** L11: 無効化済み（invalidatedAt が null でない）なら status に関わらず「無効」 */
export function attendanceOf(row: ModelRow): ModelAttendance {
  return row.invalidatedAt !== null ? "invalid" : row.status;
}

/** 発行者キー: memberId、削除されたメンバーの招待は REMOVED */
export function issuerKeyOf(row: ModelRow): string {
  return row.memberId === null ? REMOVED : row.memberId;
}

/** L10: 出席なら不足で未払い、足りていて請求があれば支払い済み。未出席は受領 > 0 で返金待ち */
export function moneyOf(row: ModelRow, fees: ModelSettings): ModelMoney {
  const owed = billing(fees, row);
  const total = owed.total;
  const base = {
    billing: owed,
    billingTotal: total,
    paidAmount: row.paidAmount,
    receipts: row.receipts,
  };
  if (row.status === "accepted") {
    if (row.paidAmount < total) {
      return { ...base, mark: "unpaid", due: total - row.paidAmount };
    }
    return { ...base, mark: total > 0 ? "paid" : null, due: 0 };
  }
  return {
    ...base,
    mark: refundPending(row.status, row.paidAmount) ? "refund" : null,
    due: 0,
  };
}

/** L5: 段階の絞り込み。出欠の 3 つは出欠（無効は外れる）、お金の 2 つはお金の印で決まる */
function passesFilter(
  row: ModelRow,
  filter: ModelFilter,
  fees: ModelSettings,
): boolean {
  if (filter === "all") return true;
  if (filter === "unpaid" || filter === "refund") {
    return moneyOf(row, fees).mark === filter;
  }
  return attendanceOf(row) === filter;
}

// 検索の畳み込み（L6）。全角英数と和文の空白は半角に、半角カナは全角カナに寄せ、
// 英字を小文字にして、空白を除く。生成する文字（oracle の履歴の文字表）の範囲で
// 「全角・半角、大文字・小文字、空白の違いを無視」を表で書いたもので、Unicode の
// 正規化をなぞったものではない。
const HALF_KANA: ReadonlyArray<readonly [string, string]> = [
  ["ﾀﾞ", "ダ"],
  ["ｶﾞ", "ガ"],
  ["ﾊﾟ", "パ"],
  ["ﾔ", "ヤ"],
  ["ﾏ", "マ"],
  ["ﾀ", "タ"],
  ["ﾅ", "ナ"],
  ["ｶ", "カ"],
  ["ﾊ", "ハ"],
  ["ｺ", "コ"],
  ["ﾝ", "ン"],
];
const SPACES = new Set([" ", "\t", "\n", "　", " "]);

export function fold(text: string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const kana = HALF_KANA.find(([half]) => text.startsWith(half, i));
    if (kana) {
      out += kana[1];
      i += kana[0].length;
      continue;
    }
    let ch = text[i];
    const code = ch.charCodeAt(0);
    if (code >= 0xff01 && code <= 0xff5e)
      ch = String.fromCharCode(code - 0xfee0);
    if (ch >= "A" && ch <= "Z") ch = String.fromCharCode(ch.charCodeAt(0) + 32);
    if (!SPACES.has(ch)) out += ch;
    i += 1;
  }
  return out;
}

/** L6: 検索語が宛名・メール・同伴者名のどれかに（畳み込んで）含まれるか。空は全件一致 */
export function matchesKeyword(row: ModelRow, q: string): boolean {
  const needle = fold(q);
  if (needle === "") return true;
  return [row.guestName, row.guestEmail, ...row.companionNames].some(
    (value) => value !== null && fold(value).includes(needle),
  );
}

// ============================================================
// クエリ（L2〜L4）
// ============================================================

function firstOf(value: RawValue): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** L2: filter は 6 種のどれかと完全一致なら採る。issuer は trim して空なら null。q は trim */
export function parseRaw(raw: ModelRaw): ModelQuery {
  const filter = firstOf(raw.filter);
  const issuer = firstOf(raw.issuer)?.trim();
  const q = firstOf(raw.q);
  return {
    filter: FILTERS.find((name) => name === filter) ?? "all",
    issuer: issuer === undefined || issuer === "" ? null : issuer,
    q: q === undefined ? "" : q.trim(),
  };
}

/** L4: issuer は主催者で、かつ手元の行の発行者キーに一致するときだけ残す */
export function selectQuery(
  plan: Pick<AdminPlan, "raw" | "viewer" | "rows">,
): ModelQuery {
  const parsed = parseRaw(plan.raw);
  const known =
    plan.viewer.role === "organizer" &&
    parsed.issuer !== null &&
    plan.rows.some((row) => issuerKeyOf(row) === parsed.issuer);
  return { ...parsed, issuer: known ? parsed.issuer : null };
}

// ============================================================
// 一覧・件数・発行者の選択肢（L5、L7、L8）
// ============================================================

/** 新しい順。作成日時が同じ行は入力の順を保つ（1 行ずつ差し込む） */
function newestFirst(rows: ReadonlyArray<ModelRow>): ModelRow[] {
  const out: ModelRow[] = [];
  for (const row of rows) {
    let slot = out.length;
    while (slot > 0 && out[slot - 1].createdAt < row.createdAt) slot--;
    out.splice(slot, 0, row);
  }
  return out;
}

export function listOf(
  rows: ReadonlyArray<ModelRow>,
  query: ModelQuery,
  fees: ModelSettings,
): ModelRow[] {
  return newestFirst(
    rows.filter(
      (row) =>
        (query.issuer === null || issuerKeyOf(row) === query.issuer) &&
        passesFilter(row, query.filter, fees) &&
        matchesKeyword(row, query.q),
    ),
  );
}

/** L7: 各チップの件数は、同じ発行者で検索なしの一覧の件数 */
function countsOf(
  rows: ReadonlyArray<ModelRow>,
  issuer: string | null,
  fees: ModelSettings,
): Record<ModelFilter, number> {
  const counts = {} as Record<ModelFilter, number>;
  for (const filter of FILTERS) {
    counts[filter] = listOf(rows, { filter, issuer, q: "" }, fees).length;
  }
  return counts;
}

/**
 * L8: 発行者キーごとに 1 つ。ラベルはそのキーで最初に出た行の表示名（削除済みは固定の名前）。
 * 件数の多い順、同数はラベル順（日本語の照合）、削除済みは最後
 */
export function issuersOf(rows: ReadonlyArray<ModelRow>): ModelIssuer[] {
  const groups: ModelIssuer[] = [];
  for (const row of rows) {
    const key = issuerKeyOf(row);
    const group = groups.find((g) => g.key === key);
    if (group) group.count += 1;
    else
      groups.push({
        key,
        label: key === REMOVED ? REMOVED_LABEL : row.inviterDisplayName,
        count: 1,
      });
  }
  const before = (a: ModelIssuer, b: ModelIssuer): boolean => {
    if (a.key === REMOVED) return false;
    if (b.key === REMOVED) return true;
    if (a.count !== b.count) return a.count > b.count;
    return a.label.localeCompare(b.label, "ja") < 0;
  };
  const out: ModelIssuer[] = [];
  for (const group of groups) {
    let slot = out.length;
    while (slot > 0 && before(group, out[slot - 1])) slot--;
    out.splice(slot, 0, group);
  }
  return out;
}

// ============================================================
// 削除・無効化・代理変更・名前・集計の 1 行（L9、L12〜L15）
// ============================================================

/** L9: 無効化済みで、発表会が終わっておらず、返金待ちでない招待だけ削除できる */
function deletableOf(row: ModelRow, status: ModelEventStatus): boolean {
  return (
    row.invalidatedAt !== null &&
    status !== "finished" &&
    !refundPending(row.status, row.paidAmount)
  );
}

/** L14: 無効化を受け付ける段階（requirements.md「リンク無効化」） */
const INVALIDATION_STAGES: ReadonlyArray<ModelEventStatus> = [
  "published",
  "ongoing",
];

/** L14: 公開中か開催中で、まだ無効化されていない招待だけ。回答と受領は問わない */
function invalidatableOf(row: ModelRow, status: ModelEventStatus): boolean {
  return INVALIDATION_STAGES.includes(status) && row.invalidatedAt === null;
}

/** L15: 無効にできる招待のうち、回答済みのものだけ */
function proxyableOf(row: ModelRow, status: ModelEventStatus): boolean {
  const answered = row.status === "accepted" || row.status === "declined";
  return answered && invalidatableOf(row, status);
}

/** L12: 名前は宛名（無ければ「（宛名なし）」）。宛名の印は宛名があって未回答のとき */
function nameOf(row: ModelRow): ModelName {
  return {
    name: row.guestName === null ? "（宛名なし）" : row.guestName,
    isAddressLabel: row.guestName !== null && row.respondedAt === null,
    companions:
      row.status === "accepted" && row.companionCount > 0
        ? `ほか ${row.companionCount} 名`
        : null,
  };
}

/** L13: 「出席 a 名 / s 席（残り r 席）」か「出席 a 名（座席は無制限）」、続けて組数 */
function summaryOf(input: ModelSummaryInput): string {
  const { attendees, totalSeats } = input;
  const seats =
    totalSeats === null
      ? `出席 ${attendees} 名（座席は無制限）`
      : `出席 ${attendees} 名 / ${totalSeats} 席（残り ${totalSeats > attendees ? totalSeats - attendees : 0} 席）`;
  return `${seats}・未回答 ${input.pendingGroups} 組・欠席 ${input.declinedGroups} 組`;
}

export function expectedAdmin(plan: AdminPlan): AdminExpectation {
  const { rows, fees } = plan;
  return {
    view: rows.map((row) => canView(plan.viewer, row)),
    parsed: parseRaw(plan.raw),
    selected: selectQuery(plan),
    list: listOf(rows, plan.listQuery, fees).map((row) => row.id),
    keyword: rows.map((row) => matchesKeyword(row, plan.listQuery.q)),
    counts: countsOf(rows, plan.listQuery.issuer, fees),
    issuers: issuersOf(rows),
    deletable: rows.map((row) => deletableOf(row, plan.eventStatus)),
    invalidatable: rows.map((row) => invalidatableOf(row, plan.eventStatus)),
    proxyable: rows.map((row) => proxyableOf(row, plan.eventStatus)),
    money: rows.map((row) => moneyOf(row, fees)),
    attendance: rows.map(attendanceOf),
    names: rows.map(nameOf),
    summary: summaryOf(plan.summary),
  };
}
