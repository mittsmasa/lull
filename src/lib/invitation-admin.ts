import type {
  AfterPartyAttendance,
  EventStatus,
  InvitationStatus,
  MemberRole,
} from "@/db/schema";
import { canManageInvitations } from "./event-status";
import {
  type Billing,
  calcBilling,
  calcDue,
  type FeeSettings,
  isRefundPending,
  isUnderpaid,
  type Receipt,
} from "./payment";

/**
 * 管理画面の招待（M7 一覧・M8 詳細）の見せ方と絞り込み。
 * 段階は扱わない。見られる範囲は canViewInvitation で決め、呼び出し側が行を絞ってから渡す
 */

/** 一覧の 1 行に要る値（getInvitationsByEventId の戻り値の部分集合） */
export type AdminInvitationInput = {
  id: string;
  guestName: string | null;
  guestEmail: string | null;
  status: InvitationStatus;
  invalidatedAt: number | null;
  respondedAt: number | null;
  memberId: string | null;
  inviterDisplayName: string;
  companionCount: number;
  companionNames: string[];
  afterPartyAttendance: AfterPartyAttendance | null;
  afterPartyCompanionCount: number;
  paidAmount: number;
  /** 取消されていない受領（古い順） */
  receipts: Receipt[];
  createdAt: number;
};

// ============================================================
// 見られる範囲（K5）
// ============================================================

/**
 * 管理画面でこの招待を見られるか。主催者は全件、それ以外（出演者・知らない役割）は自分が発行した分だけ。
 * M7 の一覧・ホームの最近の回答はこれで絞る。M8（getInvitationForAdmin）も同じ規則を使い、
 * 出演者のサイドバーの件数（countInvitationsIssuedBy）は同じ範囲を SQL で数える
 */
export function canViewInvitation(
  member: { id: string; role: MemberRole },
  invitation: { memberId: string | null },
): boolean {
  if (member.role === "organizer") return true;
  return invitation.memberId === member.id;
}

// ============================================================
// 出欠
// ============================================================

/**
 * 無効化された招待か。invalidatedAt を判定に使うのはこの関数だけにする
 * （lint の lull/invitation-state が見張る）。値が 0 でも、null でなければ無効とみなす
 */
export function isInvalidated(invitation: {
  invalidatedAt: number | null;
}): boolean {
  return invitation.invalidatedAt !== null;
}

/** 管理画面の出欠。無効化された招待（isInvalidated）は status に関わらず「無効」 */
export type Attendance = "pending" | "accepted" | "declined" | "invalid";

export const attendanceLabels: Record<Attendance, string> = {
  pending: "未回答",
  accepted: "出席",
  declined: "欠席",
  invalid: "無効",
};

/** 状態ラベル（Badge）の見た目 */
export const attendanceVariants: Record<
  Attendance,
  "yes" | "wait" | "no" | "off"
> = {
  pending: "wait",
  accepted: "yes",
  declined: "no",
  invalid: "off",
};

export function selectAttendance(
  invitation: Pick<AdminInvitationInput, "status" | "invalidatedAt">,
): Attendance {
  if (isInvalidated(invitation)) return "invalid";
  return invitation.status;
}

/**
 * 一覧で見せる名前。回答前は発行時の宛名（無ければ「（宛名なし）」）、回答後は回答者の名前。
 * 回答前の名前は「宛名」と添えて、回答者の名前と見分ける
 */
export function selectInvitationName(
  invitation: Pick<
    AdminInvitationInput,
    "guestName" | "respondedAt" | "status" | "companionCount"
  >,
): { name: string; isAddressLabel: boolean; companions: string | null } {
  const name = invitation.guestName ?? "（宛名なし）";
  const isAddressLabel =
    invitation.guestName !== null && invitation.respondedAt === null;
  const companions =
    invitation.status === "accepted" && invitation.companionCount > 0
      ? `ほか ${invitation.companionCount} 名`
      : null;
  return { name, isAddressLabel, companions };
}

// ============================================================
// お金
// ============================================================

/** 行の印。未払い・返金待ちは要対応、支払い済みは完了 */
export type MoneyMark = "unpaid" | "refund" | "paid";

export type InvitationMoney = {
  /** 請求の内訳（参加費・懇親会費 × 人数） */
  billing: Billing;
  /** 現在の請求額。出席でなければ 0 */
  billingTotal: number;
  /** 受領の累計（記録が無ければ 0） */
  paidAmount: number;
  /** 受領 1 回ずつ（古い順） */
  receipts: Receipt[];
  mark: MoneyMark | null;
  /** 未払いの残額（mark が unpaid のとき） */
  due: number;
};

