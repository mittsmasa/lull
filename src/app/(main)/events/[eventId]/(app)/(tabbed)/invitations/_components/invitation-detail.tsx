"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/app/(main)/events/[eventId]/_components/confirm-dialog";
import { eyebrowClass } from "@/app/(main)/events/[eventId]/_components/page-parts";
import {
  deleteInvitation,
  invalidateInvitation,
  markInvitationPaid,
  proxyChangeStatus,
  unmarkInvitationPaid,
} from "@/app/(main)/events/[eventId]/(app)/(tabbed)/invitations/_actions";
import { Notice } from "@/components/lull/notice";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import type { EventStatus } from "@/db/schema";
import { copyText } from "@/lib/clipboard";
import {
  formatAmount,
  formatEpochMonthDay,
  formatEpochTime,
} from "@/lib/format";
import {
  attendanceLabels,
  attendanceOf,
  attendanceVariants,
  invitationMoney,
  invitationName,
  invitationQueryString,
  parseInvitationQuery,
} from "@/lib/invitation-admin";
import {
  formatGuestInvitationCopy,
  guestInvitationCopiedMessage,
} from "@/lib/invitation-copy";
import {
  calcBilling,
  type FeeSettings,
  PAID_METHOD_LABELS,
} from "@/lib/payment";
import type { AdminInvitationDetail } from "@/lib/queries/invitations";
import { buildShareUrl } from "@/lib/share-url";
import { cn } from "@/lib/utils";

const yen = (amount: number) => `${formatAmount(amount)}円`;

/**
 * M8 招待の詳細。上から「誰が来るか、いくら受け取ったか、何ができるか」。
 * 代理の出欠変更・入金の記録と解除は主催者だけ。出演者には自分の発行分で
 * リンクのコピーと無効化・削除だけを出す。受領は合計 1 行（1 回ずつの履歴は後続のスキーマ変更で）
 */
