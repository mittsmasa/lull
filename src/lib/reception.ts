/**
 * 受付（M9）の判定と変換。画面の出し分け・検索・人単位への展開・エラー文言を
 * 純関数に集め、受付の画面（reception/_components）とサーバー action の両方から引く。
 *
 * 言葉の表（コード上の名前。画面の文言は「来場を記録」「受領を記録」のまま）
 *
 * | 語                  | 意味                                                          |
 * |---------------------|---------------------------------------------------------------|
 * | checkIn…            | 来場の記録。人（本人 / 同伴者）単位。取り消せる（undo）       |
 * | checkedIn…          | 来場を記録し終えた状態・その結果                              |
 * | DeviceCheckIn       | この端末で記録した来場（セッション内だけ）                    |
 * | receive… / payment… | 会費の受領。招待単位。受付では取り消せない                    |
 * | PaymentRecord       | 受領の保存値（paidAt / paidMethod / paidAmount。lib/payment） |
 * | pay（PayQrState）   | 決済 QR を出して入金を待つ流れ                                |
 * | select…             | 一覧や状態から画面に出す形を作る純関数                        |
 * | roster              | 受付が持つ招待の一覧（画面の正）                              |
 *
 * 「記録（record）」は来場と受領の両方に読めるため、名前には使わない。
 */
import type { EventStatus, MemberRole } from "@/db/schema";
import { canCheckIn, canReceivePayment } from "./event-status";
import { formatEpochTime } from "./format";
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
// 一覧に載せる範囲（サーバーで決める）
// ============================================================

/**
 * 受付の一覧に、出席以外（未回答・欠席・無効）の招待をどこまで載せるか。
 * - all: 会のすべての招待
 * - own: 自分が発行した招待だけ（出席の招待は発行者によらず全員分を載せる）
 */
export type RosterScope = "all" | "own";

/**
 * 役割と段階から一覧の範囲を決める。方針はここだけで決める。
 * - 開催中: 主催者も出演者も all（当日の受付は誰が立っても全員分を引けるように）
 * - 終了後: 主催者は all、出演者は own（後追いの記録に要る出席の人は全員分）
 * 開催前はページが一覧を取らない（ここには来ない。来ても狭い own にする）
 */
export function receptionRosterScope(
  role: MemberRole,
  status: EventStatus,
): RosterScope {
  if (role === "organizer") return "all";
  return canReceivePayment(status) ? "all" : "own";
}

// ============================================================
// エラー（照会・来場の記録・受領）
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
  | "companion_not_found"
  | "not_receivable"
  | "nothing_to_receive"
  | "already_paid"
  | "checkout_unavailable";

/** 照会したゲストの名前と招待者（照会のエラーで、誰の招待かを見せる） */
export type ScannedGuest = {
  guestName: string | null;
  inviterDisplayName: string;
};

/**
 * 受付の action が返すエラー。成否は ok で分ける。画面は code で文言（見出しと受付がすること）を引く。
 * error は見出しと同じ文（ログ・トースト用。checkout_unavailable だけ決済側の理由）。
 * 照会のエラーは相手の氏名と招待者を who で返す（別の会の招待では返さない）
 */
export type ReceptionError = {
  ok: false;
  code: ReceptionErrorCode;
  error: string;
  who?: ScannedGuest;
};

export function receptionError(
  code: ReceptionErrorCode,
  who?: ScannedGuest,
): ReceptionError {
  return {
    ok: false,
    code,
    error: receptionErrorCopy[code].title,
    ...(who ? { who } : {}),
  };
}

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
    title: "この招待は出席が確定していません",
    hint: "出席したい場合は主催者が出欠を変更できます。",
  },
  companion_required: {
    title: "同伴者を特定できませんでした",
    hint: "画面を最新にしてから、もう一度記録してください。",
  },
  companion_not_found: {
    title: "同伴者が見つかりません",
    hint: "画面を最新にしてから、もう一度記録してください。",
  },
  not_receivable: {
    title: "会費の受領は開催中のイベントでのみ記録できます",
    hint: "終了後の受領は招待の画面で入金済みにしてください。",
  },
  nothing_to_receive: {
    title: "受領する金額がありません",
    hint: "画面を最新にして、請求額を確かめてください。",
  },
  already_paid: {
    title: "すでに全額受領済みです",
    hint: "画面を最新にすると受領済みと表示されます。",
  },
  checkout_unavailable: {
    title: "決済 QR を準備できませんでした",
    hint: "もう一度試すか、電子決済で受け取った記録にしてください。",
  },
};

