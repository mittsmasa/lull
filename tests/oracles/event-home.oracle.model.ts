// event-home.oracle.test.ts のモデル。本番コード（src/）を import しない。
// 段階と数から、ホームと一覧に出す「次の一手」「下書きのチェックリスト」
// 「カードの数字」「最近の回答」を、法則の文どおりに出す。

export type EventStatus = "draft" | "published" | "ongoing" | "finished";

/** /events/:id 直下の画面の URL。query は "?" の後ろ */
export function pagePath(eventId: string, page: string, query?: string) {
  const path = `/events/${eventId}/${page}`;
  return query ? `${path}?${query}` : path;
}

/** 3 桁ごとにカンマを打った円の数字（1234567 → "1,234,567"） */
export function yen(amount: number): string {
  const digits = String(Math.abs(amount));
  let out = "";
  for (let i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += ",";
    out += digits[i];
  }
  return amount < 0 ? `-${out}` : out;
}

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

/** "2027-02-13T19:00" → { long: "2027/2/13（土）19:00", short: "2/13" } */
export function dateLabels(datetime: string) {
  const [date, time] = datetime.split("T");
  const [y, m, d] = date.split("-").map(Number);
  const week = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return { long: `${y}/${m}/${d}（${week}）${time}`, short: `${m}/${d}` };
}

// ============================================================
// H1 次の一手
// ============================================================

export type NextStats = {
  programCount: number;
  invitationPending: number;
  expectedAttendees: number;
  totalAttendees: number;
  money: { refundPendingCount: number; unpaidCount: number };
};

/** 見ている人の役割。主催者だけが段階を進められる */
export type Role = "organizer" | "performer";

export type NextInput = {
  eventId: string;
  status: EventStatus;
  role: Role;
  stats: NextStats;
};

export type NextActionExpectation = {
  heading: "次にやること" | "残っていること";
  title: string;
  detail?: string;
  link?: { href: string; label: string; tone: "primary" | "secondary" };
};

/**
 * 下書きは、演目が無ければプログラムへ。演目が 1 件でもあれば公開へ進める
 * （主催者は公開する、出演者は主催者の公開を待つ。どちらも行き先なし）。予定時刻は任意。
 * 公開中 → 招待（未回答があれば補足）、開催中 → 受付。
 * 終了は、来場漏れ（予定 − 来場、負なら 0）・返金待ち・未払いのうち残っているものを
 * この順に「・」で並べる。行き先は返金待ち → 未払い → 来場漏れの順で決まる
 */
export function expectedNextAction({
  eventId,
  status,
  role,
  stats,
}: NextInput): NextActionExpectation {
  const ahead = "次にやること" as const;
  if (status === "draft") {
    const p = stats.programCount;
    if (p === 0)
      return {
        heading: ahead,
        title: "プログラムを仕上げる",
        detail: "演目はまだありません。プログラムから追加してください。",
        link: {
          href: pagePath(eventId, "program"),
          label: "プログラムへ",
          tone: "primary",
        },
      };
    return role === "organizer"
      ? {
          heading: ahead,
          title: "招待状を公開する",
          detail: `演目は ${p} 件。公開すると、メンバーがゲストの招待を作れるようになります。`,
        }
      : {
          heading: ahead,
          title: "主催者の公開を待つ",
          detail: `演目は ${p} 件。公開されると、ゲストの招待を作れるようになります。`,
        };
  }
  if (status === "published")
    return {
      heading: ahead,
      title: "ゲストに招待状を届ける",
      ...(stats.invitationPending > 0
        ? {
            detail: `未回答が ${stats.invitationPending} 組あります。リンクを送り直すなら招待の一覧から。`,
          }
        : {}),
      link: {
        href: pagePath(eventId, "invitations", "new=1"),
        label: "招待を作る",
        tone: "primary",
      },
    };
  if (status === "ongoing")
    return {
      heading: ahead,
      title: "来場者を受け付ける",
      link: {
        href: pagePath(eventId, "reception"),
        label: "受付を開く",
        tone: "primary",
      },
    };

  const missing = Math.max(0, stats.expectedAttendees - stats.totalAttendees);
  const { refundPendingCount: refund, unpaidCount: unpaid } = stats.money;
  const remaining: string[] = [];
  if (missing > 0) remaining.push(`来場漏れ ${missing} 名`);
  if (refund > 0) remaining.push(`返金待ち ${refund} 組`);
  if (unpaid > 0) remaining.push(`未払い ${unpaid} 組`);
  if (remaining.length === 0)
    return {
      heading: "残っていること",
      title: "残っていることはありません",
      detail: "この発表会は記録として読めます。",
    };
  const link =
    refund > 0
      ? {
          href: pagePath(eventId, "invitations", "filter=refund"),
          label: "招待で確認する",
        }
      : unpaid > 0
        ? {
            href: pagePath(eventId, "invitations", "filter=unpaid"),
            label: "招待で確認する",
          }
        : { href: pagePath(eventId, "reception"), label: "来場を後から記録" };
  return {
    heading: "残っていること",
    title: remaining.join("・"),
    ...(refund > 0
      ? {
          detail:
            "返金は決済サービスの管理画面で行い、ここでは入金記録の解除だけを行います。",
        }
      : {}),
    link: { ...link, tone: "secondary" },
  };
}

// ============================================================
// H2 下書きのチェックリスト
// ============================================================

