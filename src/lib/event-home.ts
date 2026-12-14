import type { EventStatus, InvitationStatus, MemberRole } from "@/db/schema";
import { eventPath } from "@/lib/event-routes";
import {
  formatDatetimeWeekday,
  formatMonthDay,
  formatYenNumber,
} from "@/lib/format";
import { canViewInvitation, isInvalidated } from "@/lib/invitation-admin";
import { countAfterPartyHeads, type MoneySummary } from "@/lib/payment";
import type { InvitationItem } from "@/lib/queries/invitations";

// イベントのホーム（M3）と一覧（M1）で「何を出すか」を決める純関数。
// 画面の部品は結果を描くだけにし、段階ごとの分岐はここに集める。

export type HomeLink = { href: string; label: string };

export type NextAction = {
  /** 「次にやること」か、終了後の「残っていること」 */
  heading: "次にやること" | "残っていること";
  title: string;
  /** PC だけに出す補足 */
  detail?: string;
  /** 行き先。終了後に何も残っていなければ無い */
  link?: HomeLink & { tone: "primary" | "secondary" };
};

export type NextActionInput = {
  eventId: string;
  status: EventStatus;
  /** 見ている人の役割。下書きを公開できるのは主催者だけ */
  role: MemberRole;
  stats: {
    programCount: number;
    invitationPending: number;
    expectedAttendees: number;
    totalAttendees: number;
    money: Pick<MoneySummary, "refundPendingCount" | "unpaidCount">;
  };
};

/**
 * 段階ごとの「次にやること」。
 * - 下書き → 演目が無ければプログラム。演目が 1 件でもあれば公開へ（予定時刻は任意）。
 *   公開ボタンは画面にあるので行き先は持たず、出演者には主催者の公開を待つと伝える
 * - 公開中 → 招待、開催中 → 受付
 * - 終了 → 返金待ち・未払いがあれば招待（絞り込み済み）、来場漏れだけなら受付の後追い
 */
export function selectNextAction({
  eventId,
  status,
  role,
  stats,
}: NextActionInput): NextAction {
  switch (status) {
    case "draft":
      if (stats.programCount === 0) {
        return {
          heading: "次にやること",
          title: "プログラムを仕上げる",
          detail: "演目はまだありません。プログラムから追加してください。",
          link: {
            href: eventPath(eventId, "program"),
            label: "プログラムへ",
            tone: "primary",
          },
        };
      }
      return role === "organizer"
        ? {
            heading: "次にやること",
            title: "招待状を公開する",
            detail: `演目は ${stats.programCount} 件。公開すると、メンバーがゲストの招待を作れるようになります。`,
          }
        : {
            heading: "次にやること",
            title: "主催者の公開を待つ",
            detail: `演目は ${stats.programCount} 件。公開されると、ゲストの招待を作れるようになります。`,
          };
    case "published":
      return {
        heading: "次にやること",
        title: "ゲストに招待状を届ける",
        detail:
          stats.invitationPending > 0
            ? `未回答が ${stats.invitationPending} 組あります。リンクを送り直すなら招待の一覧から。`
            : undefined,
        link: {
          // 招待の一覧で発行シートを開いた状態にする（M7 が ?new を読む）
          href: eventPath(eventId, "invitations", "new=1"),
          label: "招待を作る",
          tone: "primary",
        },
      };
    case "ongoing":
      return {
        heading: "次にやること",
        title: "来場者を受け付ける",
        link: {
          href: eventPath(eventId, "reception"),
          label: "受付を開く",
          tone: "primary",
        },
      };
    case "finished": {
      const notArrived = Math.max(
        0,
        stats.expectedAttendees - stats.totalAttendees,
      );
      const refund = stats.money.refundPendingCount;
      const unpaid = stats.money.unpaidCount;
      const parts = [
        notArrived > 0 ? `来場漏れ ${notArrived} 名` : null,
        refund > 0 ? `返金待ち ${refund} 組` : null,
        unpaid > 0 ? `未払い ${unpaid} 組` : null,
      ].filter((p): p is string => p !== null);
      if (parts.length === 0) {
        return {
          heading: "残っていること",
          title: "残っていることはありません",
          detail: "この発表会は記録として読めます。",
        };
      }
      return {
        heading: "残っていること",
        title: parts.join("・"),
        detail:
          refund > 0
            ? "返金は決済サービスの管理画面で行い、ここでは入金記録の解除だけを行います。"
            : undefined,
        link:
          refund > 0 || unpaid > 0
            ? {
                href: eventPath(
                  eventId,
                  "invitations",
                  `filter=${refund > 0 ? "refund" : "unpaid"}`,
                ),
                label: "招待で確認する",
                tone: "secondary",
              }
            : {
                href: eventPath(eventId, "reception"),
                label: "来場を後から記録",
                tone: "secondary",
              },
      };
    }
  }
}