export function InvitationDetailSheet({
  eventId,
  status,
  fees,
  invitation,
}: {
  eventId: string;
  status: EventStatus;
  fees: FeeSettings;
  invitation: AdminInvitationDetail;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const query = invitationQueryString(
    parseInvitationQuery(Object.fromEntries(searchParams.entries())),
  );
  const listHref = `/events/${eventId}/invitations${query ? `?${query}` : ""}`;
  const close = () => router.push(listHref, { scroll: false });

  const isOrganizer = invitation.viewerRole === "organizer";
  const attendance = attendanceOf(invitation);
  const invalid = attendance === "invalid";
  const accepted = attendance === "accepted";
  const open = status === "published" || status === "ongoing";
  const companionCount = invitation.companions.length;
  const { name, isAddressLabel, companions } = invitationName({
    ...invitation,
    companionCount,
  });
  const fullName = companions ? `${name} ${companions}` : name;
  const money = invitationMoney(
    {
      ...invitation,
      companionCount,
      afterPartyCompanionCount: invitation.companions.filter(
        (c) => c.afterPartyAttending,
      ).length,
    },
    fees,
  );

  const can = {
    copy: !invalid,
    proxy: isOrganizer && open && !invalid && attendance !== "pending",
    invalidate: open && !invalid,
    remove: invalid && status !== "finished",
    mark: isOrganizer && money.mark === "unpaid",
    unmark: isOrganizer && invitation.paidAt !== null,
  };

  const handleCopy = async () => {
    const url = buildShareUrl(`/i/${invitation.token}`);
    try {
      await copyText(
        formatGuestInvitationCopy({
          url,
          guestName: invitation.guestName,
          status: invitation.status,
        }),
      );
      toast.success(
        guestInvitationCopiedMessage({
          guestName: invitation.guestName,
          status: invitation.status,
        }),
      );
    } catch {
      toast.error(`コピーできませんでした。リンク: ${url}`);
    }
  };

  const meta = [
    isOrganizer ? `招待: ${invitation.inviterDisplayName}` : null,
    `${formatEpochMonthDay(invitation.createdAt)} 発行`,
    invitation.respondedAt
      ? `${formatEpochMonthDay(invitation.respondedAt)} 回答`
      : null,
    invitation.guestEmail,
  ].filter(Boolean);

  const statusBadge = (
    <Badge variant={attendanceVariants[attendance]}>
      {attendanceLabels[attendance]}
    </Badge>
  );

  return (
    <Sheet open onOpenChange={(next) => !next && close()}>
      <SheetContent
        side="right"
        showCloseButton={false}
        className="w-full gap-0 overflow-y-auto border-0 bg-ticket p-0 shadow-[-1px_0_0_var(--l-rule)] sm:max-w-[500px]"
      >
        {/* モバイル: 戻る / 招待。PC: 名前と出欠 / 閉じる */}
        <div className="sticky top-0 z-[1] grid min-h-14 grid-cols-[72px_1fr_72px] items-center gap-2.5 bg-ticket px-[18px] py-2.5 md:flex">
          <button
            type="button"
            onClick={close}
            className="w-fit text-[13px] text-ink underline underline-offset-[3px] md:order-3 md:ml-auto"
          >
            <span className="md:hidden">戻る</span>
            <span className="hidden md:inline">閉じる</span>
          </button>
          <SheetTitle className="text-center font-bold text-[15px] text-ink md:order-1 md:text-left [overflow-wrap:anywhere]">
            <span className="md:hidden">招待</span>
            <span className="hidden md:inline">{fullName}</span>
          </SheetTitle>
          <span className="hidden md:order-2 md:inline-flex">
            {statusBadge}
          </span>
        </div>
        <SheetDescription className="sr-only">
          {fullName}への招待の出欠・来場・支払いと操作
        </SheetDescription>

        <div className="flex flex-col gap-2 px-[18px] pb-3.5">
          <div className="flex items-start justify-between gap-2.5 md:hidden">
            <h2 className="font-bold text-[19px] leading-snug [overflow-wrap:anywhere]">
              {fullName}
            </h2>
            {statusBadge}
          </div>
          <p className="text-ink2 text-xs [overflow-wrap:anywhere]">
            {isAddressLabel && "宛名 ・ "}
            {meta.join(" ・ ")}
          </p>
          {can.copy && (
            <Button
              size="sm"
              variant="outline"
              className="hidden self-start md:inline-flex"
              onClick={() => void handleCopy()}
            >
              リンクをコピー
            </Button>
          )}
        </div>

        <section
          aria-labelledby="m8-attendees"
          className="flex flex-col gap-2 border-rule border-t px-[18px] py-3.5"
        >
          <h3 id="m8-attendees" className={eyebrowClass}>
            Attendees
          </h3>
          {accepted ? (
            <ul className="flex flex-col">
              <AttendeeRow
                name={`${invitation.guestName ?? "（名前なし）"}（本人）`}
                afterParty={
                  fees.afterPartyEnabled &&
                  invitation.afterPartyAttendance === "attending"
                }
                checkedInAt={
                  invitation.checkedIn ? invitation.checkedInAt : null
                }
                checkedIn={invitation.checkedIn}
              />
              {invitation.companions.map((companion) => (
                <AttendeeRow
                  key={companion.id}
                  name={companion.name}
                  afterParty={
                    fees.afterPartyEnabled &&
                    invitation.afterPartyAttendance === "attending" &&
                    companion.afterPartyAttending
                  }
                  checkedIn={companion.checkedIn}
                  checkedInAt={companion.checkedInAt}
                />
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-ink2">
              {attendance === "pending"
                ? "まだ回答がありません。リンクを送ると、回答がここに出ます。"
                : attendance === "declined"
                  ? "欠席の回答です。"
                  : "無効にした招待です。ゲストはこのリンクで回答できません。"}
            </p>
          )}
        </section>

        {(money.billingTotal > 0 || money.paidAmount > 0) && (
          <MoneySection
            eventId={eventId}
            invitation={invitation}
            fees={fees}
            money={money}
            companionCount={companionCount}
            canMark={can.mark}
            canUnmark={can.unmark}
          />
        )}

        <DetailActions
          eventId={eventId}
          invitation={invitation}
          attendance={attendance}
          can={can}
          seatsFreed={accepted ? 1 + companionCount : 0}
          onCopy={() => void handleCopy()}
          onDeleted={() => router.push(listHref, { scroll: false })}
        />
      </SheetContent>
    </Sheet>
  );
}

function AttendeeRow({
  name,
  afterParty,
  checkedIn,
  checkedInAt,
}: {
  name: string;
  afterParty: boolean;
  checkedIn: boolean;
  checkedInAt: number | null;
}) {
  return (
    <li className="flex min-h-10 items-center justify-between gap-2.5 border-rule border-b border-dotted py-1.5 last:border-b-0">
      <span className="text-sm [overflow-wrap:anywhere]">{name}</span>
      <span className="flex flex-none items-center gap-1.5">
        {afterParty && <Badge variant="wait">懇親会</Badge>}
        <span className={cn("text-xs", checkedIn ? "text-ink" : "text-ink2")}>
          {checkedIn
            ? `来場${checkedInAt ? ` ${formatEpochTime(checkedInAt)}` : ""}`
            : "未受付"}
        </span>
      </span>
    </li>
  );
}

// ============================================================
// お金
// ============================================================

function MoneySection({
  eventId,
  invitation,
  fees,
  money,
  companionCount,
  canMark,
  canUnmark,
}: {
  eventId: string;
  invitation: AdminInvitationDetail;
  fees: FeeSettings;
  money: ReturnType<typeof invitationMoney>;
  companionCount: number;
  canMark: boolean;
  canUnmark: boolean;
}) {
  const [confirmingMark, setConfirmingMark] = useState(false);
  const [markError, setMarkError] = useState<string | null>(null);
  const [unmarkOpen, setUnmarkOpen] = useState(false);
  const [isPending, startTransition] = useTransition();

  const billing = calcBilling(fees, {
    status: invitation.status,
    companionCount,
    afterPartyAttendance: invitation.afterPartyAttendance,
    afterPartyCompanionCount: invitation.companions.filter(
      (c) => c.afterPartyAttending,
    ).length,
  });
  const formula = [
    billing.attendanceSubtotal > 0
      ? `参加費 ${yen(billing.attendanceFee)} × ${billing.attendeeCount} 名`
      : null,
    billing.afterPartySubtotal > 0
      ? `懇親会 ${yen(billing.afterPartyFee)} × ${billing.afterPartyCount} 名`
      : null,
  ].filter(Boolean);
  const receivedLabel = [
    "受領",
    invitation.paidMethod ? PAID_METHOD_LABELS[invitation.paidMethod] : null,
    invitation.paidAt ? `${formatEpochMonthDay(invitation.paidAt)} 最終` : null,
  ]
    .filter(Boolean)
    .join(" ・ ");

  const record = () => {
    setMarkError(null);
    startTransition(async () => {
      const result = await markInvitationPaid(eventId, invitation.id);
      if (result?.error) {
        setMarkError(result.error);
        return;
      }
      setConfirmingMark(false);
      toast.success("入金を記録しました");
    });
  };

  return (
    <section
      aria-labelledby="m8-money"
      className="flex flex-col gap-2 border-rule border-t px-[18px] py-3.5"
    >
      <div className="flex items-center justify-between">
        <h3 id="m8-money" className={eyebrowClass}>
          Money
        </h3>
        {money.mark === "unpaid" && (
          <Badge variant="alert">未払い {yen(money.due)}</Badge>
        )}
        {money.mark === "refund" && (
          <Badge variant="alert">返金待ち {yen(money.paidAmount)}</Badge>
        )}
        {money.mark === "paid" && <Badge variant="yes">支払い済み</Badge>}
      </div>
      {money.billingTotal > 0 && (
        <div className="flex justify-between gap-3 text-ink2 text-xs">
          <span>{formula.join(" + ")}</span>
          <span className="font-num">{yen(money.billingTotal)}</span>
        </div>
      )}
      {money.paidAmount > 0 && (
        <div className="flex justify-between gap-3 text-ink2 text-xs">
          <span>{receivedLabel}</span>
          <span className="font-num">− {yen(money.paidAmount)}</span>
        </div>
      )}
      {money.mark === "unpaid" && (
        <div className="flex justify-between gap-3">
          <span className="font-bold">未払い</span>
          <span className="font-bold font-num text-wine">{yen(money.due)}</span>
        </div>
      )}
      {money.mark === "refund" && (
        <p className="text-ink2 text-xs">
          欠席になったため、受け取った分を返す必要があります。返金は決済サービスの管理画面か手渡しで行い、終わったら「記録を解除」を押してください。
        </p>
      )}
      {money.paidAmount > 0 && (
        <p className="text-ink2 text-xs">
          受領の 1 回ずつの記録はまだ残していません。合計だけを出しています。
        </p>
      )}

      {canMark &&
        (confirmingMark ? (
          <div className="flex flex-col gap-2 rounded-[10px] bg-paper p-3.5 shadow-[inset_0_0_0_1.5px_var(--l-ink)]">
            <p className="font-bold">{yen(money.due)}の入金を記録する</p>
            <p className="text-ink2 text-xs">
              振込などで受け取った分を記録します。決済サービスの返金はここではできません。記録は「記録を解除」で取り消せます。
            </p>
            {markError && (
              <Notice title="記録できませんでした" live>
                {markError}
              </Notice>
            )}
            <div className="flex justify-end gap-2">
              <Button
                size="sm"
                variant="quiet"
                disabled={isPending}
                onClick={() => setConfirmingMark(false)}
              >
                キャンセル
              </Button>
              <Button size="sm" disabled={isPending} onClick={record}>
                {isPending ? "記録しています…" : "記録する"}
              </Button>
            </div>
          </div>
        ) : (
          <Button
            variant="outline"
            className="w-full"
            onClick={() => setConfirmingMark(true)}
          >
            入金を記録（振込など）
          </Button>
        ))}

      {canUnmark && (
        <>
          <button
            type="button"
            className="self-start text-[13px] text-ink underline underline-offset-[3px]"
            onClick={() => setUnmarkOpen(true)}
          >
            記録を解除
          </button>
          <ConfirmDialog
            open={unmarkOpen}
            onOpenChange={setUnmarkOpen}
            title="入金記録の解除"
            description={`受領 ${yen(money.paidAmount)} の記録を消します。決済サービスの返金はここでは行いません。返金は決済サービスの管理画面で行ってください。`}
            confirmLabel="解除"
            destructive
            onConfirm={async () => {
              const result = await unmarkInvitationPaid(eventId, invitation.id);
              if (result?.error) return result.error;
              toast.success("入金記録を解除しました");
              return undefined;
            }}
          />
        </>
      )}
    </section>
  );
}

// ============================================================
// 操作
// ============================================================

function DetailActions({
  eventId,
  invitation,
  attendance,
  can,
  seatsFreed,
  onCopy,
  onDeleted,
}: {
  eventId: string;
  invitation: AdminInvitationDetail;
  attendance: ReturnType<typeof attendanceOf>;
  can: {
    copy: boolean;
    proxy: boolean;
    invalidate: boolean;
    remove: boolean;
  };
  seatsFreed: number;
  onCopy: () => void;
  onDeleted: () => void;
}) {
  const [dialog, setDialog] = useState<
    "decline" | "accept" | "invalidate" | "delete" | null
  >(null);
  const close = (open: boolean) => {
    if (!open) setDialog(null);
  };
  const invalidateNote =
    attendance === "accepted"
      ? `無効にすると欠席に変わり、同伴者と来場記録が消えて ${seatsFreed} 席が空きます。`
      : "無効にすると、ゲストはこのリンクで回答できなくなります。";

  if (!can.copy && !can.proxy && !can.invalidate && !can.remove) return null;

  return (
    <section
      aria-label="この招待の操作"
      className="mt-auto flex flex-col gap-2.5 border-rule border-t px-[18px] pt-3.5 pb-7"
    >
      <div className="flex flex-col gap-2.5 md:flex-row md:flex-wrap">
        {can.copy && (
          <Button variant="quiet" className="w-full md:hidden" onClick={onCopy}>
            リンクをコピー
          </Button>
        )}
        {can.proxy && attendance === "accepted" && (
          <Button
            variant="quiet"
            className="w-full md:w-auto"
            onClick={() => setDialog("decline")}
          >
            欠席に変更（代理）
          </Button>
        )}
        {can.proxy && attendance === "declined" && (
          <Button
            variant="quiet"
            className="w-full md:w-auto"
            onClick={() => setDialog("accept")}
          >
            出席に変更（代理）
          </Button>
        )}
        {can.invalidate && (
          <Button
            variant="destructive"
            className="w-full md:w-auto"
            onClick={() => setDialog("invalidate")}
          >
            無効にする
          </Button>
        )}
        {can.remove && (
          <Button
            variant="destructive"
            className="w-full md:w-auto"
            onClick={() => setDialog("delete")}
          >
            削除
          </Button>
        )}
      </div>
      {can.invalidate && <p className="text-ink2 text-xs">{invalidateNote}</p>}

      <ConfirmDialog
        open={dialog === "decline"}
        onOpenChange={close}
        title="欠席に変更（代理）"
        description={`欠席に変わり、同伴者と来場記録が消えます。${seatsFreed} 席が空きます。`}
        confirmLabel="欠席に変更"
        onConfirm={async () => {
          const result = await proxyChangeStatus(
            eventId,
            invitation.id,
            "declined",
          );
          if (result?.error) return result.error;
          toast.success("欠席に変更しました");
          return undefined;
        }}
      />
      <ConfirmDialog
        open={dialog === "accept"}
        onOpenChange={close}
        title="出席に変更（代理）"
        description="出席に戻します。席を 1 つ使います。同伴者は戻らないため、必要ならゲストに回答し直してもらってください。"
        confirmLabel="出席に変更"
        onConfirm={async () => {
          const result = await proxyChangeStatus(
            eventId,
            invitation.id,
            "accepted",
          );
          if (result?.error) return result.error;
          toast.success("出席に変更しました");
          return undefined;
        }}
      />
      <ConfirmDialog
        open={dialog === "invalidate"}
        onOpenChange={close}
        title="招待を無効にする"
        description={invalidateNote}
        confirmLabel="無効にする"
        destructive
        onConfirm={async () => {
          const result = await invalidateInvitation(eventId, invitation.id);
          if (result?.error) return result.error;
          toast.success("招待を無効にしました");
          return undefined;
        }}
      />
      <ConfirmDialog
        open={dialog === "delete"}
        onOpenChange={close}
        title="招待の削除"
        description="無効にした招待を一覧から消します。元に戻せません。"
        confirmLabel="削除"
        destructive
        onConfirm={async () => {
          // 消したあとにこの画面を描き直すと 404 になるため、先に一覧へ戻ってから消す
          onDeleted();
          const result = await deleteInvitation(eventId, invitation.id);
          if (result?.error) {
            toast.error(`招待を削除できませんでした。${result.error}`);
            return result.error;
          }
          toast.success("招待を削除しました");
          return undefined;
        }}
      />
    </section>
  );
}
