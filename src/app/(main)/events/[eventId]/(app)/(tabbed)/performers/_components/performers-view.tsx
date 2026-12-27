"use client";

import { DotsThree } from "@phosphor-icons/react";
import Link from "next/link";
import { useId, useRef, useState } from "react";
import { toast } from "sonner";
import {
  deletePerformerInvitation,
  invalidatePerformerInvitation,
  removeMember,
} from "@/app/(main)/events/[eventId]/(app)/(tabbed)/performers/_actions";
import { ConfirmDialog } from "@/app/(main)/events/[eventId]/_components/confirm-dialog";
import {
  eyebrowStyle,
  PageBody,
  PageHead,
  surfaceStyle,
} from "@/app/(main)/events/[eventId]/_components/page-parts";
import { EmptyState } from "@/components/lull/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { EventStatus, MemberRole } from "@/db/schema";
import { callAction } from "@/lib/call-action";
import { copyText } from "@/lib/clipboard";
import { eventPath } from "@/lib/event-routes";
import {
  formatPerformerInvitationCopy,
  performerInvitationCopiedMessage,
} from "@/lib/invitation-copy";
import type {
  MemberWithUser,
  PerformerInvitationItem,
} from "@/lib/queries/members";
import { buildShareUrl } from "@/lib/share-url";
import { css } from "@/styled-system/css";
import { InvitePerformerDialog, InvitePerformerForm } from "./invite-performer";
import { RenameDialog } from "./rename-dialog";

type Props = {
  eventId: string;
  status: EventStatus;
  members: MemberWithUser[];
  /** 主催者のときだけ渡る */
  invitations: PerformerInvitationItem[];
  currentUserId: string;
  role: MemberRole;
};

const byCreated = (a: { createdAt: number }, b: { createdAt: number }) =>
  a.createdAt - b.createdAt;

/**
 * M5 出演者。On stage（参加済み）と Invited（未参加・無効）を 1 つの画面に並べる。
 * モバイルは 2 つのまとまり、PC は 1 つの表と、表の下に招く欄。
 * 各行に担当演目数を出し、演目がある人は外せない理由をメニューを開いた時点で示す
 */