export type ChecklistItem = {
  key: "schedule" | "fees" | "performers" | "program";
  label: string;
  done: boolean;
  /** PC の表に出す説明 */
  summary: string;
  /** モバイルの行に出す短い説明 */
  shortSummary: string;
  link: HomeLink;
};

export type DraftChecklistInput = {
  eventId: string;
  event: {
    startDatetime: string;
    venue: string;
    totalSeats: number | null;
    attendanceFee: number;
    afterPartyEnabled: boolean;
    afterPartyFee: number;
    showProgram: boolean;
  };
  stats: {
    performerCount: number;
    performerInvitationPendingCount: number;
    programCount: number;
  };
};

/**
 * 下書きの「公開までに整えること」。公開を止めるものではなく、進み具合の目安。
 * - 日時と会場: 作成時に必須なので常に済み
 * - 料金: 参加費か懇親会があれば済み。無ければ「無料で公開されます」と知らせる
 * - 出演者: 主催者のほかに 1 人以上参加していれば済み
 * - プログラム: 演目が 1 件以上あれば済み（予定時刻は任意）
 */
export function selectDraftChecklist({
  eventId,
  event,
  stats,
}: DraftChecklistInput): ChecklistItem[] {
  const settings: HomeLink = {
    href: eventPath(eventId, "settings"),
    label: "設定",
  };
  const seats =
    event.totalSeats === null ? "座席は無制限" : `${event.totalSeats} 席`;
  const hasFees = event.attendanceFee > 0 || event.afterPartyEnabled;
  const feeParts = [
    `${formatYenNumber(event.attendanceFee)} 円`,
    event.afterPartyEnabled
      ? `懇親会 ${formatYenNumber(event.afterPartyFee)} 円`
      : null,
  ].filter((p): p is string => p !== null);
  const performerParts = [
    `${stats.performerCount} 人参加`,
    stats.performerInvitationPendingCount > 0
      ? `${stats.performerInvitationPendingCount} 人招待中`
      : null,
  ].filter((p): p is string => p !== null);
  const programSummary =
    stats.programCount === 0 ? "まだありません" : `${stats.programCount} 件`;
  const showProgram = `招待状に表示: ${event.showProgram ? "オン" : "オフ"}`;

  return [
    {
      key: "schedule",
      label: "日時と会場",
      done: true,
      summary: `${formatDatetimeWeekday(event.startDatetime)} ・ ${event.venue} ・ ${seats}`,
      shortSummary: `${formatMonthDay(event.startDatetime)} ${event.venue}`,
      link: settings,
    },
    {
      key: "fees",
      label: "料金",
      done: hasFees,
      summary: hasFees ? feeParts.join(" ・ ") : "未設定（無料で公開されます）",
      shortSummary: hasFees
        ? [
            formatYenNumber(event.attendanceFee),
            event.afterPartyEnabled
              ? formatYenNumber(event.afterPartyFee)
              : null,
          ]
            .filter((p): p is string => p !== null)
            .join(" + ")
        : "無料",
      link: settings,
    },
    {
      key: "performers",
      label: "出演者",
      done: stats.performerCount > 0,
      summary:
        stats.performerCount === 0 &&
        stats.performerInvitationPendingCount === 0
          ? "まだいません"
          : performerParts.join(" ・ "),
      shortSummary:
        stats.performerCount === 0 &&
        stats.performerInvitationPendingCount === 0
          ? "まだいません"
          : performerParts.join(" ・ "),
      link: { href: eventPath(eventId, "performers"), label: "出演者" },
    },
    {
      key: "program",
      label: "プログラム",
      done: stats.programCount > 0,
      summary:
        stats.programCount === 0
          ? programSummary
          : `${programSummary} ・ ${showProgram}`,
      shortSummary: programSummary,
      link: { href: eventPath(eventId, "program"), label: "プログラム" },
    },
  ];
}

