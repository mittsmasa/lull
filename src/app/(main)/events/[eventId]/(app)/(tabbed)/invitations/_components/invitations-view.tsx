"use client";

import { CaretDown, MagnifyingGlass } from "@phosphor-icons/react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import {
  deleteInvitation,
  invalidateInvitation,
} from "@/app/(main)/events/[eventId]/(app)/(tabbed)/invitations/_actions";
import { ConfirmDialog } from "@/app/(main)/events/[eventId]/_components/confirm-dialog";
import {
  PageBody,
  PageHead,
} from "@/app/(main)/events/[eventId]/_components/page-parts";
import { EmptyState } from "@/components/lull/empty-state";
import { Notice } from "@/components/lull/notice";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import type { EventStatus } from "@/db/schema";
import { callAction } from "@/lib/call-action";
import { copyText } from "@/lib/clipboard";
import {
  formatEpochMonthDay,
  formatYenJa,
  formatYenNumber,
} from "@/lib/format";
import {
  attendanceLabels,
  attendanceVariants,
  canDeleteInvitation,
  countInvitationFilters,
  filterInvitations,
  INVITATION_FILTERS,
  type InvitationFilter,
  type InvitationMoney,
  type InvitationQuery,
  type IssuerOption,
  invitationFilterLabels,
  invitationQueryString,
  selectAttendance,
  selectInvitationMoney,
  selectInvitationName,
  selectInvitationQuery,
  selectIssuerOptions,
} from "@/lib/invitation-admin";
import {
  formatGuestInvitationCopy,
  guestInvitationCopiedMessage,
} from "@/lib/invitation-copy";
import type { FeeSettings } from "@/lib/payment";
import type { InvitationItem } from "@/lib/queries/invitations";
import { setSearchParams } from "@/lib/search-params";
import { buildShareUrl } from "@/lib/share-url";
import { cn } from "@/lib/utils";
import type { InvitationsScreen } from "../_data";
import { IssueInvitationDialog, IssueInvitationForm } from "./issue-invitation";

const linkClass =
  "whitespace-nowrap text-[13px] text-ink underline underline-offset-[3px]";

/**
 * M7 招待。主催者は全員の招待に発行者の列と絞り込み、出演者は自分の発行分だけ。
 * 上に発表会全体の 1 行の集計（全員）。行を押すと M8（一覧の上のパネル）
 */