/** 通信できなかった（action に届かなかった）ときの文言。操作ごとに見出しを変え、2 行目はそろえる */
export const networkErrorCopy = {
  lookup: {
    title: "照会できませんでした",
    hint: "通信を確かめて、もう一度 QR を読んでください。",
  },
  checkIn: {
    title: "記録できませんでした",
    hint: "通信を確かめて、もう一度押してください。",
  },
  undo: {
    title: "取り消せませんでした",
    hint: "通信を確かめて、もう一度押してください。",
  },
  receive: {
    title: "受領を記録できませんでした",
    hint: "通信を確かめて、もう一度押してください。",
  },
  checkout: {
    title: "決済 QR を準備できませんでした",
    hint: "通信を確かめて、もう一度押してください。",
  },
} as const satisfies Record<string, { title: string; hint: string }>;

/** 招待状の QR（`/i/<token>` を含む URL）から token を取り出す。Lull の QR でなければ null */
export function extractInvitationToken(scanned: string): string | null {
  const match = scanned.match(/\/i\/([A-Za-z0-9_-]+)/);
  return match ? match[1] : null;
}

/**
 * 連続読み取りの二重記録よけ。カメラは同じ QR を毎フレーム読むため、直前と同じものを
 * 見続けている間（最後に見てから windowMs 未満）は無視する。見るたびに時刻を更新する。
 * 照会に失敗した QR は retryAt まで無視し、その後は見せたままでも照会し直す。
 */
export type ScanGate = { key: string; at: number; retryAt?: number } | null;

export function passScanGate(
  prev: ScanGate,
  key: string,
  now: number,
  windowMs = 3000,
): { ignore: boolean; gate: ScanGate } {
  if (prev?.retryAt !== undefined && prev.key === key) {
    // 失敗のあとは見続けても待ち時間を延ばさない
    return now < prev.retryAt
      ? { ignore: true, gate: prev }
      : { ignore: false, gate: { key, at: now } };
  }
  const ignore = prev !== null && prev.key === key && now - prev.at < windowMs;
  return { ignore, gate: { key, at: now } };
}

