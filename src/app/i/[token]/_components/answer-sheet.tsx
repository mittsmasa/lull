"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { respondToInvitation } from "@/app/i/[token]/_actions";
import { FieldError, Notice } from "@/components/lull/notice";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import type { AfterPartyAttendance, InvitationStatus } from "@/db/schema";
import { ACTION_UNSENT_MESSAGE, callAction } from "@/lib/call-action";
import { formatYenJa } from "@/lib/format";
import { sessionStorageKeys } from "@/lib/hooks/storage-keys";
import { useSessionStorage } from "@/lib/hooks/use-session-storage";
import { calcBilling } from "@/lib/payment";
import { css } from "@/styled-system/css";
import { dottedTop, inviteLinkStyle } from "./invite-parts";

const MAX_COMPANIONS = 4;

export type AnswerSheetProps = {
  token: string;
  invitation: {
    guestName: string | null;
    guestEmail: string | null;
    status: InvitationStatus;
    afterPartyAttendance: AfterPartyAttendance | null;
    companions: { id: string; name: string; afterPartyAttending: boolean }[];
  };
  event: {
    attendanceFee: number;
    afterPartyEnabled: boolean;
    afterPartyFee: number;
  };
  inviterName: string;
  stripeEnabled: boolean;
  /** 開いたときの出欠（「欠席を伝える」「出席に変更する」から来たとき） */
  initialAttendance: "accepted" | "declined";
  /**
   * 変更後の請求額がこれを下回る変更は受け付けない（サーバー側と同じ下限）。
   * 増額は差額決済で解消できるが、減額は返金対応が要るため主催者へ回す
   */
  changeFloor: number;
  /** 変更前のご請求 */
  currentBillingTotal: number;
  /** 受領済みの額 */
  paidAmount: number;
};

type CompanionEntry = {
  key: string;
  name: string;
  afterPartyAttending: boolean;
  /** 削除した行。送らないが「元に戻す」まで残す */
  removed: boolean;
};

let companionKeyCounter = 0;
function nextCompanionKey() {
  companionKeyCounter += 1;
  return `companion-${companionKeyCounter}`;
}

/**
 * G2 出欠の回答（?answer）。モバイルは全画面、PC は右のパネルで開く。
 * 初回と変更で同じ部品を使い、変更時はメールアドレスを読み取り専用にする
 */
