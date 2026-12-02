/**
 * P1 の日付表記。
 * - short: "2.13 SAT"（半券の Date 欄）
 * - ja: "2027年2月13日"（期限切れの本文）
 *
 * "YYYY-MM-DD..." の日付部分だけを読む。タイムゾーンを経由しないので SSR でも日付がずれない。
 * NOTE: 招待状（PR2）の formatInviteDate と同じ表記。PR2 の上に載せたら、そちらに寄せてこのファイルを消す
 */

const WEEKDAYS_EN = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"] as const;

export function formatJoinDate(
  datetime: string,
  style: "short" | "ja",
): string {
  const match = datetime.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return datetime;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (style === "ja") return `${year}年${month}月${day}日`;
  const week =
    WEEKDAYS_EN[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  return `${month}.${day} ${week}`;
}
