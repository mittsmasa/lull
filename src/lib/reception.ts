/**
 * 受付（M9）の判定と変換。画面の出し分け・検索・人単位への展開・エラー文言を
 * 純関数に集め、受付の画面（reception/_components）とサーバー action の両方から引く。
 */
import type { EventStatus } from "@/db/schema";
import {
  type Billing,
  calcBilling,
  calcDue,
  type FeeSettings,
  isFullyPaid,
  isPaid,
  type PaymentRecord,
} from "./payment";
import type { ReceptionRosterItem } from "./queries/invitations";

// ============================================================
// エラー（照会・記録）
// ============================================================

export type ReceptionErrorCode =
  | "forbidden"
  | "not_started"
  | "invalid_qr"
  | "other_event"
  | "invalidated"
  | "pending"
  | "declined"
  | "not_found"
  | "not_accepted"
  | "companion_required"
  | "companion_not_found";

/** 何が起きたか（見出し）と、受付がその場ですること（2 行目） */
export const receptionErrorCopy: Record<
  ReceptionErrorCode,
  { title: string; hint: string }
> = {
  forbidden: {
    title: "権限がありません",
    hint: "この発表会の主催者か出演者のアカウントで開いてください。",
  },
  not_started: {
    title: "受付は開催を始めてから使えます",
    hint: "主催者がホームで「開催を始める」を押してください。",
  },
  invalid_qr: {
    title: "無効な QR コードです",
    hint: "招待状の画面の QR か確かめてもらってください。読めなければ名前で探します。",
  },
  other_event: {
    title: "この QR コードは別の発表会のものです",
    hint: "招待状の発表会名を確かめてもらってください。",
  },
  invalidated: {
    title: "この招待は無効化されています",
    hint: "主催者に確認してください。",
  },
  pending: {
    title: "この招待はまだ出欠の回答がありません",
    hint: "その場で招待状から回答してもらってください。開催中も回答できます。",
  },
  declined: {
    title: "この招待は欠席で回答されています",
    hint: "出席したい場合は主催者が出欠を変更できます。",
  },
  not_found: {
    title: "招待が見つかりません",
    hint: "画面を最新にしてから、もう一度探してください。",
  },
  not_accepted: {
    title: "出席が確定していない招待には来場を記録できません",
    hint: "出席したい場合は主催者が出欠を変更できます。",
  },
  companion_required: {
    title: "同伴者IDが必要です",
    hint: "画面を最新にしてから、もう一度記録してください。",
  },
  companion_not_found: {
    title: "同伴者が見つかりません",
    hint: "画面を最新にしてから、もう一度記録してください。",
  },
};

/** 招待状の QR（`/i/<token>` を含む URL）から token を取り出す。Lull の QR でなければ null */
export function extractInvitationToken(scanned: string): string | null {
  const match = scanned.match(/\/i\/([A-Za-z0-9_-]+)/);
  return match ? match[1] : null;
}

/**
 * 連続読み取りの二重記録よけ。カメラは同じ QR を毎フレーム読むため、直前と同じものを
 * 見続けている間（最後に見てから windowMs 未満）は無視する。見るたびに時刻を更新する。
 */
export type ScanGate = { key: string; at: number } | null;

export function passScanGate(
  prev: ScanGate,
  key: string,
  now: number,
  windowMs = 3000,
): { ignore: boolean; gate: ScanGate } {
  const ignore = prev !== null && prev.key === key && now - prev.at < windowMs;
  return { ignore, gate: { key, at: now } };
}

// ============================================================
// カメラのエラー（デザインに無い状態。照会エラーと同じ型で重ねる）
// ============================================================

export type CameraErrorKind = "unsupported" | "denied" | "missing" | "failed";

export function classifyCameraError(err: unknown): CameraErrorKind {
  const text =
    typeof err === "string"
      ? err
      : err instanceof Error
        ? `${err.name} ${err.message}`
        : "";
  if (/NotAllowedError|PermissionDenied|Permission denied/i.test(text)) {
    return "denied";
  }
  if (
    /NotFoundError|Requested device not found|OverconstrainedError/i.test(text)
  ) {
    return "missing";
  }
  if (/not supported|NotSupportedError|getUserMedia/i.test(text)) {
    return "unsupported";
  }
  return "failed";
}

export const cameraErrorCopy: Record<
  CameraErrorKind,
  { title: string; hint: string; retry: boolean }
