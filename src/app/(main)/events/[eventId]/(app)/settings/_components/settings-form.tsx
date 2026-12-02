"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { describedBy, FormField } from "@/app/(main)/_components/form-field";
import {
  type UpdateEventFieldErrors,
  updateEvent,
} from "@/app/(main)/events/_actions";
import { Notice } from "@/components/lull/notice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useUnsavedChangesGuard } from "@/hooks/use-unsaved-changes-guard";
import { STRIPE_MIN_AMOUNT_JPY } from "@/lib/payment";
import { cn } from "@/lib/utils";
import {
  type SettingsEvent,
  SettingsHeading,
  SettingsTopBar,
  settingsEyebrow,
} from "./settings-parts";

type SaveState =
  | { kind: "idle" }
  | { kind: "saved" }
  | { kind: "invalid"; message: string; fieldErrors: UpdateEventFieldErrors };

/**
 * M4 設定（編集できる段階: 下書き・公開中）。基本情報・料金・懇親会・支払いの案内を
 * 1 ページに並べ、まとめて保存する。保存しても同じ画面に留まり「保存しました」を出す。
 *
 * 送信は onSubmit で行う（form action にすると React が送信後に入力を初期値へ戻し、
 * エラーのときに入力が消えるため）。
 */
export function SettingsForm({
  event,
  stripeEnabled,
  footer,
}: {
  event: SettingsEvent;
  /** オンライン決済が有効なら料金に最低金額の注記を出す */
  stripeEnabled: boolean;
  /** フォームの下に置くもの（削除の置き場） */
  footer?: React.ReactNode;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const id = useId();
  const formId = `${id}-form`;
  const ids = {
    name: `${id}-name`,
    date: `${id}-date`,
    startTime: `${id}-start`,
    openTime: `${id}-open`,
    venue: `${id}-venue`,
    address: `${id}-address`,
    totalSeats: `${id}-seats`,
    attendanceFee: `${id}-fee`,
    afterPartyEnabled: `${id}-party`,
    afterPartyFee: `${id}-party-fee`,
    afterPartyStartTime: `${id}-party-start`,
    afterPartyVenue: `${id}-party-venue`,
    paymentNote: `${id}-note`,
  };

  const [afterParty, setAfterParty] = useState(event.afterPartyEnabled);
  const [dirty, setDirty] = useState(false);
  const [state, setState] = useState<SaveState>({ kind: "idle" });
  const [isPending, startTransition] = useTransition();
  useUnsavedChangesGuard(dirty);

  const errors: UpdateEventFieldErrors =
    state.kind === "invalid" ? state.fieldErrors : {};

  // 保存に失敗したら最初のエラーの欄へ移る
  useEffect(() => {
    if (state.kind !== "invalid") return;
    formRef.current
      ?.querySelector<HTMLElement>("[aria-invalid='true']")
      ?.focus();
  }, [state]);

  const markDirty = () => {
    setDirty(true);
    if (state.kind === "saved") setState({ kind: "idle" });
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    // 空欄 = 無制限。サーバーの表現（0）に変える
    const seats = String(formData.get("totalSeats") ?? "").trim();
    formData.set("totalSeats", seats === "" ? "0" : seats);
    startTransition(async () => {
      const result = await updateEvent(event.id, null, formData);
      if (result && "event" in result) {
        setDirty(false);
        setState({ kind: "saved" });
        router.refresh();
        return;
      }
      setState({
        kind: "invalid",
        message: result?.error ?? "保存できませんでした",
        fieldErrors: result?.fieldErrors ?? {},
      });
    });
  };

  const saveLabel = isPending ? "保存しています…" : "保存する";
  const formError =
    state.kind === "invalid" && Object.keys(state.fieldErrors).length === 0
      ? state.message
      : undefined;
  const feeHint = stripeEnabled
    ? `0 円で無料。有料なら ${STRIPE_MIN_AMOUNT_JPY} 円以上。`
    : "0 円で無料。";

  const time = (v: string | null | undefined) => v?.split("T")[1] ?? "";

  return (
    <>
      <SettingsTopBar
        eventId={event.id}
        action={
          <Button
            type="submit"
            form={formId}
            size="sm"
            disabled={isPending}
            aria-busy={isPending}
          >
            {isPending ? "保存中" : "保存"}
          </Button>
        }
      />
      <form
        id={formId}
        ref={formRef}
        onSubmit={handleSubmit}
        onChange={markDirty}
        className="flex flex-col gap-3 pb-10 md:max-w-[860px] md:gap-[18px] md:px-8 md:py-6"
      >
        <SettingsHeading>
          <div className="flex items-center gap-3.5">
            <SaveStatus saved={state.kind === "saved"} />
            <Button type="submit" disabled={isPending} aria-busy={isPending}>
              {saveLabel}
            </Button>
          </div>
        </SettingsHeading>
        <div className="px-[18px] md:hidden">
          <SaveStatus saved={state.kind === "saved"} />
        </div>

        {formError && (
          <div className="px-[18px] md:px-0">
            <Notice title="保存できませんでした" live>
              {formError}
            </Notice>
          </div>
        )}

        <Section title="Basics">
          <FormField
            id={ids.name}
            label="発表会の名前"
            required
            error={errors.name}
          >
            <Input
              id={ids.name}
              name="name"
              required
              maxLength={100}
              defaultValue={event.name}
              aria-invalid={errors.name ? true : undefined}
              aria-describedby={describedBy(ids.name, { error: errors.name })}
            />
          </FormField>
          <div className="grid grid-cols-2 items-start gap-3 md:grid-cols-[2fr_1fr_1fr] md:gap-4">
            <div className="col-span-2 md:col-span-1">
              <FormField
                id={ids.date}
                label="開催日"
                required
                error={errors.date}
              >
                <Input
                  id={ids.date}
                  type="date"
                  name="date"
                  required
                  defaultValue={event.startDatetime.split("T")[0]}
                  className="font-num"
                  aria-invalid={errors.date ? true : undefined}
                  aria-describedby={describedBy(ids.date, {
                    error: errors.date,
                  })}
                />
              </FormField>
            </div>
            <FormField
              id={ids.startTime}
              label="開演"
              required
              error={errors.startTime}
            >
              <Input
                id={ids.startTime}
                type="time"
                name="startTime"
                required
                defaultValue={time(event.startDatetime)}
                className="font-num"
                aria-invalid={errors.startTime ? true : undefined}
                aria-describedby={describedBy(ids.startTime, {
                  error: errors.startTime,
                })}
              />
            </FormField>
            <FormField id={ids.openTime} label="開場" error={errors.openTime}>
              <Input
                id={ids.openTime}
                type="time"
                name="openTime"
                defaultValue={time(event.openDatetime)}
                className="font-num"
                aria-invalid={errors.openTime ? true : undefined}
                aria-describedby={describedBy(ids.openTime, {
                  error: errors.openTime,
                })}
              />
            </FormField>
          </div>
          <FormField id={ids.venue} label="会場" required error={errors.venue}>
            <Input
              id={ids.venue}
              name="venue"
              required
              maxLength={200}
              defaultValue={event.venue}
              aria-invalid={errors.venue ? true : undefined}
              aria-describedby={describedBy(ids.venue, { error: errors.venue })}
            />
          </FormField>
          <FormField
            id={ids.address}
            label="住所"
            hint="地図のリンクに使います。"
            error={errors.address}
          >
            <Input
              id={ids.address}
              name="address"
              maxLength={300}
              defaultValue={event.address ?? ""}
              aria-invalid={errors.address ? true : undefined}
              aria-describedby={describedBy(ids.address, {
                hint: true,
                error: errors.address,
              })}
            />
          </FormField>
          <div className="md:w-80">
            <FormField
              id={ids.totalSeats}
              label="座席数"
              hint="空欄なら無制限。本人と同伴者を 1 人 1 席で数えます。"
              error={errors.totalSeats}
            >
              <Input
                id={ids.totalSeats}
                name="totalSeats"
                type="number"
                inputMode="numeric"
                min={0}
                max={9999}
                defaultValue={event.totalSeats === 0 ? "" : event.totalSeats}
                className="font-num"
                aria-invalid={errors.totalSeats ? true : undefined}
                aria-describedby={describedBy(ids.totalSeats, {
                  hint: true,
                  error: errors.totalSeats,
                })}
              />
            </FormField>
          </div>
        </Section>

        <Section title="Fees">
          <div className="md:w-80">
            <FormField
              id={ids.attendanceFee}
              label="参加費（1 人あたり・円）"
              hint={feeHint}
              error={errors.attendanceFee}
            >
              <Input
                id={ids.attendanceFee}
                name="attendanceFee"
                type="number"
                inputMode="numeric"
                min={0}
                max={1000000}
                defaultValue={event.attendanceFee}
                className="font-num"
                aria-invalid={errors.attendanceFee ? true : undefined}
                aria-describedby={describedBy(ids.attendanceFee, {
                  hint: true,
                  error: errors.attendanceFee,
                })}
              />
            </FormField>
          </div>
        </Section>

        <Section
          title="After party"
          aside={
            <>
              {/* Switch はオフのとき値を送らないため、設定対象であることを併送する */}
              <input type="hidden" name="afterPartyEnabledPresent" value="1" />
              <Label htmlFor={ids.afterPartyEnabled} className="sr-only">
                懇親会を開く
              </Label>
              <Switch
                id={ids.afterPartyEnabled}
                name="afterPartyEnabled"
                checked={afterParty}
                onCheckedChange={(next) => {
                  setAfterParty(next);
                  markDirty();
                }}
              />
            </>
          }
        >
          {afterParty ? (
            <>
              <div className="md:w-80">
                <FormField
                  id={ids.afterPartyFee}
                  label="会費（1 人あたり・円）"
                  hint={feeHint}
                  error={errors.afterPartyFee}
                >
                  <Input
                    id={ids.afterPartyFee}
                    name="afterPartyFee"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={1000000}
                    defaultValue={event.afterPartyFee}
                    className="font-num"
                    aria-invalid={errors.afterPartyFee ? true : undefined}
                    aria-describedby={describedBy(ids.afterPartyFee, {
                      hint: true,
                      error: errors.afterPartyFee,
                    })}
                  />
                </FormField>
              </div>
              <div className="grid grid-cols-[1fr_2fr] items-start gap-3 md:max-w-[560px]">
                <FormField
                  id={ids.afterPartyStartTime}
                  label="開始"
                  error={errors.afterPartyStartTime}
                >
                  <Input
                    id={ids.afterPartyStartTime}
                    type="time"
                    name="afterPartyStartTime"
                    defaultValue={event.afterPartyStartTime ?? ""}
                    className="font-num"
                    aria-invalid={errors.afterPartyStartTime ? true : undefined}
                  />
                </FormField>
                <FormField
                  id={ids.afterPartyVenue}
                  label="会場"
                  error={errors.afterPartyVenue}
                >
                  <Input
                    id={ids.afterPartyVenue}
                    name="afterPartyVenue"
                    maxLength={200}
                    defaultValue={event.afterPartyVenue ?? ""}
                    aria-invalid={errors.afterPartyVenue ? true : undefined}
                  />
                </FormField>
              </div>
            </>
          ) : (
            <p className="text-[13px] text-ink2">
              懇親会は開きません。開くなら右のスイッチをオンにしてください。
            </p>
          )}
        </Section>

        <Section title="Payment note">
          <FormField
            id={ids.paymentNote}
            label="支払いの案内"
            hint="招待状のお支払い欄に出します。振込先やキャンセルの扱いなど。"
            error={errors.paymentNote}
          >
            <Textarea
              id={ids.paymentNote}
              name="paymentNote"
              maxLength={500}
              rows={3}
              defaultValue={event.paymentNote ?? ""}
              aria-invalid={errors.paymentNote ? true : undefined}
              aria-describedby={describedBy(ids.paymentNote, {
                hint: true,
                error: errors.paymentNote,
              })}
            />
          </FormField>
        </Section>

        <div className="hidden justify-end md:flex">
          <Button type="submit" disabled={isPending} aria-busy={isPending}>
            {saveLabel}
          </Button>
        </div>
      </form>
      {footer && (
        <div className="px-[18px] pb-10 md:max-w-[860px] md:px-8">{footer}</div>
      )}
    </>
  );
}

function Section({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section
      className={cn(
        "flex flex-col gap-2.5 border-rule border-t px-[18px] pt-3.5 first-of-type:border-t-0",
        "md:gap-3 md:rounded-[10px] md:border-t-0 md:bg-paper md:p-4",
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className={settingsEyebrow}>{title}</h2>
        {aside && <div className="flex items-center">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

function SaveStatus({ saved }: { saved: boolean }) {
  return (
    <p role="status" className="text-[13px] text-ink2">
      {saved ? "保存しました" : ""}
    </p>
  );
}
