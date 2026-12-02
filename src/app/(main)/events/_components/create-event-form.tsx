"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useId, useRef } from "react";
import { toast } from "sonner";
import { describedBy, FormField } from "@/app/(main)/_components/form-field";
import {
  type CreateEventState,
  createEvent,
} from "@/app/(main)/events/_actions";
import { Notice } from "@/components/lull/notice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const eyebrow = "font-cond text-[15px] text-wine tracking-[0.04em]";

/**
 * M2 イベント作成。聞くのは「いつ、どこで、何席」だけ。
 * 座席数は空欄なら無制限（サーバーへは 0 を送る）。作成したらそのイベントのホームへ移る。
 */
export function CreateEventForm() {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const id = useId();
  const ids = {
    name: `${id}-name`,
    date: `${id}-date`,
    startTime: `${id}-start`,
    openTime: `${id}-open`,
    venue: `${id}-venue`,
    address: `${id}-address`,
    totalSeats: `${id}-seats`,
  };

  const [state, formAction, isPending] = useActionState<
    CreateEventState,
    FormData
  >(async (prev, formData) => {
    // 空欄 = 無制限。サーバーの表現（0）に変える
    const seats = String(formData.get("totalSeats") ?? "").trim();
    formData.set("totalSeats", seats === "" ? "0" : seats);
    const result = await createEvent(prev, formData);
    if (result && "event" in result) {
      toast.success("発表会を作りました");
      router.push(`/events/${result.event.id}`);
    }
    return result;
  }, null);

  const fields = state && "fields" in state ? state.fields : undefined;
  const errors = (state && "fieldErrors" in state && state.fieldErrors) || {};
  const formError =
    state && "error" in state && !state.fieldErrors ? state.error : undefined;

  // 送信後に最初のエラーの欄へ移る
  useEffect(() => {
    if (!state || !("fieldErrors" in state) || !state.fieldErrors) return;
    const first = formRef.current?.querySelector<HTMLElement>(
      "[aria-invalid='true']",
    );
    first?.focus();
  }, [state]);

  // 座席数は 0 を「空欄（無制限）」として戻す
  const seatsDefault =
    fields?.totalSeats === "0" ? "" : (fields?.totalSeats ?? "");

  return (
    <form
      ref={formRef}
      action={formAction}
      className="flex min-h-dvh flex-col md:min-h-0"
    >
      {/* モバイルの上部バー */}
      <header className="grid min-h-14 grid-cols-[72px_1fr_72px] items-center gap-2.5 px-[18px] py-3.5 md:hidden">
        <Link
          href="/events"
          className="whitespace-nowrap text-[13px] text-ink underline underline-offset-[3px]"
        >
          キャンセル
        </Link>
        <h1 className="text-center font-bold text-[15px]">発表会を作る</h1>
      </header>

      <div className="flex flex-col gap-3.5 px-[18px] md:mx-auto md:w-full md:max-w-[640px] md:gap-4 md:px-0 md:pt-10">
        <div className="flex items-end justify-between gap-4">
          <div className="flex flex-col gap-1">
            <span className={eyebrow}>New event</span>
            <h1 className="hidden font-bold text-[22px] leading-snug md:block">
              発表会を作る
            </h1>
          </div>
          <Link
            href="/events"
            className="hidden text-[13px] text-ink underline underline-offset-[3px] md:inline"
          >
            キャンセル
          </Link>
        </div>

        {formError && <Notice title={formError} live />}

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
            defaultValue={fields?.name}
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
                defaultValue={fields?.date}
                className="font-num"
                aria-invalid={errors.date ? true : undefined}
                aria-describedby={describedBy(ids.date, { error: errors.date })}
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
              defaultValue={fields?.startTime}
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
              defaultValue={fields?.openTime}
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
            defaultValue={fields?.venue}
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
            defaultValue={fields?.address}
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
              defaultValue={seatsDefault}
              className="font-num"
              aria-invalid={errors.totalSeats ? true : undefined}
              aria-describedby={describedBy(ids.totalSeats, {
                hint: true,
                error: errors.totalSeats,
              })}
            />
          </FormField>
        </div>
      </div>

      <div
        className={cn(
          "mt-auto flex flex-col gap-3 px-[18px] pt-6 pb-7",
          "md:mx-auto md:mt-2 md:w-full md:max-w-[640px] md:flex-row-reverse md:items-center md:justify-start md:gap-3.5 md:px-0",
        )}
      >
        <Button
          type="submit"
          size="lg"
          disabled={isPending}
          aria-busy={isPending}
          className="w-full md:h-11 md:w-auto md:text-sm"
        >
          {isPending ? "作成しています…" : "作成する"}
        </Button>
        <p className="text-ink2 text-xs">
          料金と懇親会は、作成後に設定できます。
        </p>
      </div>
    </form>
  );
}
