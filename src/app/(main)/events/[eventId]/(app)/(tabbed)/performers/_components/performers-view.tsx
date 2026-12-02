"use client";

import { DotsThree } from "@phosphor-icons/react";
import Link from "next/link";
import { useId, useRef, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/app/(main)/events/[eventId]/_components/confirm-dialog";
import {
  eyebrowClass,
  PageBody,
  PageHead,
  surfaceClass,
} from "@/app/(main)/events/[eventId]/_components/page-parts";
import {
  deletePerformerInvitation,
  invalidatePerformerInvitation,
  removeMember,
} from "@/app/(main)/events/[eventId]/(app)/(tabbed)/performers/_actions";
import { EmptyState } from "@/components/lull/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { EventStatus } from "@/db/schema";
import { copyText } from "@/lib/clipboard";
import {
  formatPerformerInvitationCopy,
  performerInvitationCopiedMessage,
} from "@/lib/invitation-copy";
import type {
  MemberWithUser,
  PerformerInvitationItem,
} from "@/lib/queries/members";
import { buildShareUrl } from "@/lib/share-url";
import { cn } from "@/lib/utils";
import { InvitePerformerForm, InvitePerformerSheet } from "./invite-performer";
import { RenameDialog } from "./rename-dialog";

type Props = {
  eventId: string;
  status: EventStatus;
  members: MemberWithUser[];
  /** 主催者のときだけ渡る */
  invitations: PerformerInvitationItem[];
  currentUserId: string;
  isOrganizer: boolean;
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
  isOrganizer,
}: Props) {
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
            <Button
              size="sm"
              className="md:h-11 md:px-[18px] md:text-sm"
              onClick={openInvite}
            >
              出演者を招く
            </Button>
          )
        }
      />

      {/* モバイル: On stage と Invited の 2 つのまとまり */}
      <div className="flex flex-col gap-2 md:hidden">
        <h2 className={eyebrowClass}>On stage ・ {onStage.length}</h2>
        <ul className={cn(surfaceClass, "px-3.5 py-1")}>
          {onStage.map((member) => (
            <li
              key={member.id}
              className="flex min-h-[52px] items-center justify-between gap-2.5 border-rule border-b border-dotted py-2 last:border-b-0"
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
            <h2 className={cn(eyebrowClass, "mt-1.5")}>Invited</h2>
            <ul className={cn(surfaceClass, "px-3.5 py-1")}>
              {invited.map((invitation) => (
                <li
                  key={invitation.id}
                  className="flex min-h-[52px] items-center justify-between gap-2.5 border-rule border-b border-dotted py-2 last:border-b-0"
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
      <table className="hidden w-full border-collapse text-[13px] md:table">
        <caption className="sr-only">出演者と未参加の招待</caption>
        <thead>
          <tr className="border-line border-b-[1.5px] text-left text-ink2 text-xs">
            <th scope="col" className="px-2 py-2 font-bold">
              名前
            </th>
            <th scope="col" className="px-2 py-2 font-bold">
              状態
            </th>
            <th scope="col" className="px-2 py-2 text-right font-bold">
              演目
            </th>
            <th scope="col" className="px-2 py-2">
              <span className="sr-only">操作</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {onStage.map((member) => (
            <tr key={member.id} className="border-rule border-b">
              <td className="px-2 py-[11px]">
                <MemberName
                  member={member}
                  isSelf={member.user.id === currentUserId}
                />
              </td>
              <td className="px-2 py-[11px] text-ink2">参加</td>
              <td className="px-2 py-[11px] text-right font-num">
                <ProgramCount eventId={eventId} member={member} compact />
              </td>
              <td className="px-2 py-[11px]">
                <div className="flex justify-end">
                  <MemberActions member={member} {...rowProps} hideCount />
                </div>
              </td>
            </tr>
          ))}
          {invited.map((invitation) => (
            <tr key={invitation.id} className="border-rule border-b">
              <td className="px-2 py-[11px]">
                <InvitedName invitation={invitation} />
              </td>
              <td className="px-2 py-[11px]">
                <InvitedStatus invitation={invitation} />
              </td>
              <td className="px-2 py-[11px] text-right font-num text-ink2">
                —
              </td>
              <td className="px-2 py-[11px]">
                <div className="flex justify-end">
                  <InvitedActions invitation={invitation} {...invitedProps} />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {noPerformers && (
        <EmptyState
          className={cn(surfaceClass, "px-4 py-5")}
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
          className={cn(
            surfaceClass,
            "hidden w-full max-w-[540px] flex-col gap-2.5 p-4 md:flex",
          )}
        >
          <h2 className="font-bold text-base">出演者を招く</h2>
          <InvitePerformerForm
            eventId={eventId}
            layout="inline"
            inputRef={inlineInputRef}
          />
        </div>
      )}
      {isOrganizer && !canInvite && (
        <p className="text-ink2 text-xs">
          出演者を招くリンクは、開催前（下書き・公開中）まで作れます。
        </p>
      )}

      {canInvite && (
        <InvitePerformerSheet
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
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <span className="[overflow-wrap:anywhere]">{member.displayName}</span>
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
      <span className="text-ink2 text-[13px]">
        {compact ? "—" : "演目なし"}
      </span>
    );
  }
  return (
    <Link
      href={`/events/${eventId}/program?performer=${member.id}`}
      aria-label={`${member.displayName}さんの演目 ${member.programCount} 件`}
      className="whitespace-nowrap text-[13px] text-ink underline underline-offset-[3px]"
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
      <div className="flex flex-none items-center gap-3">
        {!hideCount && member.programCount > 0 && (
          <ProgramCount eventId={eventId} member={member} />
        )}
        <button
          type="button"
          onClick={() => setRenameOpen(true)}
          className="whitespace-nowrap text-[13px] text-ink underline underline-offset-[3px]"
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
    <div className="flex flex-none items-center gap-1">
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
                <DotsThree weight="bold" className="size-5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-[280px]">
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
                  className="flex gap-1.5 px-2 pt-1 pb-2 text-[13px] text-wine"
                >
                  <span
                    aria-hidden="true"
                    className="mt-px flex size-[18px] flex-none items-center justify-center rounded-full bg-wine font-extrabold text-[11px] text-ticket"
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
            onConfirm={async () => {
              const result = await removeMember(eventId, member.id);
              if (result?.error) return result.error;
              toast.success(`${member.displayName}さんを出演者から外しました`);
              return undefined;
            }}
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
      className={cn(
        "flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1",
        invitation.status === "invalidated" && "text-ink2",
      )}
    >
      <span className="[overflow-wrap:anywhere]">{invitation.displayName}</span>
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
    <div className="flex flex-none flex-wrap items-center justify-end gap-x-3 gap-y-1">
      {showCopy && (
        <Button size="sm" variant="outline" onClick={() => void handleCopy()}>
          リンクをコピー
        </Button>
      )}
      {showInvalidate && (
        <button
          type="button"
          onClick={() => setInvalidateOpen(true)}
          className="whitespace-nowrap text-[13px] text-ink underline underline-offset-[3px]"
        >
          無効にする
        </button>
      )}
      {showDelete && (
        <button
          type="button"
          onClick={() => setDeleteOpen(true)}
          className="whitespace-nowrap text-[13px] text-ink underline underline-offset-[3px]"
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
        onConfirm={async () => {
          const result = await invalidatePerformerInvitation(
            eventId,
            invitation.id,
          );
          if (result?.error) return result.error;
          toast.success("招待リンクを無効にしました");
          return undefined;
        }}
      />
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="招待の削除"
        description={`${invitation.displayName}さんへの無効な招待を一覧から消します。元に戻せません。`}
        confirmLabel="削除"
        destructive
        onConfirm={async () => {
          const result = await deletePerformerInvitation(
            eventId,
            invitation.id,
          );
          if (result?.error) return result.error;
          toast.success("招待を削除しました");
          return undefined;
        }}
      />
    </div>
  );
}
