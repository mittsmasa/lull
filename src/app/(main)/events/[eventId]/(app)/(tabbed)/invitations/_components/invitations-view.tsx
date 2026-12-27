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
import { canManageInvitations } from "@/lib/event-status";
import {
  formatEpochMonthDay,
  formatYenJa,
  formatYenNumber,
} from "@/lib/format";
import {
  attendanceLabels,
  attendanceVariants,
  canDeleteInvitation,
  canInvalidate,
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
import { css } from "@/styled-system/css";
import type { InvitationsScreen } from "../_data";
import { IssueInvitationDialog, IssueInvitationForm } from "./issue-invitation";

const linkStyle = css.raw({
  whiteSpace: "nowrap",
  fontSize: "13px",
  color: "ink",
  textDecorationLine: "underline",
  textUnderlineOffset: "3px",
});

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
  const canIssue = canManageInvitations(status);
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
                <div
                  className={css({ display: { base: "none", md: "block" } })}
                >
                  <IssueInvitationForm eventId={eventId} layout="inline" />
                </div>
              )}
              <div
                className={css(
                  { display: { base: "flex" } },
                  !isOrganizer && { display: { md: "none" } },
                )}
              >
                <Button size="pageAction" onClick={openIssue}>
                  招待を作る
                </Button>
              </div>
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
        className={css({
          borderRadius: "lg",
          bg: { base: "ticket", md: "paper" },
          px: "3.5",
          py: "3",
          fontSize: "13px",
          color: "ink2",
        })}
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
          css={css.raw({
            borderRadius: "10px",
            bg: { base: "ticket", md: "paper" },
            px: "4",
            py: "5",
          })}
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
          css={css.raw({
            borderRadius: "10px",
            bg: { base: "ticket", md: "paper" },
            px: "4",
            py: "5",
          })}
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
          <ul
            className={css({
              display: { base: "flex", md: "none" },
              flexDirection: "column",
            })}
          >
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
          />
        </>
      )}

      {isOrganizer && hasMoney && rows.length > 0 && (
        <p className={css({ color: "ink2", fontSize: "xs" })}>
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
    <div
      className={css({
        display: "flex",
        flexDirection: { base: "column", md: "row" },
        gap: "2.5",
        alignItems: { md: "center" },
        justifyContent: { md: "space-between" },
      })}
    >
      <fieldset
        className={css({
          m: "0",
          display: "flex",
          minW: "0",
          flexWrap: "wrap",
          alignItems: "center",
          gap: "1.5",
          borderWidth: "0",
          p: "0",
        })}
      >
        <legend className={css({ srOnly: true })}>絞り込み</legend>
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
              className={css(
                chipStyle(on),
                (filter === "accepted" || filter === "declined") &&
                  !on && { display: { base: "none", md: "inline-flex" } },
              )}
            >
              {invitationFilterLabels[filter]}
              <span className={css({ textStyle: "num" })}>
                {counts[filter]}
              </span>
            </button>
          );
        })}
        {issuers && <IssuerMenu issuer={query.issuer} issuers={issuers} />}
      </fieldset>
      <div className={css({ position: "relative", w: { md: "220px" } })}>
        <MagnifyingGlass
          aria-hidden="true"
          className={css({
            translate: "0 -50%",
            pointerEvents: "none",
            position: "absolute",
            top: "50%",
            left: "3",
            size: "4",
            color: "ink2",
          })}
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
          withIcon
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
          className={css(chipStyle(issuer !== null))}
          aria-label={`発行した人で絞り込む（いま: ${issuerLabel}）`}
        >
          発行: {issuerLabel}
          <CaretDown aria-hidden="true" className={css({ size: "3" })} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" width="fluid">
        <DropdownMenuRadioGroup
          value={issuer ?? ""}
          onValueChange={(value) => setSearchParams({ issuer: value || null })}
        >
          <DropdownMenuRadioItem value="">全員</DropdownMenuRadioItem>
          {issuers.map((option) => (
            <DropdownMenuRadioItem key={option.key} value={option.key}>
              <span className={css({ overflowWrap: "anywhere" })}>
                {option.label}
              </span>
              <span
                className={css({
                  ml: "auto",
                  pl: "2",
                  textStyle: "num",
                  color: "ink2",
                  fontSize: "xs",
                })}
              >
                {option.count}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function chipStyle(on: boolean) {
  return css.raw(
    {
      display: "inline-flex",
      h: "8",
      alignItems: "center",
      gap: "1",
      whiteSpace: "nowrap",
      borderRadius: "full",
      px: "3",
      fontSize: "13px",
      outline: "none",
      _focusVisible: { ring: "outside" },
    },
    on
      ? {
          bg: "wineTint",
          fontWeight: "bold",
          color: "wine",
          shadow: "inset 0 0 0 1.5px var(--l-wine)",
        }
      : { color: "ink2", shadow: "inset 0 0 0 1px var(--l-line)" },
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
        className={css(
          {
            fontWeight: { base: "bold", md: "normal" },
            textUnderlineOffset: "3px",
            overflowWrap: "anywhere",
            _hover: { textDecorationLine: "underline" },
            textDecorationLine: { md: "underline" },
          },
          invalid && { color: "ink2" },
          invitation.guestName === null && {
            fontWeight: "normal",
            color: "ink2",
          },
        )}
      >
        {name}
      </Link>
      {companions && (
        <span className={css({ fontSize: "13px" })}> {companions}</span>
      )}
      {isAddressLabel && (
        <span className={css({ ml: "1", color: "ink2", fontSize: "xs" })}>
          宛名
        </span>
      )}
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
    <div
      className={css({ position: "relative", zIndex: "1", display: "flex" })}
    >
      <Button
        size="sm"
        variant="outline"

        onClick={() => void handleCopy()}
      >
        リンクをコピー
      </Button>
    </div>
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
      className={css(
        {
          position: "relative",
          display: "flex",
          flexDirection: "column",
          gap: "1",
          borderColor: "rule",
          borderBottomWidth: "1px",
          py: "3",
          "&:has(a:focus-visible)": { ring: "outside" },
        },
        selected && { bg: "wineTint" },
      )}
    >
      <div
        className={css({
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: "2.5",
        })}
      >
        <p
          className={css({
            minW: "0",
            "& > a": {
              _after: { content: '""', position: "absolute", inset: "0" },
            },
          })}
        >
          <NameCell invitation={invitation} href={href} />
        </p>
        <Badge variant={attendanceVariants[attendance]}>
          {attendanceLabels[attendance]}
        </Badge>
      </div>
      {(meta.length > 0 ||
        money.mark === "unpaid" ||
        money.mark === "refund") && (
        <div
          className={css({
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "2.5",
          })}
        >
          <span
            className={css({
              color: "ink2",
              fontSize: "xs",
              overflowWrap: "anywhere",
            })}
          >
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
}: {
  eventId: string;
  rows: InvitationItem[];
  fees: FeeSettings;
  hrefOf: (id: string) => string;
  isOrganizer: boolean;
  selectedId: string | null;
  hasMoney: boolean;
  eventStatus: EventStatus;
}) {
  const showParty = fees.afterPartyEnabled;
  const th = css.raw({
    whiteSpace: "nowrap",
    px: "2",
    py: "2",
    fontWeight: "bold",
  });
  const td = css.raw({ px: "2", py: "11px" });
  const num = css.raw({
    px: "2",
    py: "11px",
    textAlign: "right",
    textStyle: "num",
  });
  return (
    <table
      className={css({
        display: { base: "none", md: "table" },
        w: "full",
        borderCollapse: "collapse",
        fontSize: "13px",
      })}
    >
      <caption className={css({ srOnly: true })}>招待の一覧</caption>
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
          <th scope="col" className={css(th)}>
            宛名 / 回答者
          </th>
          {isOrganizer && (
            <th scope="col" className={css(th)}>
              発行
            </th>
          )}
          <th scope="col" className={css(th)}>
            出欠
          </th>
          <th scope="col" className={css(th, { textAlign: "right" })}>
            人数
          </th>
          {isOrganizer && showParty && (
            <th scope="col" className={css(th, { textAlign: "right" })}>
              懇親会
            </th>
          )}
          {hasMoney && (
            <>
              <th scope="col" className={css(th, { textAlign: "right" })}>
                請求
              </th>
              <th scope="col" className={css(th, { textAlign: "right" })}>
                受領
              </th>
            </>
          )}
          <th scope="col" className={css(th)}>
            <span className={css({ srOnly: true })}>印と操作</span>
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
              className={css(
                { borderColor: "rule", borderBottomWidth: "1px" },
                invitation.id === selectedId && { bg: "wineTint" },
              )}
            >
              <td className={css(td)}>
                <NameCell
                  invitation={invitation}
                  href={hrefOf(invitation.id)}
                />
              </td>
              {isOrganizer && (
                <td
                  className={css(td, {
                    color: "ink2",
                    overflowWrap: "anywhere",
                  })}
                >
                  {invitation.inviterDisplayName}
                </td>
              )}
              <td className={css(td)}>
                <Badge variant={attendanceVariants[attendance]}>
                  {attendanceLabels[attendance]}
                </Badge>
              </td>
              <td className={css(num)}>
                {accepted ? 1 + invitation.companionCount : "—"}
              </td>
              {isOrganizer && showParty && (
                <td className={css(num)}>
                  {accepted
                    ? invitation.afterPartyAttendance === "attending"
                      ? 1 + invitation.afterPartyCompanionCount
                      : 0
                    : "—"}
                </td>
              )}
              {hasMoney && (
                <>
                  <td className={css(num)}>
                    {answered ? formatYenNumber(money.billingTotal) : "—"}
                  </td>
                  <td className={css(num)}>{received}</td>
                </>
              )}
              <td className={css(td)}>
                <RowEnd
                  eventId={eventId}
                  invitation={invitation}
                  money={money}
                  isOrganizer={isOrganizer}
                  hasMoney={hasMoney}
                  eventStatus={eventStatus}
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
}: {
  eventId: string;
  invitation: InvitationItem;
  money: InvitationMoney;
  isOrganizer: boolean;
  hasMoney: boolean;
  eventStatus: EventStatus;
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
      <span
        className={css({ display: "flex", alignItems: "center", gap: "3" })}
      >
        <CopyLinkButton invitation={invitation} />
        {!isOrganizer && canInvalidate(invitation, eventStatus) && (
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
    return (
      <span className={css({ color: "ink2", fontSize: "xs" })}>支払い済み</span>
    );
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
      <button
        type="button"
        className={css(linkStyle)}
        onClick={() => setOpen(true)}
      >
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
      <button
        type="button"
        className={css(linkStyle)}
        onClick={() => setOpen(true)}
      >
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