export type ChecklistInput = {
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
 * 日時と会場（常に済み）・料金（参加費か懇親会があれば済み）・出演者（1 人以上で済み）・
 * プログラム（演目が 1 件以上で済み。予定時刻は任意）の順
 */
export function expectedChecklist({ eventId, event, stats }: ChecklistInput) {
  const settings = { href: pagePath(eventId, "settings"), label: "設定" };
  const date = dateLabels(event.startDatetime);
  const seats =
    event.totalSeats === null ? "座席は無制限" : `${event.totalSeats} 席`;
  const charged = event.attendanceFee > 0 || event.afterPartyEnabled;
  const party = event.afterPartyEnabled;
  const nobody =
    stats.performerCount === 0 && stats.performerInvitationPendingCount === 0;
  const performers = nobody
    ? "まだいません"
    : stats.performerInvitationPendingCount > 0
      ? `${stats.performerCount} 人参加 ・ ${stats.performerInvitationPendingCount} 人招待中`
      : `${stats.performerCount} 人参加`;
  const programs =
    stats.programCount === 0 ? "まだありません" : `${stats.programCount} 件`;
  return [
    {
      key: "schedule",
      label: "日時と会場",
      done: true,
      summary: `${date.long} ・ ${event.venue} ・ ${seats}`,
      shortSummary: `${date.short} ${event.venue}`,
      link: settings,
    },
    {
      key: "fees",
      label: "料金",
      done: charged,
      summary: !charged
        ? "未設定（無料で公開されます）"
        : party
          ? `${yen(event.attendanceFee)} 円 ・ 懇親会 ${yen(event.afterPartyFee)} 円`
          : `${yen(event.attendanceFee)} 円`,
      shortSummary: !charged
        ? "無料"
        : party
          ? `${yen(event.attendanceFee)} + ${yen(event.afterPartyFee)}`
          : yen(event.attendanceFee),
      link: settings,
    },
    {
      key: "performers",
      label: "出演者",
      done: stats.performerCount > 0,
      summary: performers,
      shortSummary: performers,
      link: { href: pagePath(eventId, "performers"), label: "出演者" },
    },
    {
      key: "program",
      label: "プログラム",
      done: stats.programCount > 0,
      summary:
        stats.programCount === 0
          ? programs
          : `${programs} ・ 招待状に表示: ${event.showProgram ? "オン" : "オフ"}`,
      shortSummary: programs,
      link: { href: pagePath(eventId, "program"), label: "プログラム" },
    },
  ];
}

// ============================================================
// H3 カードの数字
// ============================================================

export type CardInput = {
  status: EventStatus;
  totalSeats: number | null;
  programCount: number;
  attendeeCount: number;
  checkedInCount: number;
};

/** 下書きは演目数、公開中は出席と座席、開催中と終了は来場と出席 */
export function expectedCard(c: CardInput) {
  if (c.status === "draft")
    return { label: "プログラム", value: `${c.programCount}`, unit: "件" };
  if (c.status === "published")
    return c.totalSeats === null
      ? { label: "出席", value: `${c.attendeeCount}`, unit: "名" }
      : {
          label: "出席",
          value: `${c.attendeeCount} / ${c.totalSeats}`,
          unit: "席",
          meter: {
            value: c.attendeeCount,
            max: c.totalSeats,
            label: "座席の埋まり",
          },
        };
  return {
    label: "来場",
    value: `${c.checkedInCount} / ${c.attendeeCount}`,
    unit: "名",
    // メーターは開催中で、出席が 1 人以上のときだけ
    ...(c.status === "ongoing" && c.attendeeCount > 0
      ? {
          meter: {
            value: c.checkedInCount,
            max: c.attendeeCount,
            label: "来場の進み具合",
          },
        }
      : {}),
  };
}

// ============================================================
// H4 最近の回答
// ============================================================

export type ReplyInput = {
  id: string;
  guestName: string | null;
  status: "pending" | "accepted" | "declined";
  invalidatedAt: number | null;
  respondedAt: number | null;
  memberId: string | null;
  companionCount: number;
  afterPartyAttendance: "attending" | "declined" | null;
  afterPartyCompanionCount: number;
  inviterDisplayName: string;
};

export type Viewer = { id: string; role: "organizer" | "performer" };

/** 回答済み（出席か欠席）で無効化されていない、見る人が見られる招待 */
export function replyEligible(viewer: Viewer, i: ReplyInput): boolean {
  return (
    i.respondedAt !== null &&
    i.invalidatedAt === null &&
    i.status !== "pending" &&
    (viewer.role === "organizer" || i.memberId === viewer.id)
  );
}

/** 1 件の回答の見え方。懇親会の人数は、有効な会で出席の本人が参加なら本人 + 参加する同伴者 */
export function replyOf(i: ReplyInput, afterPartyEnabled: boolean) {
  return {
    id: i.id,
    name: i.guestName,
    companionCount: i.companionCount,
    status: i.status,
    afterPartyCount:
      afterPartyEnabled &&
      i.status === "accepted" &&
      i.afterPartyAttendance === "attending"
        ? 1 + i.afterPartyCompanionCount
        : 0,
    inviterDisplayName: i.inviterDisplayName,
    respondedAt: i.respondedAt ?? 0,
  };
}

/**
 * 返すべき回答日時の並び（新しい順に limit 件）。同じ回答日時の招待のうち、
 * どれが残るかは問わないので、check は日時の並びと、各行が見られる招待の写しかを見る
 */
export function expectedReplyTimes(
  invitations: ReadonlyArray<ReplyInput>,
  viewer: Viewer,
  limit: number,
): number[] {
  return invitations
    .filter((i) => replyEligible(viewer, i))
    .map((i) => i.respondedAt ?? 0)
    .sort((a, b) => b - a)
    .slice(0, Math.max(0, limit));
}