export function InvitationsView({
  screen,
  selectedId,
}: {
  screen: InvitationsScreen;
  /** M8 を開いているときの行 */
  selectedId: string | null;
}) {
  const { eventId, status, role, fees, rows, summary } = screen;
  const isOrganizer = role === "organizer";
  const searchParams = useSearchParams();
  const [issueOpen, setIssueOpen] = useState(
    () => searchParams.get("new") !== null,
  );

  // 出欠・お金の絞り込みと検索は誰にでも効かせる（ホームの ?filter=unpaid|refund を受ける）。
  // 発行者の絞り込みは主催者だけ
  const query = selectInvitationQuery(
    Object.fromEntries(searchParams.entries()),
    { role, rows },
  );
  const listed = filterInvitations(rows, query, fees);
  const counts = countInvitationFilters(rows, query.issuer, fees);
  const queryString = invitationQueryString(query);
  const canIssue = status === "published" || status === "ongoing";
  const hasMoney =
    fees.attendanceFee > 0 ||
    fees.afterPartyEnabled ||
    rows.some((r) => (r.paidAmount ?? 0) > 0);

  const openIssue = () => setIssueOpen(true);
  const closeIssue = (open: boolean) => {
    setIssueOpen(open);
    if (!open && searchParams.get("new") !== null) {
      setSearchParams({ new: null });
    }
  };

  const rowHref = (id: string) =>
    `/events/${eventId}/invitations/${id}${queryString ? `?${queryString}` : ""}`;

  return (
    <PageBody>
      <PageHead
        eyebrow={isOrganizer ? "Invitations" : "Your invitations"}
        title={isOrganizer ? "招待" : "あなたの招待"}
        action={
          canIssue && (
            <>
              {!isOrganizer && (
                <div className="hidden md:block">
                  <IssueInvitationForm eventId={eventId} layout="inline" />
                </div>
              )}
              <Button
                size="sm"
                className={cn(
                  "md:h-11 md:px-[18px] md:text-sm",
                  !isOrganizer && "md:hidden",
                )}
                onClick={openIssue}
              >
                招待を作る
              </Button>
            </>
          )
        }
      />

      {status === "draft" && (
        <Notice tone="info">
          招待状を公開すると、ゲストの招待を作れます。
        </Notice>
      )}

      <section
        aria-label="発表会全体の集計"
        className="rounded-lg bg-ticket px-3.5 py-3 text-[13px] text-ink2 md:bg-paper"
      >
        発表会全体: {summary}
      </section>

      {rows.length > 0 && (
        <FilterBar
          query={query}
          counts={counts}
          issuers={isOrganizer ? selectIssuerOptions(rows) : null}
        />
      )}

      {rows.length === 0 ? (
        <EmptyState
          className="rounded-[10px] bg-ticket px-4 py-5 md:bg-paper"
          title="招待はありません。"
          description={
            canIssue
              ? "「招待を作る」で宛名を入れると、リンクがコピーされます。LINE やメールで送ってください。"
              : status === "draft"
                ? "公開すると招待を作れます。"
                : "この発表会では招待を作れません。"
          }
          action={
            canIssue && (
              <Button variant="outline" onClick={openIssue}>
                招待を作る
              </Button>
            )
          }
        />
      ) : listed.length === 0 ? (
        <EmptyState
          className="rounded-[10px] bg-ticket px-4 py-5 md:bg-paper"
          title="該当する招待はありません。"
          description="別の条件を試してください。"
          action={
            <Button
              variant="outline"
              onClick={() =>
                setSearchParams({ filter: null, issuer: null, q: null })
              }
            >
              条件を外す
            </Button>
          }
        />
      ) : (
        <>
          <ul className="flex flex-col md:hidden">
            {listed.map((invitation) => (
              <MobileItem
                key={invitation.id}
                invitation={invitation}
                money={selectInvitationMoney(invitation, fees)}
                href={rowHref(invitation.id)}
                isOrganizer={isOrganizer}
                selected={invitation.id === selectedId}
                hasMoney={hasMoney}
              />
            ))}
          </ul>
          <InvitationTable
            eventId={eventId}
            rows={listed}
            fees={fees}
            hrefOf={rowHref}
            isOrganizer={isOrganizer}
            selectedId={selectedId}
            hasMoney={hasMoney}
            eventStatus={status}
            canInvalidate={canIssue}
          />
        </>
      )}

      {isOrganizer && hasMoney && rows.length > 0 && (
        <p className="text-ink2 text-xs">
          集計（ホームの数字）は出席者だけを数えます。返金待ちは集計に入れず、この一覧の印で追います。
        </p>
      )}

      {canIssue && (
        <IssueInvitationDialog
          eventId={eventId}
          open={issueOpen}
          onOpenChange={closeIssue}
        />
      )}
    </PageBody>
  );
}

// ============================================================
// 絞り込み
// ============================================================

function FilterBar({
  query,
  counts,
  issuers,
}: {
  query: InvitationQuery;
  counts: Record<InvitationFilter, number>;
  /** 発行者の選択肢。null なら発行者の絞り込みを出さない（出演者） */
  issuers: IssuerOption[] | null;
}) {
  const [q, setQ] = useState(query.q);
  // 「条件を外す」など欄の外で URL の q が変わったら、検索欄もそろえる。
  // 入力中は trim した値が URL と同じなので、打ちかけの空白は消さない
  const [syncedQ, setSyncedQ] = useState(query.q);
  if (query.q !== syncedQ) {
    setSyncedQ(query.q);
    if (query.q !== q.trim()) setQ(query.q);
  }

  return (
    <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
      <fieldset className="m-0 flex min-w-0 flex-wrap items-center gap-1.5 border-0 p-0">
        <legend className="sr-only">絞り込み</legend>
        {INVITATION_FILTERS.map((filter) => {
          const on = query.filter === filter;
          return (
            <button
              key={filter}
              type="button"
              aria-pressed={on}
              onClick={() =>
                setSearchParams({ filter: filter === "all" ? null : filter })
              }
              className={cn(
                chipClass(on),
                // モバイルは数の少ない出欠を畳む（選んでいるときは出す）
                (filter === "accepted" || filter === "declined") &&
                  !on &&
                  "hidden md:inline-flex",
              )}
            >
              {invitationFilterLabels[filter]}
              <span className="font-num">{counts[filter]}</span>
            </button>
          );
        })}
        {issuers && <IssuerMenu issuer={query.issuer} issuers={issuers} />}
      </fieldset>
      <div className="relative md:w-[220px]">
        <MagnifyingGlass
          aria-hidden="true"
          className="-translate-y-1/2 pointer-events-none absolute top-1/2 left-3 size-4 text-ink2"
        />
        <Input
          type="search"
          aria-label="名前・メールで探す"
          placeholder="名前・メールで探す"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setSearchParams({ q: e.target.value.trim() || null });
          }}
          className="pl-9"
        />
      </div>
    </div>
  );
}