export type EventCardFigure = {
  label: string;
  /** 数字の部分（等幅で出す） */
  value: string;
  unit: string;
  meter?: { value: number; max: number; label: string };
};

/**
 * 一覧（M1）のカードに出す数字を 1 つだけ選ぶ。
 * - 下書き: 演目数 / 公開中: 出席と座席 / 開催中・終了: 来場と出席
 */
export function selectEventCardFigure(event: {
  status: EventStatus;
  totalSeats: number | null;
  programCount: number;
  attendeeCount: number;
  checkedInCount: number;
}): EventCardFigure {
  switch (event.status) {
    case "draft":
      return {
        label: "プログラム",
        value: String(event.programCount),
        unit: "件",
      };
    case "published":
      return event.totalSeats === null
        ? { label: "出席", value: String(event.attendeeCount), unit: "名" }
        : {
            label: "出席",
            value: `${event.attendeeCount} / ${event.totalSeats}`,
            unit: "席",
            meter: {
              value: event.attendeeCount,
              max: event.totalSeats,
              label: "座席の埋まり",
            },
          };
    case "ongoing":
    case "finished":
      return {
        label: "来場",
        value: `${event.checkedInCount} / ${event.attendeeCount}`,
        unit: "名",
        meter:
          event.status === "ongoing" && event.attendeeCount > 0
            ? {
                value: event.checkedInCount,
                max: event.attendeeCount,
                label: "来場の進み具合",
              }
            : undefined,
      };
  }
}

export type RecentReply = {
  id: string;
  /** 回答者の名前（無ければ宛名なし） */
  name: string | null;
  companionCount: number;
  status: InvitationStatus;
  /** 懇親会の人数（本人を含む。countAfterPartyHeads） */
  afterPartyCount: number;
  inviterDisplayName: string;
  respondedAt: number;
};

/**
 * ホーム（公開中）の「最近の回答」。
 * - 回答済み（出席・欠席）で無効化されていない招待だけ
 * - 見られる範囲は canViewInvitation（招待一覧と同じ規則）
 * - 回答の新しい順に limit 件
 */
export function selectRecentReplies(
  invitations: Pick<
    InvitationItem,
    | "id"
    | "guestName"
    | "status"
    | "invalidatedAt"
    | "respondedAt"
    | "memberId"
    | "companionCount"
    | "afterPartyAttendance"
    | "afterPartyCompanionCount"
    | "inviterDisplayName"
  >[],
  viewer: { id: string; role: MemberRole },
  options: { limit: number; afterPartyEnabled: boolean },
): RecentReply[] {
  return invitations
    .filter(
      (i) =>
        i.respondedAt !== null &&
        !isInvalidated(i) &&
        i.status !== "pending" &&
        canViewInvitation(viewer, i),
    )
    .sort((a, b) => (b.respondedAt ?? 0) - (a.respondedAt ?? 0))
    .slice(0, options.limit)
    .map((i) => ({
      id: i.id,
      name: i.guestName,
      companionCount: i.companionCount,
      status: i.status,
      afterPartyCount: countAfterPartyHeads(options, i),
      inviterDisplayName: i.inviterDisplayName,
      respondedAt: i.respondedAt ?? 0,
    }));
}