/** 照会に失敗した QR を、retryMs たってから読み直せるようにする */
export function failScanGate(
  key: string,
  now: number,
  retryMs = 3000,
): ScanGate {
  return { key, at: now, retryAt: now + retryMs };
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
export function acceptsCheckIn(item: ReceptionRosterItem): boolean {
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
  /** 受領の保存値 */
  received: PaymentRecord;
  paid: boolean;
  fullyPaid: boolean;
  /** まだ受け取っていない額（過受領は 0） */
  due: number;
};

/** 請求は保存値でなく現在の設定と回答から出す（サーバーと同じ calcBilling） */
export function selectGroupPayment(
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
  const received: PaymentRecord = {
    paidAt: item.paidAt,
    paidMethod: item.paidMethod,
    paidAmount: item.paidAmount,
  };
  return {
    billing,
    received,
    paid: isPaid(received),
    fullyPaid: isFullyPaid(received, billing.total),
    due: calcDue(received, billing.total),
  };
}

export type CheckInTarget =
  | { type: "guest" }
  | { type: "companion"; id: string };

/**
 * 来場の記録の送信中を表すキー（招待 + 人）。グループ表示と後追いの一覧で同じ値になる
 * ので、どちらから押しても同じ人の二重送信を止められる
 */
export function checkInKey(invitationId: string, target: CheckInTarget) {
  return `${invitationId}:${target.type === "guest" ? "guest" : target.id}`;
}

/** 「残り n 名の来場を記録」（一括）の送信中キー */
export function bulkCheckInKey(invitationId: string) {
  return `${invitationId}:bulk`;
}

/** 来場を記録する 1 人（記録の操作に渡す最小の形） */
export type CheckInPerson = {
  /** checkInKey */
  key: string;
  target: CheckInTarget;
  name: string;
};

export type GroupPerson = CheckInPerson & {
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

export function selectGroup(
  item: ReceptionRosterItem,
  fees: FeeSettings,
): GroupView {
  const guestName = item.guestName ?? "名前未登録";
  const persons: GroupPerson[] = [
    {
      key: checkInKey(item.id, { type: "guest" }),
      target: { type: "guest" },
      name: guestName,
      afterParty: fees.afterPartyEnabled
        ? item.afterPartyAttendance === "attending"
        : null,
      checkedIn: item.checkedIn,
      checkedInAt: item.checkedInAt,
    },
    ...item.companions.map((c) => {
      const target = { type: "companion", id: c.id } as const;
      return {
        key: checkInKey(item.id, target),
        target,
        name: c.name,
        // 本人が懇親会に出ないとき、同伴者だけ出ることはない
        afterParty: fees.afterPartyEnabled
          ? item.afterPartyAttendance === "attending" && c.afterPartyAttending
          : null,
        checkedIn: c.checkedIn,
        checkedInAt: c.checkedInAt,
      };
    }),
  ];
  return {
    invitationId: item.id,
    title: groupTitle(item.guestName, item.companions.length),
    guestName,
    inviter: item.inviterDisplayName,
    persons,
    remaining: persons.filter((p) => !p.checkedIn).length,
    payment: selectGroupPayment(item, fees),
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
        unpaid: blockCode === null && selectGroupPayment(item, fees).due > 0,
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

export type Attendee = CheckInPerson & {
  invitationId: string;
  /** 同伴者なら本人の名前（「佐藤 和子 さんの同伴」） */
  companionOf: string | null;
  inviter: string;
  checkedIn: boolean;
  checkedInAt: number | null;
};

/** 記録できる招待を本人と同伴者の 1 人 1 行に平らにする */
export function flattenAttendees(roster: ReceptionRosterItem[]): Attendee[] {
  return roster.filter(acceptsCheckIn).flatMap((item) => {
    const guestName = item.guestName ?? "名前未登録";
    const guest = { type: "guest" } as const;
    return [
      {
        key: checkInKey(item.id, guest),
        invitationId: item.id,
        target: guest,
        name: guestName,
        companionOf: null,
        inviter: item.inviterDisplayName,
        checkedIn: item.checkedIn,
        checkedInAt: item.checkedInAt,
      },
      ...item.companions.map((c) => {
        const target = { type: "companion", id: c.id } as const;
        return {
          key: checkInKey(item.id, target),
          invitationId: item.id,
          target,
          name: c.name,
          companionOf: guestName,
          inviter: item.inviterDisplayName,
          checkedIn: c.checkedIn,
          checkedInAt: c.checkedInAt,
        };
      }),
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

/** 来場の記録・取り消しの結果を一覧へ反映する。at は記録した時刻（取り消しは無視） */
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
// この端末で記録した来場（セッション内だけ。リロードで消える）
// ============================================================

export type DeviceCheckIn = {
  id: string;
  invitationId: string;
  /** 記録した時刻（サーバーの checkedInAt） */
  at: number;
  /** この記録で来場にした人 */
  persons: { target: CheckInTarget; name: string }[];
};

/**
 * この端末の記録を一覧と突き合わせる。一覧で今も「その時刻に来場済み」の人だけを残し、
 * 誰も残らない記録は外す。どこで取り消しても（グループ表示・後追い・トースト）、
 * 取り消したあと別の時刻で記録し直しても、古い記録から新しい来場を消さない
 */
export function selectDeviceCheckIns(
  checkIns: DeviceCheckIn[],
  roster: ReceptionRosterItem[],
): DeviceCheckIn[] {
  const byId = new Map(roster.map((item) => [item.id, item]));
  return checkIns.flatMap((checkIn) => {
    const item = byId.get(checkIn.invitationId);
    if (!item) return [];
    const persons = checkIn.persons.filter(({ target }) => {
      const state =
        target.type === "guest"
          ? item
          : item.companions.find((c) => c.id === target.id);
      return state?.checkedIn === true && state.checkedInAt === checkIn.at;
    });
    if (persons.length === 0) return [];
    return persons.length === checkIn.persons.length
      ? [checkIn]
      : [{ ...checkIn, persons }];
  });
}

/** 記録した人の名前を 1 行にする。2 人以上なら先頭の名前に「ほか n 名」 */
export function checkInLabel(names: string[]): string {
  if (names.length === 0) return "";
  return names.length === 1
    ? names[0]
    : `${names[0]} ほか ${names.length - 1} 名`;
}

/** 記録した直後のトースト。「来場を記録」→「記録しました」で言葉をそろえる */
export function checkedInMessage(names: string[]): string {
  if (names.length <= 1) return `${names[0] ?? ""}さんの来場を記録しました`;
  return `${names[0]}さんほか ${names.length - 1} 名の来場を記録しました`;
}

/** 押したときにはもう来場済みだった（ほかの端末が先に記録した）。記録は増やさない */
export function alreadyCheckedInMessage(name: string, at: number): string {
  return `${name}さんはすでに来場済みです（${formatEpochTime(at)}）`;
}

// ============================================================
// 決済 QR の流れ（招待を開いている間だけ）
// ============================================================

export type PayQrState =
  | { mode: "idle" }
  | { mode: "creating" }
  /** QR 提示中。exhausted は確認を打ち切ったあと（Checkout の URL 自体はまだ有効） */
  | { mode: "shown"; url: string; exhausted: boolean }
  /** code は決済 QR を作れなかった理由。2 行目（payErrorHint）を引く */
  | { mode: "error"; message: string; code: PayErrorCode };

/** 決済 QR を作れなかった理由。network は action に届かなかった */
export type PayErrorCode = ReceptionErrorCode | "network";

/**
 * 決済 QR を作れなかったときの 2 行目。電子決済での受領を勧めるのは、決済側の理由で
 * 作れなかった（checkout_unavailable）ときだけ。無効化・終了後などは受領も同じ理由で
 * 失敗するため、その理由ごとの受付がすることを出す
 */
export function payErrorHint(code: PayErrorCode): string {
  return code === "network"
    ? networkErrorCopy.checkout.hint
    : receptionErrorCopy[code].hint;
}

export type PayEvent =
  /** 決済 QR を作り始めた */
  | { type: "create" }
  | { type: "created"; url: string }
  | { type: "failed"; message: string; code: PayErrorCode }
  /** 入金確認を打ち切った */
  | { type: "giveUp" }
  /** 打ち切った確認をもう一度始める */
  | { type: "recheck" }
  /** 受け取り終えた・閉じた（未払いのまま戻るも含む） */
  | { type: "close" };

/**
 * 決済 QR の移り変わり。非同期の結果が遅れて届いても、今の状態に合わない出来事は無視する
 * （閉じたあとに「作れた」「打ち切った」が届いても QR を出し直さない）
 */
export function reducePay(pay: PayQrState, event: PayEvent): PayQrState {
  switch (event.type) {
    case "create":
      return pay.mode === "shown" || pay.mode === "creating"
        ? pay
        : { mode: "creating" };
    case "created":
      return pay.mode === "creating"
        ? { mode: "shown", url: event.url, exhausted: false }
        : pay;
    case "failed":
      return pay.mode === "creating"
        ? { mode: "error", message: event.message, code: event.code }
        : pay;
    case "giveUp":
      return pay.mode === "shown" && !pay.exhausted
        ? { ...pay, exhausted: true }
        : pay;
    case "recheck":
      return pay.mode === "shown" && pay.exhausted
        ? { ...pay, exhausted: false }
        : pay;
    case "close":
      return pay.mode === "idle" ? pay : { mode: "idle" };
  }
}

// ============================================================
// 画面の出し分け
// ============================================================

export type ReceptionMode = "live" | "followup" | "closed";

/**
 * 開催中はカメラ、終了後は未来場の一覧から始める。それ以外は受付を開けない。
 * 段階の判定は event-status（canCheckIn / canReceivePayment）に任せる
 */
export function selectReceptionMode(status: EventStatus): ReceptionMode {
  if (!canCheckIn(status)) return "closed";
  return canReceivePayment(status) ? "live" : "followup";
}

export type GroupNotice = { kind: "already"; name: string; at: number };

export type ReceptionUi = {
  /** 左の列（モバイルでは画面全体）: カメラ・名前検索・後追いの一覧 */
  left: "camera" | "search" | "followup";
  /** 右のパネル（モバイルでは画面全体）: 開いている招待と、その決済 QR */
  group: {
    invitationId: string;
    notice: GroupNotice | null;
    pay: PayQrState;
  } | null;
};

export function initialUi(status: EventStatus): ReceptionUi {
  return {
    left: selectReceptionMode(status) === "followup" ? "followup" : "camera",
    group: null,
  };
}

export type UiAction =
  | { type: "openSearch" }
  | { type: "closeSearch" }
  | { type: "openCamera" }
  | { type: "openGroup"; invitationId: string; notice: GroupNotice | null }
  | { type: "nextPerson" }
  /** 開いている招待の決済 QR。別の招待に移ったあとに届いたものは捨てる */
  | { type: "pay"; invitationId: string; event: PayEvent };

/** 決済 QR を出しているか（PC はカメラを止め、モバイルは 1 画面で出す） */
export function isPayQrShown(ui: ReceptionUi): boolean {
  return ui.group?.pay.mode === "shown";
}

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
      return { left: "search", group: ctx.isDesktop ? ui.group : null };
    case "closeSearch":
      return { ...ui, left: base };
    case "openCamera":
      return { left: "camera", group: ctx.isDesktop ? ui.group : null };
    case "openGroup":
      return {
        left: ctx.isDesktop ? ui.left : ui.left === "search" ? base : ui.left,
        group: {
          invitationId: action.invitationId,
          notice: action.notice,
          pay: { mode: "idle" },
        },
      };
    case "nextPerson":
      return {
        left: ctx.isDesktop && ui.left === "search" ? ui.left : base,
        group: null,
      };
    case "pay":
      return applyPayEvent(ui, action.invitationId, action.event);
  }
}

/** 開いている招待の決済 QR を進める。別の招待に移ったあとに届いた出来事は捨てる */
export function applyPayEvent(
  ui: ReceptionUi,
  invitationId: string,
  event: PayEvent,
): ReceptionUi {
  if (ui.group?.invitationId !== invitationId) return ui;
  const pay = reducePay(ui.group.pay, event);
  return pay === ui.group.pay ? ui : { ...ui, group: { ...ui.group, pay } };
}

export type MobileView = "scan" | "search" | "followup" | "group" | "payqr";

/** モバイルで 1 画面に出すもの */
export function selectMobileView(ui: ReceptionUi): MobileView {
  if (ui.group) return isPayQrShown(ui) ? "payqr" : "group";
  if (ui.left === "camera") return "scan";
  return ui.left;
}

/**
 * カメラを動かすか。モバイルは読み取り待ちの画面だけ。
 * PC は招待を開いていても読み続ける（次の QR で入れ替わる）が、決済 QR の間は止める。
 */
export function isCameraActive(ui: ReceptionUi, isDesktop: boolean): boolean {
  if (ui.left !== "camera") return false;
  if (isDesktop) return !isPayQrShown(ui);
  return ui.group === null;
}