> = {
  unsupported: {
    title: "このブラウザではカメラを使えません",
    hint: "名前で探して記録してください。Safari か Chrome で開くと QR を読めます。",
    retry: false,
  },
  denied: {
    title: "カメラの使用が許可されていません",
    hint: "ブラウザか端末の設定でカメラを許可してから、もう一度試してください。名前で探すこともできます。",
    retry: true,
  },
  missing: {
    title: "カメラが見つかりません",
    hint: "カメラの付いた端末で開くか、名前で探して記録してください。",
    retry: true,
  },
  failed: {
    title: "カメラを起動できませんでした",
    hint: "ほかのアプリがカメラを使っていないか確かめて、もう一度試してください。",
    retry: true,
  },
};

// ============================================================
// 招待（グループ）の見せ方
// ============================================================

/** 「山田 太郎 ほか 2 名」 */
export function groupTitle(
  guestName: string | null,
  companionCount: number,
): string {
  const name = guestName ?? "名前未登録";
  return companionCount > 0 ? `${name} ほか ${companionCount} 名` : name;
}

/** 来場を記録できる招待か（出席の回答があり、無効化されていない） */
export function isRecordable(item: ReceptionRosterItem): boolean {
  return item.status === "accepted" && !item.invalidated;
}

/** 記録できない理由。記録できるなら null。無効化は欠席より先に見る（無効化すると欠席になるため） */
export function rosterBlockCode(
  item: ReceptionRosterItem,
): "invalidated" | "pending" | "declined" | null {
  if (item.invalidated) return "invalidated";
  if (item.status === "pending") return "pending";
  if (item.status === "declined") return "declined";
  return null;
}

/** 招待の来場の進み具合（本人 + 同伴者） */
export function countArrived(item: ReceptionRosterItem): {
  arrived: number;
  total: number;
} {
  return {
    arrived:
      (item.checkedIn ? 1 : 0) +
      item.companions.filter((c) => c.checkedIn).length,
    total: 1 + item.companions.length,
  };
}

export type GroupPayment = {
  billing: Billing;
  record: PaymentRecord;
  paid: boolean;
  fullyPaid: boolean;
  /** まだ受け取っていない額（過受領は 0） */
  due: number;
};

/** 請求は保存値でなく現在の設定と回答から出す（サーバーと同じ calcBilling） */
export function rosterPayment(
  item: ReceptionRosterItem,
  fees: FeeSettings,
): GroupPayment {
  const billing = calcBilling(fees, {
    status: item.status,
    companionCount: item.companions.length,
    afterPartyAttendance: item.afterPartyAttendance,
    afterPartyCompanionCount: item.companions.filter(
      (c) => c.afterPartyAttending,
    ).length,
  });
  const record: PaymentRecord = {
    paidAt: item.paidAt,
    paidMethod: item.paidMethod,
    paidAmount: item.paidAmount,
  };
  return {
    billing,
    record,
    paid: isPaid(record),
    fullyPaid: isFullyPaid(record, billing.total),
    due: calcDue(record, billing.total),
  };
}

export type CheckInTarget =
  | { type: "guest" }
  | { type: "companion"; id: string };

export type GroupPerson = {
  key: string;
  target: CheckInTarget;
  name: string;
  isGuest: boolean;
  /** 懇親会に出るか。懇親会が無い会では null */
  afterParty: boolean | null;
  checkedIn: boolean;
  checkedInAt: number | null;
};

export type GroupView = {
  invitationId: string;
  title: string;
  guestName: string;
  inviter: string;
  persons: GroupPerson[];
  /** まだ来場の記録がない人数 */
  remaining: number;
  payment: GroupPayment;
};

export function buildGroup(
  item: ReceptionRosterItem,
  fees: FeeSettings,
): GroupView {
  const guestName = item.guestName ?? "名前未登録";
  const persons: GroupPerson[] = [
    {
      key: "guest",
      target: { type: "guest" },
      name: guestName,
      isGuest: true,
      afterParty: fees.afterPartyEnabled
        ? item.afterPartyAttendance === "attending"
        : null,
      checkedIn: item.checkedIn,
      checkedInAt: item.checkedInAt,
    },
    ...item.companions.map((c) => ({
      key: c.id,
      target: { type: "companion", id: c.id } as const,
      name: c.name,
      isGuest: false,
      // 本人が懇親会に出ないとき、同伴者だけ出ることはない
      afterParty: fees.afterPartyEnabled
        ? item.afterPartyAttendance === "attending" && c.afterPartyAttending
        : null,
      checkedIn: c.checkedIn,
      checkedInAt: c.checkedInAt,
    })),
  ];
  return {
    invitationId: item.id,
    title: groupTitle(item.guestName, item.companions.length),
    guestName,
    inviter: item.inviterDisplayName,
    persons,
    remaining: persons.filter((p) => !p.checkedIn).length,
    payment: rosterPayment(item, fees),
  };
}

