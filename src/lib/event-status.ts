import type { EventStatus } from "@/db/schema";
import { css } from "@/styled-system/css";
import type { SystemStyleObject } from "@/styled-system/types";

/** ステータスの日本語ラベル */
export const statusLabels: Record<EventStatus, string> = {
  draft: "下書き",
  published: "公開中",
  ongoing: "開催中",
  finished: "終了",
};

/** ステータスに対応する状態ラベル（Badge）のバリアント */
export const statusVariants: Record<EventStatus, "yes" | "wait" | "no"> = {
  draft: "wait",
  published: "yes",
  ongoing: "yes",
  finished: "no",
};

/** 段階を進めるボタンのラベル（遷移先の段階で引く）。確認ダイアログの主ボタンは transitionConfirmLabels */
export const transitionLabels: Record<EventStatus, string> = {
  draft: "下書きに戻す",
  published: "招待状を公開する",
  ongoing: "開催を始める",
  finished: "終了する",
};

/** 段階を変える確認ダイアログの主ボタンのラベル（遷移先の段階で引く）。確認のタイトルと同じ動詞にそろえる */
export const transitionConfirmLabels: Record<EventStatus, string> = {
  draft: "下書きに戻す",
  published: "公開する",
  ongoing: "開催を始める",
  finished: "終了する",
};

/** ナビ等で使うステータス・ドットの色 */
export const statusDotStyle: Record<EventStatus, SystemStyleObject> = {
  draft: css.raw({ bg: "line" }),
  published: css.raw({ bg: "wine" }),
  ongoing: css.raw({ bg: "wine" }),
  finished: css.raw({ bg: "rule" }),
};

/**
 * チェックイン操作（QR 照合・実行・取り消し・一括）を受け付けるステータスか。
 * 終了後に判明した来場漏れを後から記録できるよう finished を含む。
 */
export const canCheckIn = (status: EventStatus): boolean =>
  status === "ongoing" || status === "finished";

/** 当日の会費受領を記録できるステータスか。会計は終了とともに締める */
export const canReceivePayment = (status: EventStatus): boolean =>
  status === "ongoing";

/**
 * ゲストの招待を発行・無効化・代理変更できる段階か。招待の画面のボタンと、
 * サーバーの createGuestInvitation・invalidateInvitation・proxyChangeStatus が同じ規則を使う
 */
export const canManageInvitations = (status: EventStatus): boolean =>
  status === "published" || status === "ongoing";

/** 設定（日時・会場・料金など）を編集できる段階か。サーバーの updateEvent もこれで判定する */
export const canEditEvent = (status: EventStatus): boolean =>
  status === "draft" || status === "published";

/** 発表会を削除できる段階か。サーバーの deleteEvent もこれで判定する */
export const canDeleteEvent = (status: EventStatus): boolean =>
  status === "draft" || status === "finished";

// ============================================================
// イベント内のタブ（モバイルの下部タブ・PC のサイドバー）
// ============================================================

export const EVENT_TABS = [
  "home",
  "program",
  "performers",
  "invitations",
  "reception",
] as const;
export type EventTab = (typeof EVENT_TABS)[number];

export const eventTabLabels: Record<EventTab, string> = {
  home: "ホーム",
  program: "プログラム",
  performers: "出演者",
  invitations: "招待",
  reception: "受付",
};

export type EventTabState =
  /** 押せる。note はサイドバーで件数の代わりに出す段階の印（「開催中」「後追い」） */
  | { kind: "open"; note?: string }
  /** 段階のせいで押せない。hint はサイドバーの短い理由、reason は押したときに出す文 */
  | { kind: "locked"; hint: string; reason: string };

/**
 * 段階ごとのタブの押せる / 押せない。
 * - 招待: 公開するまで作れない
 * - 受付: 開催中になるまで開けない。終了後は来場の後追い記録だけ
 *
 * ページ側の判定（招待の発行は公開中・開催中だけ、など）はそのまま残す。
 * ここはナビで先に知らせるための規則
 */
export function selectEventTabState(
  tab: EventTab,
  status: EventStatus,
): EventTabState {
  if (tab === "invitations" && status === "draft") {
    return {
      kind: "locked",
      hint: "公開後",
      reason: "招待状を公開すると、ゲストの招待を作れます。",
    };
  }
  if (tab === "reception") {
    // 受付の段階は canCheckIn / canReceivePayment だけで決める（受付の画面と同じ条件）
    if (!canCheckIn(status)) {
      return {
        kind: "locked",
        hint: "当日",
        reason: "開催を始めると、受付を開けます。",
      };
    }
    return {
      kind: "open",
      note: canReceivePayment(status) ? "開催中" : "後追い",
    };
  }
  return { kind: "open" };
}