export function selectInvitationMoney(
  invitation: Pick<
    AdminInvitationInput,
    | "status"
    | "companionCount"
    | "afterPartyAttendance"
    | "afterPartyCompanionCount"
    | "paidAmount"
    | "receipts"
  >,
  fees: FeeSettings,
): InvitationMoney {
  const billing = calcBilling(fees, invitation);
  const billingTotal = billing.total;
  const { paidAmount, receipts } = invitation;
  if (invitation.status === "accepted") {
    if (isUnderpaid(invitation, billingTotal)) {
      return {
        billing,
        billingTotal,
        paidAmount,
        receipts,
        mark: "unpaid",
        due: calcDue(invitation, billingTotal),
      };
    }
    return {
      billing,
      billingTotal,
      paidAmount,
      receipts,
      mark: billingTotal > 0 ? "paid" : null,
      due: 0,
    };
  }
  return {
    billing,
    billingTotal,
    paidAmount,
    receipts,
    mark: isRefundPending(invitation.status, invitation) ? "refund" : null,
    due: 0,
  };
}

/**
 * 招待を無効にできるか。M7 の行と M8 の詳細のボタンが同じ規則を使う。
 * サーバーの invalidateInvitation は、断る理由ごとに文を分けるため
 * canManageInvitations と isInvalidated を順に見る
 */
export function canInvalidate(
  invitation: Pick<AdminInvitationInput, "invalidatedAt">,
  eventStatus: EventStatus,
): boolean {
  return canManageInvitations(eventStatus) && !isInvalidated(invitation);
}

/**
 * 出欠を代理で変えられる招待か。回答済みで、無効化されていないものだけ。
 * M8 の詳細のボタンと、サーバーの proxyChangeStatus が同じ規則を使う。
 * 主催者だけ、という役割の条件は呼び出し側で見る
 */
export function canProxyChange(
  invitation: Pick<AdminInvitationInput, "status" | "invalidatedAt">,
  eventStatus: EventStatus,
): boolean {
  return (
    canInvalidate(invitation, eventStatus) && invitation.status !== "pending"
  );
}

/**
 * 招待を削除できるか。無効化済みで、発表会が終わっておらず、返金待ちの受領が残っていないものだけ。
 * 返金待ちの招待を消すと受領の記録ごと消えるので削除させない。
 * M7 の一覧・M8 の詳細の削除ボタンと、サーバーの deleteInvitation が同じ規則を使う
 */
export function canDeleteInvitation(
  invitation: Pick<
    AdminInvitationInput,
    "invalidatedAt" | "status" | "paidAmount"
  >,
  eventStatus: EventStatus,
): boolean {
  return (
    isInvalidated(invitation) &&
    eventStatus !== "finished" &&
    !isRefundPending(invitation.status, invitation)
  );
}

// ============================================================
// 絞り込み（searchParams）
// ============================================================

export const INVITATION_FILTERS = [
  "all",
  "pending",
  "accepted",
  "declined",
  "unpaid",
  "refund",
] as const;
export type InvitationFilter = (typeof INVITATION_FILTERS)[number];

export const invitationFilterLabels: Record<InvitationFilter, string> = {
  all: "すべて",
  pending: "未回答",
  accepted: "出席",
  declined: "欠席",
  unpaid: "未払い",
  refund: "返金待ち",
};

/** 発行者の絞り込みで、メンバーが削除された招待を指す値 */
export const REMOVED_ISSUER = "removed";

export type InvitationQuery = {
  filter: InvitationFilter;
  /** 発行者（memberId、削除済みは REMOVED_ISSUER）。null は全員 */
  issuer: string | null;
  /** 名前で探す */
  q: string;
};

type RawQuery = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** URL の値を読む。知らない値は既定（すべて・全員・空）に倒す */
export function parseInvitationQuery(raw: RawQuery): InvitationQuery {
  const filter = first(raw.filter);
  const issuer = first(raw.issuer)?.trim();
  return {
    filter: (INVITATION_FILTERS as readonly string[]).includes(filter ?? "")
      ? (filter as InvitationFilter)
      : "all",
    issuer: issuer ? issuer : null,
    q: first(raw.q)?.trim() ?? "",
  };
}

/**
 * 一覧で効かせるクエリ。URL を読み、見ている人と手元の行に合わせて直す。
 * - 発行者の絞り込みは主催者だけ。出演者には効かせない（自分の発行分しかない）
 * - 手元の行に無い発行者（消えたメンバー・打ち間違い）は「全員」に倒す。表示の「全員」と中身をそろえる
 * - 出欠・お金の絞り込みと検索は誰にでも効かせる（ホームの ?filter=unpaid|refund を出演者も受ける）
 */
export function selectInvitationQuery(
  raw: RawQuery,
  {
    role,
    rows,
  }: {
    role: MemberRole;
    rows: Pick<AdminInvitationInput, "memberId">[];
  },
): InvitationQuery {
  const query = parseInvitationQuery(raw);
  const knownIssuer =
    role === "organizer" &&
    query.issuer !== null &&
    rows.some((row) => issuerKey(row) === query.issuer);
  return { ...query, issuer: knownIssuer ? query.issuer : null };
}