export function PerformersView({
  eventId,
  status,
  members,
  invitations,
  currentUserId,
  role,
}: Props) {
  const isOrganizer = role === "organizer";
  const [sheetOpen, setSheetOpen] = useState(false);
  const inlineInputRef = useRef<HTMLInputElement>(null);

  // サーバーの判定（members/_actions）と同じ段階の条件
  const canInvite =
    isOrganizer && (status === "draft" || status === "published");
  const canModify = status === "draft" || status === "published";
  const canInvalidate = canModify || status === "ongoing";
  const canRename =
    status === "draft" || status === "published" || status === "ongoing";

  const onStage = [
    ...members.filter((m) => m.role === "organizer").sort(byCreated),
    ...members.filter((m) => m.role === "performer").sort(byCreated),
  ];
  const invited = [
    ...invitations.filter((i) => i.status === "pending").sort(byCreated),
    ...invitations.filter((i) => i.status === "invalidated").sort(byCreated),
  ];
  const noPerformers =
    members.every((m) => m.role === "organizer") && invited.length === 0;

  const rowProps = {
    eventId,
    currentUserId,
    isOrganizer,
    canModify,
    canRename,
  };
  const invitedProps = { eventId, canModify, canInvalidate };

  const openInvite = () => {
    // PC は表の下の欄へ、モバイルは下からのシート
    if (window.matchMedia("(min-width: 768px)").matches) {
      inlineInputRef.current?.focus();
      inlineInputRef.current?.scrollIntoView({ block: "center" });
    } else {
      setSheetOpen(true);
    }
  };

  return (
    <PageBody>
      <PageHead
        eyebrow="Performers"
        title="出演者"
        action={
          canInvite && (
            <Button size="pageAction" onClick={openInvite}>
              出演者を招く
            </Button>
          )
        }
      />

      {/* モバイル: On stage と Invited の 2 つのまとまり */}
      <div
        className={css({
          display: { base: "flex", md: "none" },
          flexDirection: "column",
          gap: "2",
        })}
      >
        <h2 className={css(eyebrowStyle)}>On stage ・ {onStage.length}</h2>
        <ul className={css(surfaceStyle, { px: "3.5", py: "1" })}>
          {onStage.map((member) => (
            <li
              key={member.id}
              className={css({
                display: "flex",
                minH: "52px",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "2.5",
                borderColor: "rule",
                borderBottomWidth: "1px",
                borderStyle: "dotted",
                py: "2",
                _last: { borderBottomWidth: "0" },
              })}
            >
              <MemberName
                member={member}
                isSelf={member.user.id === currentUserId}
              />
              <MemberActions member={member} {...rowProps} />
            </li>
          ))}
        </ul>
        {invited.length > 0 && (
          <>
            <h2 className={css(eyebrowStyle, { mt: "1.5" })}>Invited</h2>
            <ul className={css(surfaceStyle, { px: "3.5", py: "1" })}>
              {invited.map((invitation) => (
                <li
                  key={invitation.id}
                  className={css({
                    display: "flex",
                    minH: "52px",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "2.5",
                    borderColor: "rule",
                    borderBottomWidth: "1px",
                    borderStyle: "dotted",
                    py: "2",
                    _last: { borderBottomWidth: "0" },
                  })}
                >
                  <InvitedName invitation={invitation} withStatus />
                  <InvitedActions invitation={invitation} {...invitedProps} />
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      {/* PC: 1 つの表 */}
      <table
        className={css({
          display: { base: "none", md: "table" },
          w: "full",
          borderCollapse: "collapse",
          fontSize: "13px",
        })}
      >
        <caption className={css({ srOnly: true })}>
          出演者と未参加の招待
        </caption>
        <thead>
          <tr
            className={css({
              borderColor: "line",
              borderBottomWidth: "1.5px",
              textAlign: "left",
              color: "ink2",
              fontSize: "xs",
            })}
          >
            <th
              scope="col"
              className={css({ px: "2", py: "2", fontWeight: "bold" })}
            >
              名前
            </th>
            <th
              scope="col"
              className={css({ px: "2", py: "2", fontWeight: "bold" })}
            >
              状態
            </th>
            <th
              scope="col"
              className={css({
                px: "2",
                py: "2",
                textAlign: "right",
                fontWeight: "bold",
              })}
            >
              演目
            </th>
            <th scope="col" className={css({ px: "2", py: "2" })}>
              <span className={css({ srOnly: true })}>操作</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {onStage.map((member) => (
            <tr
              key={member.id}
              className={css({ borderColor: "rule", borderBottomWidth: "1px" })}
            >
              <td className={css({ px: "2", py: "11px" })}>
                <MemberName
                  member={member}
                  isSelf={member.user.id === currentUserId}
                />
              </td>
              <td className={css({ px: "2", py: "11px", color: "ink2" })}>
                参加
              </td>
              <td
                className={css({
                  px: "2",
                  py: "11px",
                  textAlign: "right",
                  textStyle: "num",
                })}
              >
                <ProgramCount eventId={eventId} member={member} compact />
              </td>
              <td className={css({ px: "2", py: "11px" })}>
                <div
                  className={css({
                    display: "flex",
                    justifyContent: "flex-end",
                  })}
                >
                  <MemberActions member={member} {...rowProps} hideCount />
                </div>
              </td>
            </tr>
          ))}
          {invited.map((invitation) => (
            <tr
              key={invitation.id}
              className={css({ borderColor: "rule", borderBottomWidth: "1px" })}
            >
              <td className={css({ px: "2", py: "11px" })}>
                <InvitedName invitation={invitation} />
              </td>
              <td className={css({ px: "2", py: "11px" })}>
                <InvitedStatus invitation={invitation} />
              </td>
              <td
                className={css({
                  px: "2",
                  py: "11px",
                  textAlign: "right",
                  textStyle: "num",
                  color: "ink2",
                })}
              >
                —
              </td>
              <td className={css({ px: "2", py: "11px" })}>
                <div
                  className={css({
                    display: "flex",
                    justifyContent: "flex-end",
                  })}
                >
                  <InvitedActions invitation={invitation} {...invitedProps} />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {noPerformers && (
        <EmptyState
          css={css.raw(surfaceStyle, { px: "4", py: "5" })}
          title="出演者はまだいません。"
          description={
            canInvite
              ? "「出演者を招く」でリンクを作って送ると、受け取った人が参加してここに並びます。"
              : "主催者が出演者を招くと、ここに並びます。"
          }
        />
      )}

      {canInvite && (
        <div
          className={css(surfaceStyle, {
            display: { base: "none", md: "flex" },
            w: "full",
            maxW: "540px",
            flexDirection: "column",
            gap: "2.5",
            p: "4",
          })}
        >
          <h2 className={css({ fontWeight: "bold", fontSize: "base" })}>
            出演者を招く
          </h2>
          <InvitePerformerForm
            eventId={eventId}
            layout="inline"
            inputRef={inlineInputRef}
          />
        </div>
      )}
      {isOrganizer && !canInvite && (
        <p className={css({ color: "ink2", fontSize: "xs" })}>
          出演者を招くリンクは、開催前（下書き・公開中）まで作れます。
        </p>
      )}

      {canInvite && (
        <InvitePerformerDialog
          eventId={eventId}
          open={sheetOpen}
          onOpenChange={setSheetOpen}
        />
      )}
    </PageBody>
  );
}

// ============================================================
// 参加済みの行
// ============================================================

function MemberName({
  member,
  isSelf,
}: {
  member: MemberWithUser;
  isSelf: boolean;
}) {
  return (
    <span
      className={css({
        display: "flex",
        minW: "0",
        flexWrap: "wrap",
        alignItems: "center",
        gapX: "2",
        gapY: "1",
      })}
    >
      <span className={css({ overflowWrap: "anywhere" })}>
        {member.displayName}
      </span>
      {member.role === "organizer" && <Badge variant="no">主催</Badge>}
      {isSelf && <Badge variant="wait">あなた</Badge>}
    </span>
  );
}

/** 担当演目数。押すとその人の演目だけのプログラムへ */
function ProgramCount({
  eventId,
  member,
  compact = false,
}: {
  eventId: string;
  member: MemberWithUser;
  /** PC の表の数字の列（数字だけ） */
  compact?: boolean;
}) {
  if (member.programCount === 0) {
    return (
      <span className={css({ color: "ink2", fontSize: "13px" })}>
        {compact ? "—" : "演目なし"}
      </span>
    );
  }
  return (
    <Link
      href={eventPath(eventId, "program", `performer=${member.id}`)}
      aria-label={`${member.displayName}さんの演目 ${member.programCount} 件`}
      className={css({
        whiteSpace: "nowrap",
        fontSize: "13px",
        color: "ink",
        textDecorationLine: "underline",
        textUnderlineOffset: "3px",
      })}
    >
      {compact ? member.programCount : `演目 ${member.programCount}`}
    </Link>
  );
}

function MemberActions({
  eventId,
  member,
  currentUserId,
  isOrganizer,
  canModify,
  canRename,
  hideCount = false,
}: {
  eventId: string;
  member: MemberWithUser;
  currentUserId: string;
  isOrganizer: boolean;
  canModify: boolean;
  canRename: boolean;
  /** PC の表は演目数を別の列に出す */
  hideCount?: boolean;
}) {
  const [renameOpen, setRenameOpen] = useState(false);
  const [removeOpen, setRemoveOpen] = useState(false);
  const reasonId = useId();
  const isSelf = member.user.id === currentUserId;
  const canRemove =
    isOrganizer && canModify && !isSelf && member.role === "performer";
  const blocked = member.programCount > 0;

  if (isSelf) {
    if (!canRename)
      return hideCount ? null : (
        <ProgramCount eventId={eventId} member={member} />
      );
    return (
      <div
        className={css({
          display: "flex",
          flex: "none",
          alignItems: "center",
          gap: "3",
        })}
      >
        {!hideCount && member.programCount > 0 && (
          <ProgramCount eventId={eventId} member={member} />
        )}
        <button
          type="button"
          onClick={() => setRenameOpen(true)}
          className={css({
            whiteSpace: "nowrap",
            fontSize: "13px",
            color: "ink",
            textDecorationLine: "underline",
            textUnderlineOffset: "3px",
          })}
        >
          名前を変える
        </button>
        <RenameDialog
          eventId={eventId}
          currentName={member.displayName}
          open={renameOpen}
          onOpenChange={setRenameOpen}
        />
      </div>
    );
  }

  return (
    <div
      className={css({
        display: "flex",
        flex: "none",
        alignItems: "center",
        gap: "1",
      })}
    >
      {!hideCount && <ProgramCount eventId={eventId} member={member} />}
      {canRemove && (
        <>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`${member.displayName}さんの操作`}
              >
                <DotsThree weight="bold" className={css({ size: "5" })} />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" width="wide">
              <DropdownMenuItem
                disabled={blocked}
                aria-describedby={blocked ? reasonId : undefined}
                onSelect={() => setRemoveOpen(true)}
              >
                出演者から外す
              </DropdownMenuItem>
              {blocked && (
                <p
                  id={reasonId}
                  className={css({
                    display: "flex",
                    gap: "1.5",
                    px: "2",
                    pt: "1",
                    pb: "2",
                    fontSize: "13px",
                    color: "wine",
                  })}
                >
                  <span
                    aria-hidden="true"
                    className={css({
                      mt: "1px",
                      display: "flex",
                      size: "18px",
                      flex: "none",
                      alignItems: "center",
                      justifyContent: "center",
                      borderRadius: "full",
                      bg: "wine",
                      fontWeight: "extrabold",
                      fontSize: "11px",
                      color: "ticket",
                    })}
                  >
                    !
                  </span>
                  演目に割り当てられているため外せません。先にプログラムで割り当てを外してください。
                </p>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          <ConfirmDialog
            open={removeOpen}
            onOpenChange={setRemoveOpen}
            title="出演者から外す"
            description={`${member.displayName}さんを出演者から外します。この人が作ったゲストの招待は残ります。外した人は、もう一度招くまでこの発表会を開けません。`}
            confirmLabel="外す"
            destructive
            onConfirm={() => callAction(() => removeMember(eventId, member.id))}
            successMessage={`${member.displayName}さんを出演者から外しました`}
          />
        </>
      )}
    </div>
  );
}

// ============================================================
// 未参加・無効の招待の行
// ============================================================

function InvitedStatus({
  invitation,
}: {
  invitation: PerformerInvitationItem;
}) {
  return invitation.status === "pending" ? (
    <Badge variant="wait">未参加</Badge>
  ) : (
    <Badge variant="off">無効</Badge>
  );
}

function InvitedName({
  invitation,
  withStatus = false,
}: {
  invitation: PerformerInvitationItem;
  /** モバイルは名前の横に状態を出す */
  withStatus?: boolean;
}) {
  return (
    <span
      className={css(
        {
          display: "flex",
          minW: "0",
          flexWrap: "wrap",
          alignItems: "center",
          gapX: "2",
          gapY: "1",
        },
        invitation.status === "invalidated" && { color: "ink2" },
      )}
    >
      <span className={css({ overflowWrap: "anywhere" })}>
        {invitation.displayName}
      </span>
      {withStatus && <InvitedStatus invitation={invitation} />}
    </span>
  );
}

function InvitedActions({
  eventId,
  invitation,
  canModify,
  canInvalidate,
}: {
  eventId: string;
  invitation: PerformerInvitationItem;
  canModify: boolean;
  canInvalidate: boolean;
}) {
  const [invalidateOpen, setInvalidateOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const isPending = invitation.status === "pending";
  const showCopy = isPending && canModify;
  const showInvalidate = isPending && canInvalidate;
  const showDelete = invitation.status === "invalidated" && canModify;

  const handleCopy = async () => {
    const url = buildShareUrl(`/join/${invitation.token}`);
    try {
      await copyText(
        formatPerformerInvitationCopy({
          url,
          displayName: invitation.displayName,
        }),
      );
      toast.success(performerInvitationCopiedMessage(invitation.displayName));
    } catch {
      toast.error(`コピーできませんでした。リンク: ${url}`);
    }
  };

  return (
    <div
      className={css({
        display: "flex",
        flex: "none",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "flex-end",
        gapX: "3",
        gapY: "1",
      })}
    >
      {showCopy && (
        <Button size="sm" variant="outline" onClick={() => void handleCopy()}>
          リンクをコピー
        </Button>
      )}
      {showInvalidate && (
        <button
          type="button"
          onClick={() => setInvalidateOpen(true)}
          className={css({
            whiteSpace: "nowrap",
            fontSize: "13px",
            color: "ink",
            textDecorationLine: "underline",
            textUnderlineOffset: "3px",
          })}
        >
          無効にする
        </button>
      )}
      {showDelete && (
        <button
          type="button"
          onClick={() => setDeleteOpen(true)}
          className={css({
            whiteSpace: "nowrap",
            fontSize: "13px",
            color: "ink",
            textDecorationLine: "underline",
            textUnderlineOffset: "3px",
          })}
        >
          削除
        </button>
      )}
      <ConfirmDialog
        open={invalidateOpen}
        onOpenChange={setInvalidateOpen}
        title="招待リンクを無効にする"
        description={`${invitation.displayName}さんは、このリンクで参加できなくなります。もう一度招くときは新しいリンクを作ります。`}
        confirmLabel="無効にする"
        destructive
        onConfirm={() =>
          callAction(() =>
            invalidatePerformerInvitation(eventId, invitation.id),
          )
        }
        successMessage={"招待リンクを無効にしました"}
      />
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="招待の削除"
        description={`${invitation.displayName}さんへの無効な招待を一覧から消します。元に戻せません。`}
        confirmLabel="削除"
        destructive
        onConfirm={() =>
          callAction(() => deletePerformerInvitation(eventId, invitation.id))
        }
        successMessage={"招待を削除しました"}
      />
    </div>
  );
}
