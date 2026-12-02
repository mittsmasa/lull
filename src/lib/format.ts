/**
 * datetime 文字列を表示用にフォーマット
 * "2026-03-15T14:00" → "2026/03/15 14:00"
 * ISO 8601 タイムゾーン付き ("2026-03-15T14:00:00+09:00") にも対応
 */
export function formatDatetime(datetime: string): string {
  // タイムゾーン情報を除去（+HH:MM, Z 等）
  const withoutTz = datetime.replace(/([+-]\d{2}:\d{2}|Z)$/, "");
  // ミリ秒・秒を除去（HH:mm:ss.sss → HH:mm）
  const withoutSeconds = withoutTz.replace(/(\d{2}:\d{2}):\d{2}(\.\d+)?/, "$1");
  // "YYYY-MM-DDTHH:mm" → "YYYY/MM/DD HH:mm"
  return withoutSeconds.replace(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})$/,
    "$1/$2/$3 $4",
  );
}

/**
 * epoch ミリ秒を表示用にフォーマット
 * 1773055200000 → "2026/03/15 14:00"
 *
 * DB に epoch ms で保存されている時刻（paid_at 等）の表示に使う。
 * SSR 環境（UTC）でもゲスト・主催者に同じ時刻を見せるため timeZone を明示する
 */
export function formatEpochDatetime(ts: number): string {
  const parts = new Intl.DateTimeFormat("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Tokyo",
  }).formatToParts(new Date(ts));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "";
  // ロケール依存の区切り文字を経由せず組み立てる（"2026/03/15 14:00" に固定）
  return `${get("year")}/${get("month")}/${get("day")} ${get("hour")}:${get("minute")}`;
}

/**
 * datetime 文字列から日付部分を抽出
 * "2026-03-15T14:00" → "2026/03/15"
 */
export function formatDate(datetime: string): string {
  const match = datetime.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return datetime;
  return `${match[1]}/${match[2]}/${match[3]}`;
}

/**
 * datetime 文字列から時刻部分を抽出
 * "2026-03-15T14:00" → "14:00"
 */
export function formatTime(datetime: string): string {
  const match = datetime.match(/T(\d{2}:\d{2})/);
  if (!match) return datetime;
  return match[1];
}

/**
 * 金額を「6,000 円」形式にフォーマット（ゲストに見せる画面・メール用）。
 * 管理画面は formatYen（「¥6,000」）のまま
 */
export function formatYenJa(amount: number): string {
  return `${amount.toLocaleString("ja-JP")} 円`;
}

const WEEKDAYS_EN = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"] as const;

type DateParts = { year: number; month: number; day: number; week: string };

/** "YYYY-MM-DD..." の日付部分を取り出す。タイムゾーンを経由しないので SSR でも日付がずれない */
function parseDateParts(datetime: string): DateParts | null {
  const match = datetime.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const [year, month, day] = [
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
  ];
  const week =
    WEEKDAYS_EN[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  return { year, month, day, week };
}

/**
 * 招待状の日付表記。
 * - short: "2.13 SAT"
 * - long: "2027.2.13 SAT"
 * - padded: "2027.02.13 SAT"
 * - ja: "2027年2月13日"
 */
export function formatInviteDate(
  datetime: string,
  style: "short" | "long" | "padded" | "ja",
): string {
  const p = parseDateParts(datetime);
  if (!p) return datetime;
  switch (style) {
    case "short":
      return `${p.month}.${p.day} ${p.week}`;
    case "long":
      return `${p.year}.${p.month}.${p.day} ${p.week}`;
    case "padded":
      return `${p.year}.${String(p.month).padStart(2, "0")}.${String(p.day).padStart(2, "0")} ${p.week}`;
    case "ja":
      return `${p.year}年${p.month}月${p.day}日`;
  }
}

/**
 * epoch ミリ秒を JST の時刻（"18:42"）にする。受付時刻の表示用
 */
export function formatEpochTime(ts: number): string {
  return new Intl.DateTimeFormat("ja-JP", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Tokyo",
  }).format(new Date(ts));
}

/**
 * epoch ミリ秒を JST の月日（"12月1日"）にする。回答日・受領日の表示用
 */
export function formatEpochMonthDayJa(ts: number): string {
  const parts = new Intl.DateTimeFormat("ja-JP", {
    month: "numeric",
    day: "numeric",
    timeZone: "Asia/Tokyo",
  }).formatToParts(new Date(ts));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "";
  return `${get("month")}月${get("day")}日`;
}
