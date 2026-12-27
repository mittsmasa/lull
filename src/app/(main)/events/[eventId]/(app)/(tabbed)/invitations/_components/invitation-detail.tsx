"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import {
  deleteInvitation,
  invalidateInvitation,
  markInvitationPaid,
  proxyChangeStatus,
  unmarkInvitationPaid,
} from "@/app/(main)/events/[eventId]/(app)/(tabbed)/invitations/_actions";
import { ConfirmDialog } from "@/app/(main)/events/[eventId]/_components/confirm-dialog";
import { eyebrowStyle } from "@/app/(main)/events/[eventId]/_components/page-parts";
import { SidePanel } from "@/app/(main)/events/[eventId]/_components/side-panel";
import { Notice } from "@/components/lull/notice";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { EventStatus, MemberRole } from "@/db/schema";
import { ACTION_UNSENT_MESSAGE, callAction } from "@/lib/call-action";
import { copyText } from "@/lib/clipboard";
import { eventPath } from "@/lib/event-routes";
import {
  formatEpochMonthDay,
  formatEpochTime,
  formatYenJa,
} from "@/lib/format";
import {
  attendanceLabels,
  attendanceVariants,
  canDeleteInvitation,
  canInvalidate,
  canProxyChange,
  type InvitationMoney,
  invitationQueryString,
  parseInvitationQuery,
  selectAttendance,
  selectInvitationMoney,
  selectInvitationName,
} from "@/lib/invitation-admin";
import {
  formatGuestInvitationCopy,
  guestInvitationCopiedMessage,
} from "@/lib/invitation-copy";
import { type FeeSettings, PAID_METHOD_LABELS } from "@/lib/payment";
import type { AdminInvitationDetail } from "@/lib/queries/invitations";
import { buildShareUrl } from "@/lib/share-url";
import { css } from "@/styled-system/css";

/**
 * M8 招待の詳細。上から「誰が来るか、いくら受け取ったか、何ができるか」。
 * 代理の出欠変更・入金の記録と解除は主催者だけ。出演者には自分の発行分で
 * リンクのコピーと無効化・削除だけを出す。受領は 1 回ずつ並べ、差し引きを最後に出す
 */