/** 発行した人で絞り込む（主催者）。issuer は手元にある発行者か null に直してある */
function IssuerMenu({
  issuer,
  issuers,
}: {
  issuer: string | null;
  issuers: IssuerOption[];
}) {
  const issuerLabel =
    issuer === null
      ? "全員"
      : (issuers.find((i) => i.key === issuer)?.label ?? "全員");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={chipClass(issuer !== null)}
          aria-label={`発行した人で絞り込む（いま: ${issuerLabel}）`}
        >
          発行: {issuerLabel}
          <CaretDown aria-hidden="true" className="size-3" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-w-[280px]">
        <DropdownMenuRadioGroup
          value={issuer ?? ""}
          onValueChange={(value) => setSearchParams({ issuer: value || null })}
        >
          <DropdownMenuRadioItem value="">全員</DropdownMenuRadioItem>
          {issuers.map((option) => (
            <DropdownMenuRadioItem key={option.key} value={option.key}>
              <span className="[overflow-wrap:anywhere]">{option.label}</span>
              <span className="ml-auto pl-2 font-num text-ink2 text-xs">
                {option.count}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function chipClass(on: boolean) {
  return cn(
    "inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-full px-3 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring",
    on
      ? "bg-wine-tint font-bold text-wine shadow-[inset_0_0_0_1.5px_var(--l-wine)]"
      : "text-ink2 shadow-[inset_0_0_0_1px_var(--l-line)]",
  );
}

// ============================================================
// 行の部品
// ============================================================

function MoneyMarkBadge({
  money,
  withAmount,
}: {
  money: InvitationMoney;
  withAmount: boolean;
}) {
  if (money.mark === "unpaid") {
    return (
      <Badge variant="alert">
        未払い{withAmount && ` ${formatYenJa(money.due)}`}
      </Badge>
    );
  }
  if (money.mark === "refund") {
    return (
      <Badge variant="alert">
        返金待ち{withAmount && ` ${formatYenJa(money.paidAmount)}`}
      </Badge>
    );
  }
  return null;
}

function NameCell({
  invitation,
  href,
}: {
  invitation: InvitationItem;
  href: string;
}) {
  const { name, isAddressLabel, companions } = selectInvitationName(invitation);
  const invalid = selectAttendance(invitation) === "invalid";
  return (
    <>
      <Link
        href={href}
        scroll={false}
        className={cn(
          "font-bold underline-offset-[3px] [overflow-wrap:anywhere] hover:underline md:font-normal md:underline",
          invalid && "text-ink2",
          invitation.guestName === null && "font-normal text-ink2",
        )}
      >
        {name}
      </Link>
      {companions && <span className="text-[13px]"> {companions}</span>}
      {isAddressLabel && <span className="ml-1 text-ink2 text-xs">宛名</span>}
    </>
  );
}

/** 未回答の招待リンクをもう一度コピーする */
function CopyLinkButton({ invitation }: { invitation: InvitationItem }) {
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
  return (
    <Button
      size="sm"
      variant="outline"
      className="relative z-[1]"
      onClick={() => void handleCopy()}
    >
      リンクをコピー
    </Button>
  );
}

function MobileItem({
  invitation,
  money,
  href,
  isOrganizer,
  selected,
  hasMoney,
}: {
  invitation: InvitationItem;
  money: InvitationMoney;
  href: string;
  isOrganizer: boolean;
  selected: boolean;
  hasMoney: boolean;
}) {
  const attendance = selectAttendance(invitation);
  const meta = [
    isOrganizer ? `招待: ${invitation.inviterDisplayName}` : null,
    attendance === "pending"
      ? `${formatEpochMonthDay(invitation.createdAt)} 発行`
      : null,
    attendance === "accepted" && invitation.afterPartyAttendance === "attending"
      ? `懇親会 ${1 + invitation.afterPartyCompanionCount}`
      : null,
    hasMoney && money.mark === "paid" ? "支払い済み" : null,
  ].filter(Boolean);

  return (
    <li
      className={cn(
        "relative flex flex-col gap-1 border-rule border-b py-3 has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-ring",
        selected && "bg-wine-tint",
      )}
    >
      <div className="flex items-start justify-between gap-2.5">
        <p className="min-w-0 [&>a]:after:absolute [&>a]:after:inset-0">
          <NameCell invitation={invitation} href={href} />
        </p>
        <Badge variant={attendanceVariants[attendance]}>
          {attendanceLabels[attendance]}
        </Badge>
      </div>
      {(meta.length > 0 ||
        money.mark === "unpaid" ||
        money.mark === "refund") && (
        <div className="flex items-center justify-between gap-2.5">
          <span className="text-ink2 text-xs [overflow-wrap:anywhere]">
            {meta.join(" ・ ")}
          </span>
          <MoneyMarkBadge money={money} withAmount />
        </div>
      )}
      {!isOrganizer && attendance === "pending" && (
        <div>
          <CopyLinkButton invitation={invitation} />
        </div>
      )}
    </li>
  );
}

// ============================================================
// PC の表
// ============================================================

function InvitationTable({
  eventId,
  rows,
  fees,
  hrefOf,
  isOrganizer,
  selectedId,
  hasMoney,
  eventStatus,
  canInvalidate,
}: {
  eventId: string;
  rows: InvitationItem[];
  fees: FeeSettings;
  hrefOf: (id: string) => string;
  isOrganizer: boolean;
  selectedId: string | null;
  hasMoney: boolean;
  eventStatus: EventStatus;
  canInvalidate: boolean;
}) {
  const showParty = fees.afterPartyEnabled;
  const th = "whitespace-nowrap px-2 py-2 font-bold";
  const td = "px-2 py-[11px]";
  const num = "px-2 py-[11px] text-right font-num";
  return (
    <table className="hidden w-full border-collapse text-[13px] md:table">
      <caption className="sr-only">招待の一覧</caption>
      <thead>
        <tr className="border-line border-b-[1.5px] text-left text-ink2 text-xs">
          <th scope="col" className={th}>
            宛名 / 回答者
          </th>
          {isOrganizer && (
            <th scope="col" className={th}>
              発行
            </th>
          )}
          <th scope="col" className={th}>
            出欠
          </th>
          <th scope="col" className={cn(th, "text-right")}>
            人数
          </th>
          {isOrganizer && showParty && (
            <th scope="col" className={cn(th, "text-right")}>
              懇親会
            </th>
          )}
          {hasMoney && (
            <>
              <th scope="col" className={cn(th, "text-right")}>
                請求
              </th>
              <th scope="col" className={cn(th, "text-right")}>
                受領
              </th>
            </>
          )}
          <th scope="col" className={th}>
            <span className="sr-only">印と操作</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((invitation) => {
          const attendance = selectAttendance(invitation);
          const money = selectInvitationMoney(invitation, fees);
          const accepted = attendance === "accepted";
          const answered = accepted || attendance === "declined";
          const received =
            money.paidAmount > 0
              ? formatYenNumber(money.paidAmount)
              : answered
                ? "0"
                : "—";
          return (
            <tr
              key={invitation.id}
              className={cn(
                "border-rule border-b",
                invitation.id === selectedId && "bg-wine-tint",
              )}
            >
              <td className={td}>
                <NameCell
                  invitation={invitation}
                  href={hrefOf(invitation.id)}
                />
              </td>
              {isOrganizer && (
                <td className={cn(td, "text-ink2 [overflow-wrap:anywhere]")}>
                  {invitation.inviterDisplayName}
                </td>
              )}
              <td className={td}>
                <Badge variant={attendanceVariants[attendance]}>
                  {attendanceLabels[attendance]}
                </Badge>
              </td>
              <td className={num}>
                {accepted ? 1 + invitation.companionCount : "—"}
              </td>
              {isOrganizer && showParty && (
                <td className={num}>
                  {accepted
                    ? invitation.afterPartyAttendance === "attending"
                      ? 1 + invitation.afterPartyCompanionCount
                      : 0
                    : "—"}
                </td>
              )}
              {hasMoney && (
                <>
                  <td className={num}>
                    {answered ? formatYenNumber(money.billingTotal) : "—"}
                  </td>
                  <td className={num}>{received}</td>
                </>
              )}
              <td className={td}>
                <RowEnd
                  eventId={eventId}
                  invitation={invitation}
                  money={money}
                  isOrganizer={isOrganizer}
                  hasMoney={hasMoney}
                  eventStatus={eventStatus}
                  canInvalidate={canInvalidate}
                />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/**
 * 行の右端。未払い・返金待ちは印、未回答はリンクのコピー、無効は削除
 */
function RowEnd({
  eventId,
  invitation,
  money,
  isOrganizer,
  hasMoney,
  eventStatus,
  canInvalidate,
}: {
  eventId: string;
  invitation: InvitationItem;
  money: InvitationMoney;
  isOrganizer: boolean;
  hasMoney: boolean;
  eventStatus: EventStatus;
  canInvalidate: boolean;
}) {
  const attendance = selectAttendance(invitation);
  if (attendance === "invalid") {
    if (money.mark === "refund") {
      return <MoneyMarkBadge money={money} withAmount={false} />;
    }
    return canDeleteInvitation(invitation, eventStatus) ? (
      <DeleteInvitationButton eventId={eventId} invitation={invitation} />
    ) : null;
  }
  if (attendance === "pending") {
    return (
      <span className="flex items-center gap-3">
        <CopyLinkButton invitation={invitation} />
        {!isOrganizer && canInvalidate && (
          <InvalidateInvitationButton
            eventId={eventId}
            invitation={invitation}
          />
        )}
      </span>
    );
  }
  if (!isOrganizer) return <CopyLinkButton invitation={invitation} />;
  if (money.mark === "unpaid" || money.mark === "refund") {
    return <MoneyMarkBadge money={money} withAmount={false} />;
  }
  if (hasMoney && money.mark === "paid") {
    return <span className="text-ink2 text-xs">支払い済み</span>;
  }
  return null;
}

function DeleteInvitationButton({
  eventId,
  invitation,
}: {
  eventId: string;
  invitation: InvitationItem;
}) {
  const [open, setOpen] = useState(false);
  const { name } = selectInvitationName(invitation);
  return (
    <>
      <button type="button" className={linkClass} onClick={() => setOpen(true)}>
        削除
      </button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="招待の削除"
        description={`${name}への無効な招待を一覧から消します。元に戻せません。`}
        confirmLabel="削除"
        destructive
        onConfirm={() =>
          callAction(() => deleteInvitation(eventId, invitation.id))
        }
        successMessage={"招待を削除しました"}
      />
    </>
  );
}

function InvalidateInvitationButton({
  eventId,
  invitation,
}: {
  eventId: string;
  invitation: InvitationItem;
}) {
  const [open, setOpen] = useState(false);
  const { name } = selectInvitationName(invitation);
  return (
    <>
      <button type="button" className={linkClass} onClick={() => setOpen(true)}>
        無効にする
      </button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="招待の無効化"
        description={`${name}は、このリンクで回答できなくなります。`}
        confirmLabel="無効にする"
        destructive
        onConfirm={() =>
          callAction(() => invalidateInvitation(eventId, invitation.id))
        }
        successMessage={"招待を無効にしました"}
      />
    </>
  );
}
