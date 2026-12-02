import type { EventStatus, PerformerInvitationStatus } from "@/db/schema";

/**
 * 出演者の参加ページ（/join/:token）でどの画面を出すかを決める。
 *
 * 判定順は既存のページと同じ（無効 → 終了 → 使用済み → 未使用）。
 * 違いは 1 点だけ: 使用済みのリンクでも、開いた人がすでにメンバーなら
 * エラーではなくホームへ移す（Flow-Join の出し分け表）。
 * サーバーの action の検査と順序は変えない。
 */

export type JoinViewInput = {
  /** token に当たる招待。見つからなければ null */
  invitation: {
    status: PerformerInvitationStatus;
    acceptedByUserId: string | null;
    eventStatus: EventStatus;
  } | null;
  /** ログイン中の利用者。未ログインなら null */
  userId: string | null;
  /** ログイン中の利用者がこのイベントのメンバーか */
  isMember: boolean;
};

export type JoinView =
  /** 無効化された、または存在しないリンク */
  | { kind: "invalid" }
  /** 発表会が終わった */
  | { kind: "expired" }
  /** ほかの人が使ったリンク */
  | { kind: "used" }
  /** 参加した本人・すでにメンバー → イベントのホームへ移す */
  | { kind: "home" }
  /** 表示名を入れて参加する */
  | { kind: "form"; signedIn: boolean };

export function selectJoinView({
  invitation,
  userId,
  isMember,
}: JoinViewInput): JoinView {
  if (!invitation || invitation.status === "invalidated") {
    return { kind: "invalid" };
  }
  if (invitation.eventStatus === "finished") {
    return { kind: "expired" };
  }
  const isSelfOrMember =
    userId !== null && (userId === invitation.acceptedByUserId || isMember);
  if (invitation.status === "accepted") {
    return isSelfOrMember ? { kind: "home" } : { kind: "used" };
  }
  if (userId !== null && isMember) {
    return { kind: "home" };
  }
  return { kind: "form", signedIn: userId !== null };
}

/**
 * 参加ページの帯の小さな行に出す文言。
 * 未ログインは「出演者としての招待 ・ 〜さんから」、ログイン済みは「〜さんから」だけ。
 * 発行した人が分からない招待（列を足す前に発行したもの）は「出演者としての招待」に戻す。
 * 帯は要素を「・」でつなぎ、要素の途中では折り返さない
 */
export function selectJoinBandEyebrow({
  signedIn,
  inviterDisplayName,
}: {
  signedIn: boolean;
  inviterDisplayName: string | null;
}): readonly string[] {
  if (inviterDisplayName === null) return ["出演者としての招待"];
  const from = `${inviterDisplayName}さんから`;
  return signedIn ? [from] : ["出演者としての招待", from];
}

/**
 * メンバーかどうかを DB に問い合わせる必要があるか。
 * 調べても判定が変わらない状態（未ログイン・無効・終了・受諾した本人）では引かない
 */
export function needsMembership(
  invitation: JoinViewInput["invitation"],
  userId: string | null,
): boolean {
  if (!invitation || userId === null) return false;
  if (invitation.status === "invalidated") return false;
  if (invitation.eventStatus === "finished") return false;
  return userId !== invitation.acceptedByUserId;
}