/** 既定の値を省いたクエリ文字列（先頭の ? なし） */
export function invitationQueryString(query: InvitationQuery): string {
  const params = new URLSearchParams();
  if (query.filter !== "all") params.set("filter", query.filter);
  if (query.issuer) params.set("issuer", query.issuer);
  if (query.q) params.set("q", query.q);
  return params.toString();
}

export function issuerKey(invitation: Pick<AdminInvitationInput, "memberId">) {
  return invitation.memberId ?? REMOVED_ISSUER;
}

export function matchesInvitationFilter(
  invitation: AdminInvitationInput,
  filter: InvitationFilter,
  fees: FeeSettings,
): boolean {
  const attendance = selectAttendance(invitation);
  switch (filter) {
    case "all":
      return true;
    case "pending":
    case "accepted":
    case "declined":
      return attendance === filter;
    case "unpaid":
    case "refund":
      return selectInvitationMoney(invitation, fees).mark === filter;
  }
}

/** 全角・半角、大文字・小文字、空白の違いを無視して比べるための形 */
function normalize(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
}

/** 検索語が宛名・メール・同伴者の名前のどれかに含まれるか */
export function matchesInvitationKeyword(
  invitation: Pick<
    AdminInvitationInput,
    "guestName" | "companionNames" | "guestEmail"
  >,
  q: string,
): boolean {
  const needle = normalize(q);
  if (!needle) return true;
  return [
    invitation.guestName,
    invitation.guestEmail,
    ...invitation.companionNames,
  ].some((value) => value !== null && normalize(value).includes(needle));
}

/** 絞り込んだ行を新しい順に並べる */
export function filterInvitations<T extends AdminInvitationInput>(
  invitations: T[],
  query: InvitationQuery,
  fees: FeeSettings,
): T[] {
  return invitations
    .filter(
      (invitation) =>
        (query.issuer === null || issuerKey(invitation) === query.issuer) &&
        matchesInvitationFilter(invitation, query.filter, fees) &&
        matchesInvitationKeyword(invitation, query.q),
    )
    .sort((a, b) => b.createdAt - a.createdAt);
}

/** チップの件数。発行者の絞り込みだけを効かせ、名前検索は数に入れない */
export function countInvitationFilters(
  invitations: AdminInvitationInput[],
  issuer: string | null,
  fees: FeeSettings,
): Record<InvitationFilter, number> {
  const scoped =
    issuer === null
      ? invitations
      : invitations.filter((invitation) => issuerKey(invitation) === issuer);
  const counts = Object.fromEntries(
    INVITATION_FILTERS.map((filter) => [filter, 0]),
  ) as Record<InvitationFilter, number>;
  for (const invitation of scoped) {
    for (const filter of INVITATION_FILTERS) {
      if (matchesInvitationFilter(invitation, filter, fees)) {
        counts[filter] += 1;
      }
    }
  }
  return counts;
}

export type IssuerOption = { key: string; label: string; count: number };

/** 発行者の選択肢。発行の多い順、削除されたメンバーの分は 1 つにまとめて最後に置く */
export function selectIssuerOptions(
  invitations: AdminInvitationInput[],
): IssuerOption[] {
  const map = new Map<string, IssuerOption>();
  for (const invitation of invitations) {
    const key = issuerKey(invitation);
    const current = map.get(key);
    if (current) {
      current.count += 1;
    } else {
      map.set(key, {
        key,
        label:
          key === REMOVED_ISSUER
            ? "削除済みのメンバー"
            : invitation.inviterDisplayName,
        count: 1,
      });
    }
  }
  return [...map.values()].sort((a, b) => {
    if (a.key === REMOVED_ISSUER) return 1;
    if (b.key === REMOVED_ISSUER) return -1;
    return b.count - a.count || a.label.localeCompare(b.label, "ja");
  });
}

// ============================================================
// 発表会全体の集計（1 行）
// ============================================================

/** 「出席 28 名 / 40 席（残り 12 席）・未回答 4 組・欠席 2 組」 */
export function formatEventWideSummary({
  attendees,
  totalSeats,
  pendingGroups,
  declinedGroups,
}: {
  attendees: number;
  /** null は無制限 */
  totalSeats: number | null;
  pendingGroups: number;
  declinedGroups: number;
}): string {
  const seats =
    totalSeats === null
      ? `出席 ${attendees} 名（座席は無制限）`
      : `出席 ${attendees} 名 / ${totalSeats} 席（残り ${Math.max(0, totalSeats - attendees)} 席）`;
  return `${seats}・未回答 ${pendingGroups} 組・欠席 ${declinedGroups} 組`;
}
