"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useId, useRef } from "react";
import { toast } from "sonner";
import { FormField } from "@/app/(main)/_components/form-field";
import {
  type CreateEventFields,
  type CreateEventState,
  createEvent,
} from "@/app/(main)/events/_actions";
import { Notice } from "@/components/lull/notice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ACTION_UNSENT_MESSAGE, callAction } from "@/lib/call-action";
import { css } from "@/styled-system/css";

const eyebrow = css.raw({
  textStyle: "cond",
  fontSize: "15px",
  color: "wine",
  letterSpacing: "0.04em",
});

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
    const outcome = await callAction(() => createEvent(prev, formData));
    if (!outcome.sent) {
      // 送ったあとに欄が空に戻るため、入れた値を返して埋め直す
      const text = (key: keyof CreateEventFields) =>
        (formData.get(key) as string) ?? "";
      return {
        error: ACTION_UNSENT_MESSAGE,
        fields: {
          name: text("name"),
          date: text("date"),
          startTime: text("startTime"),
          openTime: text("openTime"),
          venue: text("venue"),
          address: text("address"),
          totalSeats: text("totalSeats"),
        },
      };
    }
    const { result } = outcome;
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

  return (
    <form
      ref={formRef}
      action={formAction}
      className={css({
        display: "flex",
        minH: { base: "100dvh", md: "0" },
        flexDirection: "column",
      })}
    >
      {/* モバイルの上部バー */}
      <header
        className={css({
          display: { base: "grid", md: "none" },
          minH: "14",
          gridTemplateColumns: "72px 1fr 72px",
          alignItems: "center",
          gap: "2.5",
          px: "18px",
          py: "3.5",
        })}
      >
        <Link
          href="/events"
          className={css({
            whiteSpace: "nowrap",
            fontSize: "13px",
            color: "ink",
            textDecorationLine: "underline",
            textUnderlineOffset: "3px",
          })}
        >
          キャンセル
        </Link>
        <h1
          className={css({
            textAlign: "center",
            fontWeight: "bold",
            fontSize: "15px",
          })}
        >
          発表会を作る
        </h1>
      </header>

      <div
        className={css({
          display: "flex",
          flexDirection: "column",
          gap: { base: "3.5", md: "4" },
          px: { base: "18px", md: "0" },
          mx: { md: "auto" },
          w: { md: "full" },
          maxW: { md: "640px" },
          pt: { md: "10" },
        })}
      >
        <div
          className={css({
            display: "flex",
            alignItems: "flex-end",
            justifyContent: "space-between",
            gap: "4",
          })}
        >
          <div
            className={css({
              display: "flex",
              flexDirection: "column",
              gap: "1",
            })}
          >
            <span className={css(eyebrow)}>New event</span>
            <h1
              className={css({
                display: { base: "none", md: "block" },
                fontWeight: "bold",
                fontSize: "22px",
                lineHeight: "1.375",
              })}
            >
              発表会を作る
            </h1>
          </div>
          <Link
            href="/events"
            className={css({
              display: { base: "none", md: "inline" },
              fontSize: "13px",
              color: "ink",
              textDecorationLine: "underline",
              textUnderlineOffset: "3px",
            })}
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
            name="name"
            required
            maxLength={100}
            defaultValue={fields?.name}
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
                defaultValue={fields?.date}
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
              defaultValue={fields?.startTime}
            />
          </FormField>
          <FormField id={ids.openTime} label="開場" error={errors.openTime}>
            <Input
              type="time"
              name="openTime"
              defaultValue={fields?.openTime}
            />
          </FormField>
        </div>

        <FormField id={ids.venue} label="会場" required error={errors.venue}>
          <Input
            name="venue"
            required
            maxLength={200}
            defaultValue={fields?.venue}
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
            defaultValue={fields?.address}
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
              defaultValue={fields?.totalSeats ?? ""}
            />
          </FormField>
        </div>
      </div>

      <div
        className={css(
          {
            mt: { base: "auto" },
            display: "flex",
            flexDirection: { base: "column" },
            gap: { base: "3" },
            px: { base: "18px" },
            pt: "6",
            pb: "7",
          },
          {
            mx: { md: "auto" },
            mt: { md: "2" },
            w: { md: "full" },
            maxW: { md: "640px" },
            flexDirection: { md: "row-reverse" },
            alignItems: { md: "center" },
            justifyContent: { md: "flex-start" },
            gap: { md: "3.5" },
            px: { md: "0" },
          },
        )}
      >
        <Button
          type="submit"
          size="formSubmit"
          disabled={isPending}
          aria-busy={isPending}
          width="fullOnMobile"
        >
          {isPending ? "作成しています…" : "作成する"}
        </Button>
        <p className={css({ color: "ink2", fontSize: "xs" })}>
          料金と懇親会は、作成後に設定できます。
        </p>
      </div>
    </form>
  );
}