// ============================================================
// 名前で探す（K7: 欠席・未回答・無効も薄く出す）
// ============================================================

/** 空白（全角含む）を除き、小文字にそろえる */
function normalize(text: string): string {
  return text.replace(/[\s　]+/g, "").toLowerCase();
}

export type SearchHit = {
  item: ReceptionRosterItem;
  blockCode: "invalidated" | "pending" | "declined" | null;
  arrived: number;
  total: number;
  /** 未払いがあるか（記録できる招待だけ） */
  unpaid: boolean;
};

/**
 * 本人名か同伴者名の部分一致。空の検索語は何も返さない。
 * 記録できる招待を先に、同じ組の中は元の並びを保つ。
 */
export function searchRoster(
  roster: ReceptionRosterItem[],
  query: string,
  fees: FeeSettings,
): SearchHit[] {
  const q = normalize(query);
  if (q === "") return [];
  const hits = roster
    .filter(
      (item) =>
        normalize(item.guestName ?? "").includes(q) ||
        item.companions.some((c) => normalize(c.name).includes(q)),
    )
    .map((item): SearchHit => {
      const blockCode = rosterBlockCode(item);
      return {
        item,
        blockCode,
        ...countArrived(item),
        unpaid: blockCode === null && rosterPayment(item, fees).due > 0,
      };
    });
  return [
    ...hits.filter((h) => h.blockCode === null),
    ...hits.filter((h) => h.blockCode !== null),
  ];
}

// ============================================================
// 終了後の後追い（人単位）
// ============================================================

export type Attendee = {
  key: string;
  invitationId: string;
  target: CheckInTarget;
  name: string;
  /** 同伴者なら本人の名前（「佐藤 和子 さんの同伴」） */
  companionOf: string | null;
  inviter: string;
  checkedIn: boolean;
  checkedInAt: number | null;
};

/** 記録できる招待を本人と同伴者の 1 人 1 行に平らにする */
export function flattenAttendees(roster: ReceptionRosterItem[]): Attendee[] {
  return roster.filter(isRecordable).flatMap((item) => {
    const guestName = item.guestName ?? "名前未登録";
    return [
      {
        key: `${item.id}:guest`,
        invitationId: item.id,
        target: { type: "guest" } as const,
        name: guestName,
        companionOf: null,
        inviter: item.inviterDisplayName,
        checkedIn: item.checkedIn,
        checkedInAt: item.checkedInAt,
      },
      ...item.companions.map((c) => ({
        key: `${item.id}:${c.id}`,
        invitationId: item.id,
        target: { type: "companion", id: c.id } as const,
        name: c.name,
        companionOf: guestName,
        inviter: item.inviterDisplayName,
        checkedIn: c.checkedIn,
        checkedInAt: c.checkedInAt,
      })),
    ];
  });
}

/** 検索語が空なら未来場の人だけ、あれば記録済みも含めて名前で絞る */
export function filterAttendees(
  attendees: Attendee[],
  query: string,
): Attendee[] {
  const q = normalize(query);
  if (q === "") return attendees.filter((a) => !a.checkedIn);
  return attendees.filter((a) => normalize(a.name).includes(q));
}

// ============================================================
// 一覧の更新
// ============================================================

/** 記録・取り消しの結果を一覧へ反映する。at は記録した時刻（取り消しは無視） */
export function applyCheckIn(
  roster: ReceptionRosterItem[],
  invitationId: string,
  targets: CheckInTarget[],
  checkedIn: boolean,
  at: number | null,
): ReceptionRosterItem[] {
  const ts = checkedIn ? at : null;
  return roster.map((item) => {
    if (item.id !== invitationId) return item;
    const guest = targets.some((t) => t.type === "guest");
    const companionIds = new Set(
      targets.flatMap((t) => (t.type === "companion" ? [t.id] : [])),
    );
    return {
      ...item,
      ...(guest ? { checkedIn, checkedInAt: ts } : {}),
      companions: item.companions.map((c) =>
        companionIds.has(c.id) ? { ...c, checkedIn, checkedInAt: ts } : c,
      ),
    };
  });
}

/** 照会で得た招待を一覧に入れる（ページを開いた後に回答した人も記録できるように） */
export function upsertRosterItem(
  roster: ReceptionRosterItem[],
  next: ReceptionRosterItem,
): ReceptionRosterItem[] {
  return roster.some((item) => item.id === next.id)
    ? roster.map((item) => (item.id === next.id ? next : item))
    : [...roster, next];
}

