"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { FormField } from "@/app/(main)/_components/form-field";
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
import { callAction } from "@/lib/call-action";
import { STRIPE_MIN_AMOUNT_JPY } from "@/lib/payment";
import { css } from "@/styled-system/css";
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
    startTransition(async () => {
      const outcome = await callAction(() =>
        updateEvent(event.id, null, formData),
      );
      if (!outcome.sent) {
        // 通信が切れても入力は残し、そのまま保存し直せるようにする
        setState({
          kind: "invalid",
          message:
            "通信できませんでした。電波のよい場所で、もう一度保存してください。",
          fieldErrors: {},
        });
        return;
      }
      const { result } = outcome;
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
        aria-label="発表会の設定"
        onSubmit={handleSubmit}
        onChange={markDirty}
        className={css({
          display: "flex",
          flexDirection: "column",
          gap: { base: "3", md: "18px" },
          pb: "10",
          maxW: { md: "860px" },
          px: { md: "8" },
          py: { md: "6" },
        })}
      >
        <SettingsHeading>
          <div
            className={css({
              display: "flex",
              alignItems: "center",
              gap: "3.5",
            })}
          >
            <SaveStatus saved={state.kind === "saved"} />
            <Button type="submit" disabled={isPending} aria-busy={isPending}>
              {saveLabel}
            </Button>
          </div>
        </SettingsHeading>
        <div className={css({ px: "18px", display: { md: "none" } })}>
          <SaveStatus saved={state.kind === "saved"} />
        </div>

        {formError && (
          <div className={css({ px: { base: "18px", md: "0" } })}>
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
              name="name"
              required
              maxLength={100}
              defaultValue={event.name}
            />
          </FormField>
          <div
            className={css({
              display: "grid",
              gridTemplateColumns: {
                base: "repeat(2, minmax(0, 1fr))",
                md: "2fr 1fr 1fr",
              },
              alignItems: "flex-start",
              gap: { base: "3", md: "4" },
            })}
          >
            <div
              className={css({
                gridColumn: { base: "span 2 / span 2", md: "span 1 / span 1" },
              })}
            >
              <FormField
                id={ids.date}
                label="開催日"
                required
                error={errors.date}
              >
                <Input
                  type="date"
                  name="date"
                  required
                  defaultValue={event.startDatetime.split("T")[0]}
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
                type="time"
                name="startTime"
                required
                defaultValue={time(event.startDatetime)}
              />
            </FormField>
            <FormField id={ids.openTime} label="開場" error={errors.openTime}>
              <Input
                type="time"
                name="openTime"
                defaultValue={time(event.openDatetime)}
              />
            </FormField>
          </div>
          <FormField id={ids.venue} label="会場" required error={errors.venue}>
            <Input
              name="venue"
              required
              maxLength={200}
              defaultValue={event.venue}
            />
          </FormField>
          <FormField
            id={ids.address}
            label="住所"
            hint="地図のリンクに使います。"
            error={errors.address}
          >
            <Input
              name="address"
              maxLength={300}
              defaultValue={event.address ?? ""}
            />
          </FormField>
          <div className={css({ w: { md: "80" } })}>
            <FormField
              id={ids.totalSeats}
              label="座席数"
              hint="空欄なら無制限。本人と同伴者を 1 人 1 席で数えます。"
              error={errors.totalSeats}
            >
              <Input
                name="totalSeats"
                type="number"
                inputMode="numeric"
                min={1}
                max={9999}
                defaultValue={event.totalSeats ?? ""}
              />
            </FormField>
          </div>
        </Section>

        <Section title="Fees">
          <div className={css({ w: { md: "80" } })}>
            <FormField
              id={ids.attendanceFee}
              label="参加費（1 人あたり・円）"
              hint={feeHint}
              error={errors.attendanceFee}
            >
              <Input
                name="attendanceFee"
                type="number"
                inputMode="numeric"
                min={0}
                max={1000000}
                defaultValue={event.attendanceFee}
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
              <Label htmlFor={ids.afterPartyEnabled} variant="hidden">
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
              <div className={css({ w: { md: "80" } })}>
                <FormField
                  id={ids.afterPartyFee}
                  label="会費（1 人あたり・円）"
                  hint={feeHint}
                  error={errors.afterPartyFee}
                >
                  <Input
                    name="afterPartyFee"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={1000000}
                    defaultValue={event.afterPartyFee}
                  />
                </FormField>
              </div>
              <div
                className={css({
                  display: "grid",
                  gridTemplateColumns: "1fr 2fr",
                  alignItems: "flex-start",
                  gap: "3",
                  maxW: { md: "560px" },
                })}
              >
                <FormField
                  id={ids.afterPartyStartTime}
                  label="開始"
                  error={errors.afterPartyStartTime}
                >
                  <Input
                    type="time"
                    name="afterPartyStartTime"
                    defaultValue={event.afterPartyStartTime ?? ""}
                  />
                </FormField>
                <FormField
                  id={ids.afterPartyVenue}
                  label="会場"
                  error={errors.afterPartyVenue}
                >
                  <Input
                    name="afterPartyVenue"
                    maxLength={200}
                    defaultValue={event.afterPartyVenue ?? ""}
                  />
                </FormField>
              </div>
            </>
          ) : (
            <p className={css({ fontSize: "13px", color: "ink2" })}>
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
              name="paymentNote"
              maxLength={500}
              rows={3}
              defaultValue={event.paymentNote ?? ""}
            />
          </FormField>
        </Section>

        <div
          className={css({
            display: { base: "none", md: "flex" },
            justifyContent: "flex-end",
          })}
        >
          <Button type="submit" disabled={isPending} aria-busy={isPending}>
            {saveLabel}
          </Button>
        </div>
      </form>
      {footer && (
        <div
          className={css({
            px: { base: "18px", md: "8" },
            pb: "10",
            maxW: { md: "860px" },
          })}
        >
          {footer}
        </div>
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
      className={css(
        {
          display: "flex",
          flexDirection: "column",
          gap: { base: "2.5" },
          borderColor: "rule",
          borderTopWidth: { base: "1px" },
          px: "18px",
          pt: "3.5",
          _firstOfType: { borderTopWidth: "0" },
        },
        {
          gap: { md: "3" },
          borderRadius: { md: "10px" },
          borderTopWidth: { md: "0" },
          bg: { md: "paper" },
          p: { md: "4" },
        },
      )}
    >
      <div
        className={css({
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "3",
        })}
      >
        <h2 className={css(settingsEyebrow)}>{title}</h2>
        {aside && (
          <div className={css({ display: "flex", alignItems: "center" })}>
            {aside}
          </div>
        )}
      </div>
      {children}
    </section>
  );
}

function SaveStatus({ saved }: { saved: boolean }) {
  return (
    <p role="status" className={css({ fontSize: "13px", color: "ink2" })}>
      {saved ? "保存しました" : ""}
    </p>
  );
}
