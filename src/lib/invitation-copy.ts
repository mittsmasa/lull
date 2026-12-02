import type { InvitationStatus } from "@/db/schema";

/** 管理画面の語（未回答 / 出席 / 欠席 / 無効）にそろえる */
const invitationStatusCopyLabels: Record<InvitationStatus, string> = {
  pending: "未回答",
  accepted: "出席",
  declined: "欠席",
};

type GuestInvitationCopyInput = {
  url: string;
  guestName: string | null;
  status: InvitationStatus;
  isInvalidated?: boolean;
};

/**
 * ゲスト招待リンクのコピー文面を組み立てる。
 * - ゲスト名があれば先頭に添える
 * - 現在の状態（未回答 / 出席 / 欠席 / 無効）をラベルとして付与
 */
export function formatGuestInvitationCopy({
  url,
  guestName,
  status,
  isInvalidated,
}: GuestInvitationCopyInput): string {
  const title = guestName ? `${guestName} さんへの招待リンク` : "招待リンク";
  const stateLabel = isInvalidated
    ? "無効"
    : invitationStatusCopyLabels[status];
  return `${title}（${stateLabel}）\n${url}`;
}

type PerformerInvitationCopyInput = {
  url: string;
  displayName: string;
};

/** 出演者招待リンクのコピー文面 */
export function formatPerformerInvitationCopy({
  url,
  displayName,
}: PerformerInvitationCopyInput): string {
  return `${displayName} さんへの出演者招待リンク\n${url}`;
}

/**
 * コピーしたときのトースト。「{宛名}さんへの招待リンク（未回答）をコピーしました」。
 * 宛名が無ければ「招待リンク（未回答）をコピーしました」
 */
export function guestInvitationCopiedMessage({
  guestName,
  status,
  isInvalidated,
}: Omit<GuestInvitationCopyInput, "url">): string {
  const title = guestName ? `${guestName}さんへの招待リンク` : "招待リンク";
  const stateLabel = isInvalidated
    ? "無効"
    : invitationStatusCopyLabels[status];
  return `${title}（${stateLabel}）をコピーしました`;
}

/** 出演者の招待リンクをコピーしたときのトースト（未参加） */
export function performerInvitationCopiedMessage(displayName: string): string {
  return `${displayName}さんへの招待リンク（未参加）をコピーしました`;
}