// ============================================================
// この端末で記録した人（セッション内だけ。リロードで消える）
// ============================================================

export type DeviceRecord = {
  id: string;
  invitationId: string;
  /** 「山田 太郎 ほか 1 名」 */
  label: string;
  at: number;
  targets: CheckInTarget[];
};

/** 記録した人の名前を 1 行にする。2 人以上なら先頭の名前に「ほか n 名」 */
export function recordLabel(names: string[]): string {
  if (names.length === 0) return "";
  return names.length === 1
    ? names[0]
    : `${names[0]} ほか ${names.length - 1} 名`;
}

/** 記録した直後のトースト。「来場を記録」→「記録しました」で言葉をそろえる */
export function recordedMessage(names: string[]): string {
  if (names.length <= 1) return `${names[0] ?? ""}さんの来場を記録しました`;
  return `${names[0]}さんほか ${names.length - 1} 名の来場を記録しました`;
}

// ============================================================
// 画面の出し分け
// ============================================================

/** 開催中はカメラ、終了後は未来場の一覧から始める。それ以外は受付を開けない */
export function receptionMode(
  status: EventStatus,
): "live" | "followup" | "closed" {
  if (status === "ongoing") return "live";
  if (status === "finished") return "followup";
  return "closed";
}

export type GroupNotice = { kind: "already"; name: string; at: number };

export type ReceptionUi = {
  /** 左の列（モバイルでは画面全体）: カメラ・名前検索・後追いの一覧 */
  left: "camera" | "search" | "followup";
  /** 右のパネル（モバイルでは画面全体）: 開いている招待 */
  group: { invitationId: string; notice: GroupNotice | null } | null;
  /** 決済 QR を出しているか（group を開いているときだけ） */
  payQr: boolean;
};

export function initialUi(status: EventStatus): ReceptionUi {
  return {
    left: receptionMode(status) === "followup" ? "followup" : "camera",
    group: null,
    payQr: false,
  };
}

export type UiAction =
  | { type: "openSearch" }
  | { type: "closeSearch" }
  | { type: "openCamera" }
  | { type: "openGroup"; invitationId: string; notice: GroupNotice | null }
  | { type: "nextPerson" }
  | { type: "setPayQr"; open: boolean };

/**
 * 画面の移り変わり。モバイルは 1 つずつ、PC は左右を同時に出すため、
 * モバイルでは招待を開くと左を最初に戻し、検索を開くと招待を閉じる。
 */
export function reduceUi(
  ui: ReceptionUi,
  action: UiAction,
  ctx: { status: EventStatus; isDesktop: boolean },
): ReceptionUi {
  const base = initialUi(ctx.status).left;
  switch (action.type) {
    case "openSearch":
      return {
        left: "search",
        group: ctx.isDesktop ? ui.group : null,
        payQr: ctx.isDesktop ? ui.payQr : false,
      };
    case "closeSearch":
      return { ...ui, left: base };
    case "openCamera":
      return {
        left: "camera",
        group: ctx.isDesktop ? ui.group : null,
        payQr: ctx.isDesktop ? ui.payQr : false,
      };
    case "openGroup":
      return {
        left: ctx.isDesktop ? ui.left : ui.left === "search" ? base : ui.left,
        group: { invitationId: action.invitationId, notice: action.notice },
        payQr: false,
      };
    case "nextPerson":
      return {
        left: ctx.isDesktop && ui.left === "search" ? ui.left : base,
        group: null,
        payQr: false,
      };
    case "setPayQr": {
      const payQr = ui.group !== null && action.open;
      return payQr === ui.payQr ? ui : { ...ui, payQr };
    }
  }
}

export type MobileView = "scan" | "search" | "followup" | "group" | "payqr";

/** モバイルで 1 画面に出すもの */
export function mobileView(ui: ReceptionUi): MobileView {
  if (ui.group) return ui.payQr ? "payqr" : "group";
  if (ui.left === "camera") return "scan";
  return ui.left;
}

/**
 * カメラを動かすか。モバイルは読み取り待ちの画面だけ。
 * PC は招待を開いていても読み続ける（次の QR で入れ替わる）が、決済 QR の間は止める。
 */
export function isCameraActive(ui: ReceptionUi, isDesktop: boolean): boolean {
  if (ui.left !== "camera") return false;
  if (isDesktop) return !ui.payQr;
  return ui.group === null;
}
