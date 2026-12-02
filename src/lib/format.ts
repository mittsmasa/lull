/**
 * 日時と金額の表示用フォーマット。1 関数 1 表記で、名前は下の語から組み立てる。
 *
 * | 語 | 意味 |
 * |---|---|
 * | （接頭なし） | 入力は "YYYY-MM-DDTHH:mm..." の文字列。書かれた日付をそのまま使い、タイムゾーンを経由しない |
 * | `Epoch` | 入力は epoch ミリ秒。JST で表示する |
 * | `Date` / `MonthDay` / `Time` / `Datetime` | 年月日 / 月日 / 時:分 / 年月日と時:分 |
 * | （接尾なし） | 区切りは記号（"/" ":" "¥"） |
 * | `Dot` | "." 区切りに英字の曜日（"2.13 SAT"）。招待状・半券の欧文表記 |
 * | `Weekday` | 和文の曜日（"（土）"）を付ける |
 * | `Ja` | 単位を漢字で書く（"年月日"、"円"） |
 * | `Padded` | 月日を 2 桁にそろえる |
 * | `Yen` | 金額（円の整数）。`formatYen` は "¥1,000"、`formatYenJa` は "1,000 円" |
 * | `Number` | 単位を付けず数字だけ |
 *
 * | 関数 | 例 |
 * |---|---|
 * | formatDatetime | 2026/03/15 14:00 |
 * | formatDate | 2026/03/15 |
 * | formatTime | 14:00 |
 * | formatDateJa | 2027年2月13日 |
 * | formatMonthDayDot | 2.13 SAT |
 * | formatDateDot | 2027.2.13 SAT |
 * | formatDateDotPadded | 2027.02.13 SAT |
 * | formatDatetimeWeekday | 2027/2/13（土）19:00（時刻が無ければ日付まで） |
 * | formatMonthDay | 2/13 |
 * | formatEpochDatetime | 2026/03/15 14:00 |
 * | formatEpochTime | 18:42 |
 * | formatEpochMonthDay | 12/1 |
 * | formatEpochMonthDayJa | 12月1日 |
 * | formatYen | ¥1,000 |
 * | formatYenJa | 1,000 円 |
 * | formatYenNumber | 61,000（単位は呼び出し側で小さく添える） |
 */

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

/** 金額を "¥1,000" にする。記号で詰めて見せる管理画面の旧表記 */
export function formatYen(amount: number): string {
  return `¥${amount.toLocaleString("ja-JP")}`;
}

/** 金額を "6,000 円" にする。ゲストに見せる画面・メール用 */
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

/** "2027年2月13日"。和文の本文で使う */
export function formatDateJa(datetime: string): string {
  const p = parseDateParts(datetime);
  if (!p) return datetime;
  return `${p.year}年${p.month}月${p.day}日`;
}

/** "2.13 SAT"。半券の Date 欄など、年を省く欧文表記 */
export function formatMonthDayDot(datetime: string): string {
  const p = parseDateParts(datetime);
  if (!p) return datetime;
  return `${p.month}.${p.day} ${p.week}`;
}

/** "2027.2.13 SAT"。年つきの欧文表記 */
export function formatDateDot(datetime: string): string {
  const p = parseDateParts(datetime);
  if (!p) return datetime;
  return `${p.year}.${p.month}.${p.day} ${p.week}`;
}

/** "2027.02.13 SAT"。見出しの上の小さな欧文表記。桁をそろえる */
export function formatDateDotPadded(datetime: string): string {
  const p = parseDateParts(datetime);
  if (!p) return datetime;
  return `${p.year}.${String(p.month).padStart(2, "0")}.${String(p.day).padStart(2, "0")} ${p.week}`;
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

const WEEKDAYS_JA = ["日", "月", "火", "水", "木", "金", "土"] as const;

/**
 * 管理画面の日時表記: "2027/2/13（土）19:00"。時刻が無ければ日付まで。
 * タイムゾーンを経由せず文字列から組み立てる（SSR でずれない）
 */
export function formatDatetimeWeekday(datetime: string): string {
  const p = parseDateParts(datetime);
  if (!p) return datetime;
  const week =
    WEEKDAYS_JA[new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay()];
  const time = datetime.match(/T(\d{2}:\d{2})/)?.[1];
  return `${p.year}/${p.month}/${p.day}（${week}）${time ?? ""}`;
}

/** "M/D"（"2/13"）。一覧の短い日付 */
export function formatMonthDay(datetime: string): string {
  const p = parseDateParts(datetime);
  if (!p) return datetime;
  return `${p.month}/${p.day}`;
}

/** epoch ミリ秒を JST の "M/D"（"12/1"）にする。回答日の表示用 */
export function formatEpochMonthDay(ts: number): string {
  const parts = new Intl.DateTimeFormat("ja-JP", {
    month: "numeric",
    day: "numeric",
    timeZone: "Asia/Tokyo",
  }).formatToParts(new Date(ts));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "";
  return `${get("month")}/${get("day")}`;
}

/** 金額の数字だけ（"61,000"）。単位「円」は呼び出し側で小さく添える */
export function formatYenNumber(amount: number): string {
  return amount.toLocaleString("ja-JP");
}