export function InvitationDetailSheet({
  eventId,
  status,
  role,
  fees,
  invitation,
}: {
  eventId: string;
  status: EventStatus;
  role: MemberRole;
  fees: FeeSettings;
  invitation: AdminInvitationDetail;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const query = invitationQueryString(
    parseInvitationQuery(Object.fromEntries(searchParams.entries())),
  );
  const listHref = eventPath(eventId, "invitations", query);
  const close = () => router.push(listHref, { scroll: false });

  const isOrganizer = role === "organizer";
  const attendance = selectAttendance(invitation);
  const invalid = attendance === "invalid";
  const accepted = attendance === "accepted";
  const { name, isAddressLabel, companions } = selectInvitationName(invitation);
  const fullName = companions ? `${name} ${companions}` : name;
  const money = selectInvitationMoney(invitation, fees);

  const can = {
    copy: !invalid,
    proxy: isOrganizer && canProxyChange(invitation, status),
    invalidate: canInvalidate(invitation, status),
    remove: canDeleteInvitation(invitation, status),
    mark: isOrganizer && money.mark === "unpaid",
    unmark: isOrganizer && money.receipts.length > 0,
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
    <SidePanel
      title={
        <>
          <span className={css({ display: { md: "none" } })}>招待</span>
          <span className={css({ display: { base: "none", md: "inline" } })}>
            {fullName}
          </span>
        </>
      }
      description={`${fullName}への招待の出欠・来場・支払いと操作`}
      onClose={close}
      closeLabel={
        <>
          <span className={css({ display: { md: "none" } })}>戻る</span>
          <span className={css({ display: { base: "none", md: "inline" } })}>
            閉じる
          </span>
        </>
      }
      headerEnd={
        <span className={css({ display: { base: "none", md: "inline-flex" } })}>
          {statusBadge}
        </span>
      }
    >
      <div
        className={css({
          display: "flex",
          flexDirection: "column",
          gap: "2",
          px: "18px",
          pb: "3.5",
        })}
      >
        <div
          className={css({
            display: { base: "flex", md: "none" },
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: "2.5",
          })}
        >
          <h2
            className={css({
              fontWeight: "bold",
              fontSize: "19px",
              lineHeight: "1.375",
              overflowWrap: "anywhere",
            })}
          >
            {fullName}
          </h2>
          {statusBadge}
        </div>
        <p
          className={css({
            color: "ink2",
            fontSize: "xs",
            overflowWrap: "anywhere",
          })}
        >
          {isAddressLabel && "宛名 ・ "}
          {meta.join(" ・ ")}
        </p>
        {can.copy && (
          <div
            className={css({
              display: { base: "none", md: "flex" },
              alignSelf: "flex-start",
            })}
          >
            <Button
              size="sm"
              variant="outline"

              onClick={() => void handleCopy()}
            >
              リンクをコピー
            </Button>
          </div>
        )}
      </div>

      <section
        aria-labelledby="m8-attendees"
        className={css({
          display: "flex",
          flexDirection: "column",
          gap: "2",
          borderColor: "rule",
          borderTopWidth: "1px",
          px: "18px",
          py: "3.5",
        })}
      >
        <h3 id="m8-attendees" className={css(eyebrowStyle)}>
          Attendees
        </h3>
        {accepted ? (
          <ul className={css({ display: "flex", flexDirection: "column" })}>
            <AttendeeRow
              name={`${invitation.guestName ?? "（名前なし）"}（本人）`}
              afterParty={
                fees.afterPartyEnabled &&
                invitation.afterPartyAttendance === "attending"
              }
              checkedInAt={invitation.checkedIn ? invitation.checkedInAt : null}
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
          <p className={css({ fontSize: "13px", color: "ink2" })}>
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
          money={money}
          canMark={can.mark}
          canUnmark={can.unmark}
        />
      )}

      <DetailActions
        eventId={eventId}
        invitation={invitation}
        attendance={attendance}
        can={can}
        seatsFreed={accepted ? 1 + invitation.companionCount : 0}
        onCopy={() => void handleCopy()}
        onDeleted={() => router.push(listHref, { scroll: false })}
      />
    </SidePanel>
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
    <li
      className={css({
        display: "flex",
        minH: "10",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "2.5",
        borderColor: "rule",
        borderBottomWidth: "1px",
        borderStyle: "dotted",
        py: "1.5",
        _last: { borderBottomWidth: "0" },
      })}
    >
      <span className={css({ fontSize: "sm", overflowWrap: "anywhere" })}>
        {name}
      </span>
      <span
        className={css({
          display: "flex",
          flex: "none",
          alignItems: "center",
          gap: "1.5",
        })}
      >
        {afterParty && <Badge variant="wait">懇親会</Badge>}
        <span
          className={css(
            { fontSize: "xs" },
            checkedIn ? { color: "ink" } : { color: "ink2" },
          )}
        >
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
  money,
  canMark,
  canUnmark,
}: {
  eventId: string;
  invitation: Pick<AdminInvitationDetail, "id">;
  /** 請求の内訳・受領・印。金額はすべてここから出す */
  money: InvitationMoney;
  canMark: boolean;
  canUnmark: boolean;
}) {
  const [confirmingMark, setConfirmingMark] = useState(false);
  const [markError, setMarkError] = useState<string | null>(null);
  const [unmarkOpen, setUnmarkOpen] = useState(false);
  const [isPending, startTransition] = useTransition();

  const { billing } = money;
  const formula = [
    billing.attendanceSubtotal > 0
      ? `参加費 ${formatYenJa(billing.attendanceFee)} × ${billing.attendeeCount} 名`
      : null,
    billing.afterPartySubtotal > 0
      ? `懇親会 ${formatYenJa(billing.afterPartyFee)} × ${billing.afterPartyCount} 名`
      : null,
  ].filter(Boolean);

  const record = () => {
    setMarkError(null);
    startTransition(async () => {
      const outcome = await callAction(() =>
        markInvitationPaid(eventId, invitation.id),
      );
      if (!outcome.sent) {
        setMarkError(ACTION_UNSENT_MESSAGE);
        return;
      }
      if (outcome.result?.error) {
        setMarkError(outcome.result.error);
        return;
      }
      setConfirmingMark(false);
      toast.success("入金を記録しました");
    });
  };

  return (
    <section
      aria-labelledby="m8-money"
      className={css({
        display: "flex",
        flexDirection: "column",
        gap: "2",
        borderColor: "rule",
        borderTopWidth: "1px",
        px: "18px",
        py: "3.5",
      })}
    >
      <div
        className={css({
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        })}
      >
        <h3 id="m8-money" className={css(eyebrowStyle)}>
          Money
        </h3>
        {money.mark === "unpaid" && (
          <Badge variant="alert">未払い {formatYenJa(money.due)}</Badge>
        )}
        {money.mark === "refund" && (
          <Badge variant="alert">
            返金待ち {formatYenJa(money.paidAmount)}
          </Badge>
        )}
        {money.mark === "paid" && <Badge variant="yes">支払い済み</Badge>}
      </div>
      {money.billingTotal > 0 && (
        <div
          className={css({
            display: "flex",
            justifyContent: "space-between",
            gap: "3",
            color: "ink2",
            fontSize: "xs",
          })}
        >
          <span>{formula.join(" + ")}</span>
          <span className={css({ textStyle: "num" })}>
            {formatYenJa(money.billingTotal)}
          </span>
        </div>
      )}
      {money.receipts.map((receipt) => (
        <div
          key={receipt.id}
          className={css({
            display: "flex",
            justifyContent: "space-between",
            gap: "3",
            color: "ink2",
            fontSize: "xs",
          })}
        >
          <span>
            {formatEpochMonthDay(receipt.receivedAt)}{" "}
            {PAID_METHOD_LABELS[receipt.method]}
          </span>
          <span className={css({ textStyle: "num" })}>
            − {formatYenJa(receipt.amount)}
          </span>
        </div>
      ))}
      {money.mark === "unpaid" && (
        <div
          className={css({
            display: "flex",
            justifyContent: "space-between",
            gap: "3",
          })}
        >
          <span className={css({ fontWeight: "bold" })}>未払い</span>
          <span
            className={css({
              fontWeight: "bold",
              textStyle: "num",
              color: "wine",
            })}
          >
            {formatYenJa(money.due)}
          </span>
        </div>
      )}
      {money.mark === "refund" && (
        <p className={css({ color: "ink2", fontSize: "xs" })}>
          欠席になったため、受け取った分を返す必要があります。返金は決済サービスの管理画面か手渡しで行い、終わったら「記録を解除」を押してください。
        </p>
      )}

      {canMark &&
        (confirmingMark ? (
          <div
            className={css({
              display: "flex",
              flexDirection: "column",
              gap: "2",
              borderRadius: "10px",
              bg: "paper",
              p: "3.5",
              shadow: "inset 0 0 0 1.5px var(--l-ink)",
            })}
          >
            <p className={css({ fontWeight: "bold" })}>
              {formatYenJa(money.due)}の入金を記録する
            </p>
            <p className={css({ color: "ink2", fontSize: "xs" })}>
              振込などで受け取った分を記録します。決済サービスの返金はここではできません。記録は「記録を解除」で取り消せます。
            </p>
            {markError && (
              <Notice title="記録できませんでした" live>
                {markError}
              </Notice>
            )}
            <div
              className={css({
                display: "flex",
                justifyContent: "flex-end",
                gap: "2",
              })}
            >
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
            width="full"
            onClick={() => setConfirmingMark(true)}
          >
            入金を記録（振込など）
          </Button>
        ))}

      {canUnmark && (
        <>
          <button
            type="button"
            className={css({
              alignSelf: "flex-start",
              fontSize: "13px",
              color: "ink",
              textDecorationLine: "underline",
              textUnderlineOffset: "3px",
            })}
            onClick={() => setUnmarkOpen(true)}
          >
            記録を解除
          </button>
          <ConfirmDialog
            open={unmarkOpen}
            onOpenChange={setUnmarkOpen}
            title="入金記録の解除"
            description={`受領 ${formatYenJa(money.paidAmount)} の記録を消します。決済サービスの返金はここでは行いません。返金は決済サービスの管理画面で行ってください。`}
            confirmLabel="解除"
            destructive
            onConfirm={() =>
              callAction(() => unmarkInvitationPaid(eventId, invitation.id))
            }
            successMessage={"入金記録を解除しました"}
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
  attendance: ReturnType<typeof selectAttendance>;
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
      className={css({
        mt: "auto",
        display: "flex",
        flexDirection: "column",
        gap: "2.5",
        borderColor: "rule",
        borderTopWidth: "1px",
        px: "18px",
        pt: "3.5",
        pb: "7",
      })}
    >
      <div
        className={css({
          display: "flex",
          flexDirection: { base: "column", md: "row" },
          gap: "2.5",
          flexWrap: { md: "wrap" },
        })}
      >
        {can.copy && (
          <div className={css({ display: { base: "flex", md: "none" } })}>
            <Button variant="quiet" width="full" onClick={onCopy}>
              リンクをコピー
            </Button>
          </div>
        )}
        {can.proxy && attendance === "accepted" && (
          <Button
            variant="quiet"
            width="fullOnMobile"
            onClick={() => setDialog("decline")}
          >
            欠席に変更（代理）
          </Button>
        )}
        {can.proxy && attendance === "declined" && (
          <Button
            variant="quiet"
            width="fullOnMobile"
            onClick={() => setDialog("accept")}
          >
            出席に変更（代理）
          </Button>
        )}
        {can.invalidate && (
          <Button
            variant="destructive"
            width="fullOnMobile"
            onClick={() => setDialog("invalidate")}
          >
            無効にする
          </Button>
        )}
        {can.remove && (
          <Button
            variant="destructive"
            width="fullOnMobile"
            onClick={() => setDialog("delete")}
          >
            削除
          </Button>
        )}
      </div>
      {can.invalidate && (
        <p className={css({ color: "ink2", fontSize: "xs" })}>
          {invalidateNote}
        </p>
      )}

      <ConfirmDialog
        open={dialog === "decline"}
        onOpenChange={close}
        title="出欠の変更（代理）"
        description={`欠席に変わり、同伴者と来場記録が消えます。${seatsFreed} 席が空きます。`}
        confirmLabel="欠席に変更"
        onConfirm={() =>
          callAction(() =>
            proxyChangeStatus(eventId, invitation.id, "declined"),
          )
        }
        successMessage={"欠席に変更しました"}
      />
      <ConfirmDialog
        open={dialog === "accept"}
        onOpenChange={close}
        title="出欠の変更（代理）"
        description="出席に戻します。席を 1 つ使います。同伴者は戻らないため、必要ならゲストに回答し直してもらってください。"
        confirmLabel="出席に変更"
        onConfirm={() =>
          callAction(() =>
            proxyChangeStatus(eventId, invitation.id, "accepted"),
          )
        }
        successMessage={"出席に変更しました"}
      />
      <ConfirmDialog
        open={dialog === "invalidate"}
        onOpenChange={close}
        title="招待の無効化"
        description={invalidateNote}
        confirmLabel="無効にする"
        destructive
        onConfirm={() =>
          callAction(() => invalidateInvitation(eventId, invitation.id))
        }
        successMessage={"招待を無効にしました"}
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
          const outcome = await callAction(() =>
            deleteInvitation(eventId, invitation.id),
          );
          // 一覧へ移ったあとはダイアログが閉じているため、失敗はトーストでも伝える
          const error = outcome.sent
            ? outcome.result?.error
            : ACTION_UNSENT_MESSAGE;
          if (error) toast.error(`招待を削除できませんでした。${error}`);
          return outcome;
        }}
        successMessage="招待を削除しました"
      />
    </section>
  );
}
