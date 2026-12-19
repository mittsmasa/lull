"use client";

import { useEffect, useRef } from "react";
import { VenueLink } from "@/app/_components/venue-link";
import { FieldError, Notice } from "@/components/lull/notice";
import { Ticket, TicketCut } from "@/components/lull/ticket";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatMonthDayDot, formatTime } from "@/lib/format";
import { JoinOver, JoinTicketField } from "./join-parts";

export type JoinFormStatus = "idle" | "joining" | "redirecting" | "failed";

export type JoinFormEvent = {
  startDatetime: string;
  openDatetime: string | null;
  venue: string;
  address: string | null;
};

export type JoinFormViewProps = {
  /** 未ログインは Google で参加、ログイン済みはその場で参加 */
  signedIn: boolean;
  event: JoinFormEvent;
  /** ログイン中のメールアドレス */
  email?: string;
  displayName: string;
  onDisplayNameChange: (value: string) => void;
  onSubmit: () => void;
  status: JoinFormStatus;
  /** 表示名の入力エラー */
  nameError?: string;
  /** 参加に失敗した理由（status が failed のとき） */
  failure?: string;
};

const NAME_ERROR_ID = "displayName-error";
const REDIRECTING_LABEL = "Google に移動しています…";
const NAME_HELP_ID = "displayName-help";

/**
 * P1 の参加フォーム（見た目だけ）。状態は呼び出し側（JoinForm）が持つ。
 * - 未ログイン: 半券（日時・会場）＋表示名＋「Google で参加する」（P1-signedout）
 * - ログイン済み: パネル＋表示名＋「参加する」（P1-states）
 * - 参加中は「参加しています…」、Google へ移る間は「Google に移動しています…」
 * - 失敗したら理由とやり直しのボタン。表示名は残す
 */
export function JoinFormView({
  signedIn,
  event,
  email,
  displayName,
  onDisplayNameChange,
  onSubmit,
  status,
  nameError,
  failure,
}: JoinFormViewProps) {
  const joining = status === "joining";
  const busy = joining || status === "redirecting";
  const inputRef = useRef<HTMLInputElement>(null);
  // 表示名のエラーが出たら入力欄へ移す（原因の場所で直せるように）
  useEffect(() => {
    if (nameError) inputRef.current?.focus();
  }, [nameError]);
  const field = (
    <div className="flex flex-col gap-1">
      <label htmlFor="displayName" className="font-bold text-[13px]">
        表示名
        <span className="ml-1 font-medium text-wine text-xs">※必須</span>
      </label>
      <Input
        ref={inputRef}
        id="displayName"
        type="text"
        value={displayName}
        onChange={(e) => onDisplayNameChange(e.target.value)}
        maxLength={50}
        autoComplete="nickname"
        readOnly={busy}
        aria-invalid={nameError ? true : undefined}
        aria-describedby={
          [nameError && NAME_ERROR_ID, !signedIn && NAME_HELP_ID]
            .filter(Boolean)
            .join(" ") || undefined
        }
        className="h-[46px]"
      />
      {nameError && <FieldError id={NAME_ERROR_ID}>{nameError}</FieldError>}
      {!signedIn && (
        <p id={NAME_HELP_ID} className="text-ink2 text-xs">
          プログラムと招待状に出る名前です。1〜50 文字。あとから変えられます。
        </p>
      )}
    </div>
  );

  const label = joining
    ? "参加しています…"
    : status === "redirecting"
      ? REDIRECTING_LABEL
      : status === "failed"
        ? "もう一度参加する"
        : signedIn
          ? "参加する"
          : "Google で参加する";

  const button = (
    <Button
      type="submit"
      size="tall"
      className="w-full"
      disabled={busy}
      aria-busy={busy || undefined}
    >
      {label}
    </Button>
  );

  const failureNotice = status === "failed" && failure && (
    <Notice title="参加できませんでした" live>
      {failure}
    </Notice>
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!busy) onSubmit();
  };

  if (signedIn) {
    return (
      <JoinOver width="panel">
        <form
          noValidate
          onSubmit={handleSubmit}
          className="flex flex-col gap-3 rounded-lg bg-ticket p-[18px] shadow-[0_2px_0_rgba(43,34,32,0.12)] lg:p-[22px]"
        >
          {field}
          {failureNotice}
          {button}
          {email && (
            <p className="text-ink2 text-xs [overflow-wrap:anywhere]">
              {email} としてログイン中
            </p>
          )}
        </form>
        <JoinStatusAnnouncer status={status} />
      </JoinOver>
    );
  }

  return (
    <JoinOver width="ticket">
      <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
        <Ticket raised>
          <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 px-4 py-3.5 lg:grid-cols-3">
            <JoinTicketField label="Date">
              <span className="font-num text-sm">
                {formatMonthDayDot(event.startDatetime)}
              </span>
            </JoinTicketField>
            <JoinTicketField
              label={event.openDatetime ? "Open / Start" : "Start"}
            >
              <span className="font-num text-sm">
                {event.openDatetime && `${formatTime(event.openDatetime)} / `}
                {formatTime(event.startDatetime)}
              </span>
            </JoinTicketField>
            <JoinTicketField label="Place" className="col-span-2 lg:col-span-1">
              <span className="text-[13px] [overflow-wrap:anywhere]">
                {event.venue}
              </span>
              {event.address && (
                <span className="text-ink2 text-xs [overflow-wrap:anywhere]">
                  {event.address}
                </span>
              )}
              <VenueLink
                venue={event.venue}
                address={event.address}
                variant="inline"
              />
            </JoinTicketField>
          </div>
          <TicketCut />
          <div className="px-4 py-3.5 lg:px-[18px] lg:py-4">{field}</div>
        </Ticket>
        {failureNotice}
        {button}
        <p className="text-ink2 text-xs">
          参加すると、プログラムの編集と、自分のゲストへの招待ができます。
        </p>
      </form>
      <JoinStatusAnnouncer status={status} />
    </JoinOver>
  );
}

/** 参加中、移動中であることを読み上げる（ボタンの文言の変化は読み上げられないことがあるため） */
function JoinStatusAnnouncer({ status }: { status: JoinFormStatus }) {
  return (
    <p role="status" className="sr-only">
      {status === "joining"
        ? "参加しています…"
        : status === "redirecting"
          ? REDIRECTING_LABEL
          : ""}
    </p>
  );
}