export function AnswerSheet(props: AnswerSheetProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [confirmingClose, setConfirmingClose] = useState(false);
  const dirtyRef = useRef(false);

  const close = () => router.replace(pathname, { scroll: false });
  const requestClose = () => {
    if (dirtyRef.current) setConfirmingClose(true);
    else close();
  };

  const isUpdate = props.invitation.status !== "pending";
  const title = isUpdate ? "回答の変更" : "出欠の回答";

  return (
    <>
      <Sheet open onOpenChange={(open) => !open && requestClose()}>
        <SheetContent variant="guestPanel">
          <div
            className={css({
              position: "sticky",
              top: "0",
              zIndex: "1",
              display: "flex",
              alignItems: "center",
              gap: "2.5",
              borderColor: "rule",
              borderBottomWidth: "1.5px",
              borderStyle: "dotted",
              bg: "paper",
              px: "22px",
              py: "4",
            })}
          >
            <SheetTitle asChild>
              <h2
                className={css({
                  flex: "1",
                  fontWeight: "bold",
                  fontSize: "base",
                  color: "ink",
                })}
              >
                {title}
              </h2>
            </SheetTitle>
            <button
              type="button"
              className={css(inviteLinkStyle)}
              onClick={requestClose}
            >
              閉じる
            </button>
          </div>
          <SheetDescription asChild>
            <p className={css({ srOnly: true })}>
              {isUpdate
                ? "出欠と同伴者、懇親会の参加を変更します"
                : "出欠と同伴者、懇親会の参加を回答します"}
            </p>
          </SheetDescription>
          <AnswerForm
            {...props}
            onDirtyChange={(dirty) => {
              dirtyRef.current = dirty;
            }}
            onDone={close}
          />
        </SheetContent>
      </Sheet>
      <AlertDialog open={confirmingClose} onOpenChange={setConfirmingClose}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>入力内容の破棄</AlertDialogTitle>
            <AlertDialogDescription>
              入力した内容は送られていません。閉じると入力が消えます。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>入力を続ける</AlertDialogCancel>
            <AlertDialogAction onClick={close}>
              破棄して閉じる
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function AnswerForm({
  token,
  invitation,
  event,
  inviterName,
  stripeEnabled,
  initialAttendance,
  changeFloor,
  currentBillingTotal,
  paidAmount,
  onDirtyChange,
  onDone,
}: AnswerSheetProps & {
  onDirtyChange: (dirty: boolean) => void;
  onDone: () => void;
}) {
  const isUpdate = invitation.status !== "pending";
  const formId = useId();
  const fieldId = (name: string) => `${formId}-${name}`;

  const [guestName, setGuestName] = useState(invitation.guestName ?? "");
  const [guestEmail, setGuestEmail] = useState(invitation.guestEmail ?? "");
  const [attendance, setAttendance] = useState(initialAttendance);
  const [companions, setCompanions] = useState<CompanionEntry[]>(() =>
    invitation.companions.map((c) => ({
      key: nextCompanionKey(),
      name: c.name,
      afterPartyAttending: c.afterPartyAttending,
      removed: false,
    })),
  );
  // K8: 本人の懇親会はチェック 1 つ。チェックしなければ「不参加」で送る
  const [selfAfterParty, setSelfAfterParty] = useState(
    invitation.afterPartyAttendance === "attending",
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [seatFull, setSeatFull] = useState(false);
  const [, setJustAnswered] = useSessionStorage(
    sessionStorageKeys.inviteJustAnswered(token),
    "",
  );
  const [isPending, startTransition] = useTransition();

  // 開いたときの値から変わったか（閉じるときの破棄確認に使う）
  const initialSnapshot = useRef<string | null>(null);
  const snapshot = JSON.stringify([
    guestName,
    guestEmail,
    attendance,
    selfAfterParty,
    companions.map((c) => [c.name, c.afterPartyAttending, c.removed]),
  ]);
  if (initialSnapshot.current === null) initialSnapshot.current = snapshot;
  const dirty = snapshot !== initialSnapshot.current;
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  // 送信時のエラーは、最初の欄に移動して直す場所を示す
  useEffect(() => {
    const first = Object.keys(fieldErrors)[0];
    if (first) document.getElementById(`${formId}-${first}`)?.focus();
  }, [fieldErrors, formId]);

  const accepted = attendance === "accepted";
  const active = companions.filter((c) => !c.removed);
  const named = active.filter((c) => c.name.trim());
  const afterPartyOn = accepted && event.afterPartyEnabled;

  // 請求額のライブ表示（サーバーと同じ算出ロジックを共有）
  const billing = calcBilling(
    {
      attendanceFee: event.attendanceFee,
      afterPartyEnabled: event.afterPartyEnabled,
      afterPartyFee: event.afterPartyFee,
    },
    {
      status: attendance,
      companionCount: named.length,
      afterPartyAttendance: afterPartyOn
        ? selfAfterParty
          ? "attending"
          : "declined"
        : null,
      afterPartyCompanionCount: selfAfterParty
        ? named.filter((c) => c.afterPartyAttending).length
        : 0,
    },
  );
  // 減額方向の変更。送信前に止めて理由を出す（サーバー側でも同じ判定で弾く）
  const isReduction = isUpdate && billing.total < changeFloor;
  const showSummary = billing.total > 0 || (isUpdate && changeFloor > 0);

  const updateCompanion = (key: string, patch: Partial<CompanionEntry>) =>
    setCompanions((list) =>
      list.map((c) => (c.key === key ? { ...c, ...patch } : c)),
    );

  const removeCompanion = (entry: CompanionEntry) =>
    setCompanions((list) =>
      // 名前の無い行はそのまま消す。名前のある行は取り消せるよう残す
      entry.name.trim()
        ? list.map((c) => (c.key === entry.key ? { ...c, removed: true } : c))
        : list.filter((c) => c.key !== entry.key),
    );

  const addCompanion = () => {
    if (active.length >= MAX_COMPANIONS) return;
    setCompanions((list) => [
      ...list,
      {
        key: nextCompanionKey(),
        name: "",
        afterPartyAttending: false,
        removed: false,
      },
    ]);
  };

  const submit = () => {
    setFieldErrors({});
    setFormError(null);
    setSeatFull(false);

    startTransition(async () => {
      const outcome = await callAction(() =>
        respondToInvitation(token, {
          guestName,
          guestEmail,
          attendance,
          companions: accepted
            ? named.map((c) => ({
                name: c.name,
                afterPartyAttending: selfAfterParty && c.afterPartyAttending,
              }))
            : [],
          afterPartyAttendance: afterPartyOn
            ? selfAfterParty
              ? "attending"
              : "declined"
            : null,
          // Stripe が使えない環境では当日受付での支払いになる
          paymentMethod:
            billing.total > 0 ? (stripeEnabled ? "prepaid" : "onsite") : null,
        }),
      );
      if (!outcome.sent) {
        setFormError(ACTION_UNSENT_MESSAGE);
        return;
      }
      const { result } = outcome;

      if (result) {
        if (result.code === "seat_full") {
          setSeatFull(true);
          return;
        }
        if (result.fieldErrors) {
          // サーバーのお名前のエラーは英語の既定文なので、送った値で文言を決めて残す
          const { guestName: nameError, ...rest } = result.fieldErrors;
          setFieldErrors(
            nameError
              ? {
                  guestName: guestName.trim()
                    ? "お名前は 100 文字以内で入力してください。"
                    : "お名前を入力してください。",
                  ...rest,
                }
              : rest,
          );
        }
        if (result.error && !result.fieldErrors) setFormError(result.error);
        return;
      }
      toast.success("回答を受け取りました");
      // 初回の出席回答の直後だけ、ホーム画面への追加を一度すすめる（G4）
      if (!isUpdate && accepted) setJustAnswered("1");
      onDirtyChange(false);
      onDone();
    });
  };

  const submitLabel = isPending
    ? "送信中…"
    : isUpdate
      ? "この内容で変更する"
      : accepted
        ? "この内容で回答する"
        : "欠席で回答する";

  return (
    <form
      noValidate
      className={css({
        display: "flex",
        minH: "0",
        flex: "1",
        flexDirection: "column",
      })}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <fieldset
        disabled={isPending}
        className={css({
          display: "flex",
          flexDirection: "column",
          _disabled: { opacity: "0.7" },
        })}
      >
        <div
          className={css({
            display: "flex",
            flexDirection: "column",
            gap: "3",
            px: "22px",
            py: "4",
          })}
        >
          {seatFull && (
            <Notice
              live
              title="満席のため、出席の回答を受け付けられませんでした"
            >
              {isUpdate
                ? `回答の途中で席が埋まりました。入力した内容は残っています。同伴者を減らすか、招待者の${inviterName}さんにご相談ください。`
                : `回答の途中で席が埋まりました。入力した内容は残っています。欠席に切り替えて送るか、招待者の${inviterName}さんにご相談ください。`}
            </Notice>
          )}
          <AttendanceSegment
            value={attendance}
            onChange={(v) => {
              setAttendance(v);
              setSeatFull(false);
            }}
          />
          <div
            className={css({
              display: "flex",
              flexDirection: { base: "column", lg: "row" },
              gap: "3",
              alignItems: { lg: "flex-start" },
            })}
          >
            <div
              className={css({
                display: "flex",
                flex: "1",
                flexDirection: "column",
                gap: "1",
              })}
            >
              <label
                htmlFor={fieldId("guestName")}
                className={css({ fontWeight: "bold", fontSize: "13px" })}
              >
                お名前
                {!isUpdate && (
                  <span
                    className={css({
                      ml: "1",
                      fontWeight: "medium",
                      color: "wine",
                      fontSize: "xs",
                    })}
                  >
                    ※必須
                  </span>
                )}
              </label>
              <Input
                id={fieldId("guestName")}
                size="tall"
                value={guestName}
                maxLength={100}
                autoComplete="name"
                onChange={(e) => setGuestName(e.target.value)}
                aria-invalid={!!fieldErrors.guestName || undefined}
                aria-describedby={
                  fieldErrors.guestName ? fieldId("guestName-err") : undefined
                }
              />
              {fieldErrors.guestName && (
                <FieldError id={fieldId("guestName-err")}>
                  {fieldErrors.guestName}
                </FieldError>
              )}
            </div>
            <div
              className={css({
                display: "flex",
                flex: "1.4",
                flexDirection: "column",
                gap: "1",
              })}
            >
              <label
                htmlFor={fieldId("guestEmail")}
                className={css({ fontWeight: "bold", fontSize: "13px" })}
              >
                メールアドレス
                {!isUpdate && (
                  <span
                    className={css({
                      ml: "1",
                      fontWeight: "medium",
                      color: "wine",
                      fontSize: "xs",
                    })}
                  >
                    ※必須
                  </span>
                )}
              </label>
              <Input
                id={fieldId("guestEmail")}
                type="email"
                size="tall"
                value={guestEmail}
                autoComplete="email"
                readOnly={isUpdate}
                onChange={(e) => setGuestEmail(e.target.value)}
                aria-invalid={!!fieldErrors.guestEmail || undefined}
                aria-describedby={fieldId("guestEmail-help")}
              />
              {fieldErrors.guestEmail ? (
                <FieldError id={fieldId("guestEmail-help")}>
                  {isUpdate
                    ? fieldErrors.guestEmail
                    : "メールアドレスを name@example.com の形で入力してください。"}
                </FieldError>
              ) : (
                <span
                  id={fieldId("guestEmail-help")}
                  className={css({ color: "ink2", fontSize: "xs" })}
                >
                  {isUpdate
                    ? "メールアドレスは変更できません。"
                    : "確認メールを送ります。回答後は変えられません。"}
                </span>
              )}
            </div>
          </div>
        </div>

        {accepted && (
          <section
            aria-labelledby={fieldId("party-title")}
            className={css(dottedTop, {
              display: "flex",
              flexDirection: "column",
              gap: "3",
              px: "22px",
              pt: "4",
              pb: "4",
            })}
          >
            <div
              className={css({
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "3",
              })}
            >
              <h3
                id={fieldId("party-title")}
                className={css({ fontWeight: "bold" })}
              >
                出席する人
              </h3>
              <span className={css({ color: "ink2", fontSize: "xs" })}>
                本人を含めて 5 名まで
              </span>
            </div>
            <div
              className={css({
                display: "flex",
                minH: "46px",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "3",
              })}
            >
              <span className={css({ minW: "0", overflowWrap: "anywhere" })}>
                {guestName.trim() || "あなた"}（本人）
              </span>
              {event.afterPartyEnabled && (
                <AfterPartyCheck
                  id={fieldId("self-after-party")}
                  label="本人の懇親会"
                  checked={selfAfterParty}
                  onChange={setSelfAfterParty}
                />
              )}
            </div>
            {companions.map((c, index) =>
              c.removed ? (
                <div
                  key={c.key}
                  className={css({
                    display: "flex",
                    alignItems: "center",
                    gap: "2.5",
                  })}
                >
                  <div
                    className={css({
                      display: "flex",
                      h: "46px",
                      minW: "0",
                      flex: "1",
                      alignItems: "center",
                      borderRadius: "md",
                      borderWidth: "1.5px",
                      borderColor: "line",
                      borderStyle: "dashed",
                      px: "3",
                      color: "ink2",
                      textDecorationLine: "line-through",
                    })}
                  >
                    <span className={css({ truncate: true })}>{c.name}</span>
                  </div>
                  {active.length < MAX_COMPANIONS && (
                    <button
                      type="button"
                      className={css(inviteLinkStyle)}
                      onClick={() => updateCompanion(c.key, { removed: false })}
                    >
                      元に戻す
                    </button>
                  )}
                </div>
              ) : (
                <div
                  key={c.key}
                  className={css({
                    display: "flex",
                    alignItems: "center",
                    gap: "2.5",
                  })}
                >
                  <div
                    className={css({ display: "flex", minW: "0", flex: "1" })}
                  >
                    <Input
                      size="tall"
                      value={c.name}
                      maxLength={100}
                      placeholder="お名前"
                      aria-label={`同伴者 ${index + 1} のお名前`}
                      onChange={(e) =>
                        updateCompanion(c.key, { name: e.target.value })
                      }
                    />
                  </div>
                  {event.afterPartyEnabled && (
                    <AfterPartyCheck
                      id={fieldId(`${c.key}-after-party`)}
                      label={`${c.name.trim() || `同伴者 ${index + 1}`}の懇親会`}
                      checked={selfAfterParty && c.afterPartyAttending}
                      disabled={!selfAfterParty}
                      onChange={(checked) =>
                        updateCompanion(c.key, { afterPartyAttending: checked })
                      }
                    />
                  )}
                  <button
                    type="button"
                    className={css(inviteLinkStyle)}
                    aria-label={`同伴者 ${index + 1} を削除`}
                    onClick={() => removeCompanion(c)}
                  >
                    削除
                  </button>
                </div>
              ),
            )}
            {active.length < MAX_COMPANIONS && (
              <div
                className={css({
                  display: "flex",
                  alignSelf: { lg: "flex-start" },
                })}
              >
                <Button
                  type="button"
                  variant="outline"
                  size="tall"
                  width="full"
                  onClick={addCompanion}
                >
                  同伴者を追加（あと {MAX_COMPANIONS - active.length} 名）
                </Button>
              </div>
            )}
            {fieldErrors.companions && (
              <FieldError>同伴者のお名前を確かめてください。</FieldError>
            )}
            {event.afterPartyEnabled && (
              <p className={css({ color: "ink2", fontSize: "xs" })}>
                本人が懇親会に出ない場合、同伴者も参加できません。
              </p>
            )}
            {fieldErrors.afterPartyAttendance && (
              <FieldError>{fieldErrors.afterPartyAttendance}</FieldError>
            )}
          </section>
        )}

        {showSummary && (
          <BillingSummary
            isUpdate={isUpdate}
            billing={billing}
            currentBillingTotal={currentBillingTotal}
            paidAmount={paidAmount}
            isReduction={isReduction}
            stripeEnabled={stripeEnabled}
          />
        )}
      </fieldset>

      <div
        className={css({
          mt: "auto",
          display: "flex",
          flexDirection: "column",
          gap: "3",
          px: "22px",
          pt: "4",
          pb: "max(1.75rem, env(safe-area-inset-bottom))",
        })}
      >
        {isReduction && (
          <Notice title="ご請求額が減る変更は、この画面では承れません">
            招待者・主催者へお問い合わせいただくか、当日受付でご相談ください。
          </Notice>
        )}
        {fieldErrors.paymentMethod && (
          <Notice live title="お支払いの方法を受け付けられませんでした">
            {fieldErrors.paymentMethod}
          </Notice>
        )}
        {formError && (
          <Notice live title="回答を送れませんでした">
            {formError}
          </Notice>
        )}
        {seatFull && !isUpdate ? (
          <Button
            type="button"
            size="tall"
            width="full"
            onClick={() => {
              setAttendance("declined");
              setSeatFull(false);
            }}
          >
            欠席に切り替える
          </Button>
        ) : (
          <Button
            type="submit"
            size="tall"
            width="full"
            disabled={isPending || isReduction}
          >
            {submitLabel}
          </Button>
        )}
      </div>
    </form>
  );
}

/** 出席 / 欠席の切り替え（.lv-seg）。中身はラジオボタン */
function AttendanceSegment({
  value,
  onChange,
}: {
  value: "accepted" | "declined";
  onChange: (value: "accepted" | "declined") => void;
}) {
  const name = useId();
  const options = [
    { value: "accepted", label: "出席" },
    { value: "declined", label: "欠席" },
  ] as const;
  return (
    <fieldset
      className={css({
        display: "grid",
        gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
        overflow: "hidden",
        borderRadius: "md",
        shadow: "inset 0 0 0 1.5px var(--l-wine)",
      })}
    >
      <legend className={css({ srOnly: true })}>出欠</legend>
      {options.map((o) => (
        <label
          key={o.value}
          className={css({
            display: "flex",
            minH: "46px",
            cursor: "pointer",
            alignItems: "center",
            justifyContent: "center",
            fontWeight: "bold",
            color: "wine",
            _hasChecked: { bg: "wine", color: "ticket" },
            _hasFocusVisible: { ring: "inside" },
          })}
        >
          <input
            type="radio"
            name={name}
            value={o.value}
            checked={value === o.value}
            onChange={() => onChange(o.value)}
            className={css({ srOnly: true })}
          />
          {o.label}
        </label>
      ))}
    </fieldset>
  );
}

function AfterPartyCheck({
  id,
  label,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  /** 読み上げ用の名前（「本人の懇親会」など） */
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <span
      className={css({
        display: "flex",
        flexShrink: "0",
        alignItems: "center",
        gap: "1.5",
      })}
    >
      <Checkbox
        id={id}
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(v) => onChange(v === true)}
        size="sm"
      />
      <label
        htmlFor={id}
        className={css({ color: "ink2", fontSize: "xs" })}
        aria-hidden="true"
      >
        懇親会
      </label>
    </span>
  );
}

function BillingSummary({
  isUpdate,
  billing,
  currentBillingTotal,
  paidAmount,
  isReduction,
  stripeEnabled,
}: {
  isUpdate: boolean;
  billing: ReturnType<typeof calcBilling>;
  currentBillingTotal: number;
  paidAmount: number;
  isReduction: boolean;
  stripeEnabled: boolean;
}) {
  const toPay = billing.total - paidAmount;
  const line = css.raw({
    display: "flex",
    justifyContent: "space-between",
    gap: "3",
    fontSize: "13px",
    color: "ink2",
  });
  return (
    <section
      aria-label="ご請求"
      aria-live="polite"
      className={css({
        display: "flex",
        flexDirection: "column",
        gap: "1",
        bg: "ticket",
        px: "22px",
        py: "3.5",
      })}
    >
      {billing.attendanceSubtotal > 0 && (
        <div className={css(line)}>
          <span>
            参加費 {formatYenJa(billing.attendanceFee)} ×{" "}
            {billing.attendeeCount} 名
          </span>
          <span className={css({ textStyle: "num" })}>
            {formatYenJa(billing.attendanceSubtotal)}
          </span>
        </div>
      )}
      {billing.afterPartySubtotal > 0 && (
        <div className={css(line)}>
          <span>
            懇親会 {formatYenJa(billing.afterPartyFee)} ×{" "}
            {billing.afterPartyCount} 名
          </span>
          <span className={css({ textStyle: "num" })}>
            {formatYenJa(billing.afterPartySubtotal)}
          </span>
        </div>
      )}
      <div
        className={css({
          display: "flex",
          alignItems: "baseline",
          justifyContent: "space-between",
          gap: "3",
        })}
      >
        <span className={css({ fontWeight: "bold" })}>
          {isUpdate ? "変更後のご請求" : "ご請求"}
        </span>
        <span
          className={css({
            fontWeight: "bold",
            textStyle: "num",
            fontSize: "lg",
          })}
        >
          {formatYenJa(billing.total)}
        </span>
      </div>
      {isUpdate && isReduction && (
        <div
          className={css({
            display: "flex",
            justifyContent: "space-between",
            gap: "3",
            color: "ink2",
            fontSize: "xs",
          })}
        >
          <span>変更前のご請求 / 受領済み</span>
          <span className={css({ textStyle: "num" })}>
            {formatYenJa(currentBillingTotal)} / {formatYenJa(paidAmount)}
          </span>
        </div>
      )}
      {isUpdate && !isReduction && paidAmount > 0 && (
        <>
          <div className={css(line)}>
            <span>受領済み</span>
            <span className={css({ textStyle: "num" })}>
              {formatYenJa(paidAmount)}
            </span>
          </div>
          {toPay > 0 && (
            <div
              className={css({
                display: "flex",
                alignItems: "baseline",
                justifyContent: "space-between",
                gap: "3",
                color: "wine",
              })}
            >
              <span className={css({ fontWeight: "bold" })}>
                変更後に支払う額
              </span>
              <span
                className={css({
                  fontWeight: "bold",
                  textStyle: "num",
                  fontSize: "lg",
                })}
              >
                {formatYenJa(toPay)}
              </span>
            </div>
          )}
        </>
      )}
      {billing.total > 0 && !isReduction && (
        <span className={css({ color: "ink2", fontSize: "xs" })}>
          {stripeEnabled
            ? "回答のあと、この招待状からカードで支払えます。"
            : "会費は当日、受付でお支払いください。"}
        </span>
      )}
    </section>
  );
}
