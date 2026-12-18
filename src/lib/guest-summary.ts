import type { StatusCode } from "hono/utils/http-status";

/** 要約 API（GET /api/invitations/:token/summary）の 200 の本文 */
export type GuestSummaryBody = {
  eventName: string;
  /** 下書きの会では null（招待状ページも日時を出さない） */
  startDatetime: string | null;
  /** 会の段階が終了か */
  ended: boolean;
};

/** 要約 API の応答。本文を読むのは 200 のときだけ */
export type GuestSummaryResponse =
  | { status: 200; json(): Promise<GuestSummaryBody> }
  | { status: Exclude<StatusCode, 200> };

export type GuestSummaryVerdict =
  /** 招待が無い・無効か、会が終わった。端末の token を忘れる */
  | { state: "forget" }
  | { state: "loaded"; eventName: string; startDatetime: string | null }
  /** 一時的かもしれない失敗。token は残し、見出しの既定文言の券を出す */
  | { state: "failed" };

/**
 * トップの「この端末で開いた招待状」を、要約 API の応答から決める。
 * 招待が無い・無効（404）か、会が終わっていれば forget。
 * ほかの status・通信エラー・読めない本文は failed にする。404 以外の 4xx も、配信側の
 * ブロックや回数制限で返ることがあるので、招待が無いとは読まない
 */
export async function resolveGuestSummary(
  request: () => Promise<GuestSummaryResponse>,
): Promise<GuestSummaryVerdict> {
  try {
    const res = await request();
    if (res.status !== 200) {
      return { state: res.status === 404 ? "forget" : "failed" };
    }
    const { ended, eventName, startDatetime } = await res.json();
    return ended
      ? { state: "forget" }
      : { state: "loaded", eventName, startDatetime };
  } catch {
    return { state: "failed" };
  }
}
