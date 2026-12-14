"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { db } from "@/db";
import {
  type EventStatus,
  eventMembers,
  events,
  VALID_TRANSITIONS,
} from "@/db/schema";
import { canDeleteEvent, canEditEvent } from "@/lib/event-status";
import { isValidOnlineFee, STRIPE_MIN_AMOUNT_JPY } from "@/lib/payment";
import { getConsumedSeats } from "@/lib/queries/invitations";
import { requireSession } from "@/lib/session";
import { isStripeEnabled } from "@/lib/stripe";

// ============================================================
// Zod バリデーションスキーマ
// ============================================================

// 座席数。null（空欄）= 無制限
const totalSeatsSchema = z
  .number("座席数は数字で入力してください。")
  .int("座席数は整数で入力してください。")
  .min(1, "座席数は 1 以上にしてください。空欄なら無制限です。")
  .max(9999, "座席数は 9999 席までにしてください。")
  .nullable();

/** 座席数の欄の値。空欄は null（無制限）、それ以外は数値として検証に回す */
function parseTotalSeats(value: FormDataEntryValue | null): number | null {
  const text = typeof value === "string" ? value.trim() : "";
  return text === "" ? null : Number(text);
}

// エラー文は欄のそばにそのまま出すため、直し方まで書く
const createEventSchema = z.object({
  name: z
    .string()
    .min(1, "発表会の名前を入力してください。")
    .max(100, "発表会の名前は 100 文字までにしてください。"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "開催日を選んでください。"),
  startTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/, "開演時刻を「19:00」の形で入力してください。"),
  openTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/, "開場時刻を「18:30」の形で入力してください。")
    .optional(),
  venue: z
    .string()
    .min(1, "会場を入力してください。")
    .max(200, "会場は 200 文字までにしてください。"),
  address: z
    .string()
    .max(300, "住所は 300 文字までにしてください。")
    .optional(),
  totalSeats: totalSeatsSchema,
});

// 欄のエラー文は createEventSchema と同じく直し方まで書く
const updateEventSchema = z.object({
  name: z
    .string()
    .min(1, "発表会の名前を入力してください。")
    .max(100, "発表会の名前は 100 文字までにしてください。")
    .optional(),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "開催日を選んでください。")
    .optional(),
  startTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/, "開演時刻を「19:00」の形で入力してください。")
    .optional(),
  openTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/, "開場時刻を「18:30」の形で入力してください。")
    .nullable()
    .optional(),
  venue: z
    .string()
    .min(1, "会場を入力してください。")
    .max(200, "会場は 200 文字までにしてください。")
    .optional(),
  address: z
    .string()
    .max(300, "住所は 300 文字までにしてください。")
    .nullable()
    .optional(),
  totalSeats: totalSeatsSchema.optional(),
  attendanceFee: z
    .number("参加費は数字で入力してください。")
    .int("参加費は整数で入力してください。")
    .min(0, "参加費は 0 円以上にしてください。")
    .max(1000000, "参加費は 1,000,000 円までにしてください。")
    .optional(),
  afterPartyEnabled: z.boolean().optional(),
  afterPartyVenue: z
    .string()
    .max(200, "懇親会の会場は 200 文字までにしてください。")
    .nullable()
    .optional(),
  afterPartyStartTime: z
    .string()
    .regex(
      /^\d{2}:\d{2}$/,
      "懇親会の開始時刻を「21:00」の形で入力してください。",
    )
    .nullable()
    .optional(),
  afterPartyFee: z
    .number("懇親会費は数字で入力してください。")
    .int("懇親会費は整数で入力してください。")
    .min(0, "懇親会費は 0 円以上にしてください。")
    .max(1000000, "懇親会費は 1,000,000 円までにしてください。")
    .optional(),
  paymentNote: z
    .string()
    .max(500, "支払いの案内は 500 文字までにしてください。")
    .nullable()
    .optional(),
});

// ============================================================
// ステータス遷移マップ（型安全）
// ============================================================

function canTransition(from: EventStatus, to: EventStatus): boolean {
  return VALID_TRANSITIONS[from].includes(to);
}

// ============================================================
// Server Actions
// ============================================================

export type CreateEventFields = {
  name: string;
  date: string;
  startTime: string;
  openTime: string;
  venue: string;
  address: string;
  totalSeats: string;
};

type CreateEventFieldErrors = Partial<Record<keyof CreateEventFields, string>>;

export type CreateEventState =
  | {
      error?: string;
      fieldErrors?: CreateEventFieldErrors;
      fields: CreateEventFields;
    }
  | { event: typeof events.$inferSelect }
  | null;

function extractFields(formData: FormData): CreateEventFields {
  return {
    name: (formData.get("name") as string) ?? "",
    date: (formData.get("date") as string) ?? "",
    startTime: (formData.get("startTime") as string) ?? "",
    openTime: (formData.get("openTime") as string) ?? "",
    venue: (formData.get("venue") as string) ?? "",
    address: (formData.get("address") as string) ?? "",
    totalSeats: (formData.get("totalSeats") as string) ?? "",
  };
}

export async function createEvent(
  _prevState: CreateEventState,
  formData: FormData,
): Promise<CreateEventState> {
  const session = await requireSession();
  const fields = extractFields(formData);

  const parsed = createEventSchema.safeParse({
    name: formData.get("name"),
    date: formData.get("date"),
    startTime: formData.get("startTime"),
    openTime: formData.get("openTime") || undefined,
    venue: formData.get("venue"),
    address: formData.get("address") || undefined,
    totalSeats: parseTotalSeats(formData.get("totalSeats")),
  });

  if (!parsed.success) {
    const flat = z.flattenError(parsed.error).fieldErrors;
    const fieldErrors: CreateEventFieldErrors = {};
    for (const key of Object.keys(flat) as (keyof CreateEventFields)[]) {
      const messages = flat[key as keyof typeof flat];
      if (messages && messages.length > 0) {
        fieldErrors[key] = messages[0];
      }
    }
    return { error: "入力内容を確認してください", fieldErrors, fields };
  }

  const { date, startTime, openTime, ...rest } = parsed.data;

  // datetime 結合
  const startDatetime = `${date}T${startTime}`;
  const openDatetime = openTime ? `${date}T${openTime}` : null;

  // 開催日バリデーション（当日以降 — JST 基準）
  // UTC ミリ秒に +9h して toISOString() で JST 日付文字列を取得
  const jstNow = new Date(Date.now() + 9 * 60 * 60 * 1000);
  const today = jstNow.toISOString().split("T")[0];
  if (date < today) {
    return {
      fieldErrors: { date: "開催日は当日以降にしてください。" },
      fields,
    };
  }

  // openTime バリデーション（startTime 以前であること）
  if (openDatetime && openDatetime > startDatetime) {
    return {
      fieldErrors: {
        openTime: `開場時刻は開演時刻（${startTime}）以前にしてください。`,
      },
      fields,
    };
  }

  const [newEvent] = await db
    .insert(events)
    .values({
      name: rest.name,
      venue: rest.venue,
      address: rest.address ?? null,
      startDatetime,
      openDatetime,
      totalSeats: rest.totalSeats,
    })
    .returning();

  await db.insert(eventMembers).values({
    eventId: newEvent.id,
    userId: session.user.id,
    role: "organizer",
    displayName: (session.user.name || "名称未設定").slice(0, 50),
  });

  revalidatePath("/events");

  return { event: newEvent };
}

export type UpdateEventFieldErrors = Partial<
  Record<
    | "name"
    | "date"
    | "startTime"
    | "openTime"
    | "venue"
    | "address"
    | "totalSeats"
    | "attendanceFee"
    | "afterPartyVenue"
    | "afterPartyStartTime"
    | "afterPartyFee"
    | "paymentNote",
    string
  >
>;

export type UpdateEventState =
  | { error: string; fieldErrors?: UpdateEventFieldErrors }
  | { event: typeof events.$inferSelect }
  | null;

/** 欄に寄せられるエラーは fieldErrors に入れ、フォーム全体の文は error に入れる */
function invalid(
  fieldErrors: UpdateEventFieldErrors,
  error = "入力内容を確認してください",
): NonNullable<UpdateEventState> {
  return { error, fieldErrors };
}

export async function updateEvent(
  eventId: string,
  _prevState: UpdateEventState,
  formData: FormData,
): Promise<UpdateEventState> {
  const session = await requireSession();

  // 主催者権限チェック
  const member = await db.query.eventMembers.findFirst({
    where: and(
      eq(eventMembers.eventId, eventId),
      eq(eventMembers.userId, session.user.id),
      eq(eventMembers.role, "organizer"),
    ),
  });

  if (!member) {
    return { error: "権限がありません" };
  }

  const event = await db.query.events.findFirst({
    where: eq(events.id, eventId),
  });

  if (!event) {
    return { error: "イベントが見つかりません" };
  }

  if (!canEditEvent(event.status)) {
    return { error: "このステータスではイベントを編集できません" };
  }

  const parsed = updateEventSchema.safeParse({
    name: formData.get("name") || undefined,
    date: formData.get("date") || undefined,
    startTime: formData.get("startTime") || undefined,
    openTime: formData.has("openTime")
      ? formData.get("openTime") || null
      : undefined,
    venue: formData.get("venue") || undefined,
    address: formData.has("address")
      ? formData.get("address") || null
      : undefined,
    totalSeats: formData.has("totalSeats")
      ? parseTotalSeats(formData.get("totalSeats"))
      : undefined,
    attendanceFee: formData.has("attendanceFee")
      ? Number(formData.get("attendanceFee"))
      : undefined,
    // チェックボックスは未チェック時に送信されないため、フォーム側で
    // hidden の afterPartyEnabledPresent を併送して「設定対象かどうか」を判別する
    afterPartyEnabled: formData.has("afterPartyEnabledPresent")
      ? formData.get("afterPartyEnabled") === "on"
      : undefined,
    afterPartyVenue: formData.has("afterPartyVenue")
      ? (formData.get("afterPartyVenue") as string) || null
      : undefined,
    afterPartyStartTime: formData.has("afterPartyStartTime")
      ? (formData.get("afterPartyStartTime") as string) || null
      : undefined,
    afterPartyFee: formData.has("afterPartyFee")
      ? Number(formData.get("afterPartyFee"))
      : undefined,
    paymentNote: formData.has("paymentNote")
      ? (formData.get("paymentNote") as string) || null
      : undefined,
  });

  if (!parsed.success) {
    const flat = z.flattenError(parsed.error).fieldErrors;
    const fieldErrors: UpdateEventFieldErrors = {};
    for (const [key, messages] of Object.entries(flat)) {
      if (messages && messages.length > 0) {
        fieldErrors[key as keyof UpdateEventFieldErrors] = messages[0];
      }
    }
    return invalid(fieldErrors);
  }

  const { date, startTime, openTime, ...rest } = parsed.data;

  // オンライン決済（Stripe）が有効な環境では、1〜49 円の料金設定を弾く。
  // Stripe Checkout (JPY) は合計 ¥50 未満のセッション生成を拒否するため、
  // 決済時に必ず失敗する設定を保存させない
  if (isStripeEnabled()) {
    const minFeeMessage = (label: string) =>
      `${label}は 0 円（無料）または ${STRIPE_MIN_AMOUNT_JPY} 円以上で設定してください（オンライン決済の最低金額）`;
    if (
      rest.attendanceFee !== undefined &&
      !isValidOnlineFee(rest.attendanceFee)
    ) {
      return invalid(
        { attendanceFee: minFeeMessage("参加費") },
        minFeeMessage("参加費"),
      );
    }
    if (
      rest.afterPartyFee !== undefined &&
      !isValidOnlineFee(rest.afterPartyFee)
    ) {
      return invalid(
        { afterPartyFee: minFeeMessage("懇親会費") },
        minFeeMessage("懇親会費"),
      );
    }
  }

  // datetime 結合（変更があるフィールドのみ）
  const updateData: Partial<typeof events.$inferInsert> = {};

  if (rest.name !== undefined) updateData.name = rest.name;
  if (rest.venue !== undefined) updateData.venue = rest.venue;
  if (rest.address !== undefined) updateData.address = rest.address;
  if (rest.totalSeats !== undefined) updateData.totalSeats = rest.totalSeats;
  if (rest.attendanceFee !== undefined) {
    updateData.attendanceFee = rest.attendanceFee;
  }
  if (rest.afterPartyEnabled !== undefined) {
    updateData.afterPartyEnabled = rest.afterPartyEnabled;
  }
  if (rest.afterPartyVenue !== undefined) {
    updateData.afterPartyVenue = rest.afterPartyVenue;
  }
  if (rest.afterPartyStartTime !== undefined) {
    updateData.afterPartyStartTime = rest.afterPartyStartTime;
  }
  if (rest.afterPartyFee !== undefined) {
    updateData.afterPartyFee = rest.afterPartyFee;
  }
  if (rest.paymentNote !== undefined) {
    updateData.paymentNote = rest.paymentNote;
  }

  // date または startTime が変更された場合、startDatetime を再構築
  if (date !== undefined || startTime !== undefined) {
    const newDate = date ?? event.startDatetime.split("T")[0];
    const newStartTime = startTime ?? event.startDatetime.split("T")[1];
    updateData.startDatetime = `${newDate}T${newStartTime}`;
  }

  // openTime が変更された場合、openDatetime を再構築
  if (openTime !== undefined) {
    if (openTime === null) {
      updateData.openDatetime = null;
    } else {
      const baseDate = date ?? event.startDatetime.split("T")[0];
      updateData.openDatetime = `${baseDate}T${openTime}`;
    }
  }

  // 開催日バリデーション（JST 基準）
  const finalStartDatetime = updateData.startDatetime ?? event.startDatetime;
  const finalDate = finalStartDatetime.split("T")[0];
  // UTC ミリ秒に +9h して toISOString() で JST 日付文字列を取得
  const jstNow = new Date(Date.now() + 9 * 60 * 60 * 1000);
  const today = jstNow.toISOString().split("T")[0];
  if (finalDate < today) {
    return invalid({ date: "開催日は当日以降にしてください。" });
  }

  // openDatetime バリデーション（startDatetime 以前）
  const finalOpenDatetime =
    updateData.openDatetime !== undefined
      ? updateData.openDatetime
      : event.openDatetime;
  if (finalOpenDatetime && finalOpenDatetime > finalStartDatetime) {
    return invalid({
      openTime: `開場時刻は開演時刻（${finalStartDatetime.split("T")[1]}）以前にしてください。`,
    });
  }

  // 出席の人数を数えてから座席数を書くまでに、ほかの回答を割り込ませない
  const { totalSeats } = updateData;
  const result = await db.transaction(async (tx) => {
    // null は無制限、undefined は変更なし
    if (typeof totalSeats === "number") {
      const consumed = await getConsumedSeats(eventId, tx);
      if (totalSeats < consumed) {
        return invalid({
          totalSeats: `いまの出席は ${consumed} 名です。${consumed} 席以上にするか、空欄（無制限）にしてください。`,
        });
      }
    }
    // updatedAt は $onUpdateFn により自動設定
    const [updated] = await tx
      .update(events)
      .set(updateData)
      .where(eq(events.id, eventId))
      .returning();
    return { event: updated };
  });
  if (!("event" in result)) return result;

  revalidatePath("/events");
  // サイドバーと設定・ホームの両方に出るため layout ごと更新する
  revalidatePath(`/events/${eventId}`, "layout");

  return result;
}

export async function deleteEvent(eventId: string) {
  const session = await requireSession();

  // 主催者権限チェック
  const member = await db.query.eventMembers.findFirst({
    where: and(
      eq(eventMembers.eventId, eventId),
      eq(eventMembers.userId, session.user.id),
      eq(eventMembers.role, "organizer"),
    ),
  });

  if (!member) {
    return { error: "権限がありません" };
  }

  const event = await db.query.events.findFirst({
    where: eq(events.id, eventId),
  });

  if (!event) {
    return { error: "イベントが見つかりません" };
  }

  if (!canDeleteEvent(event.status)) {
    return {
      error: "draft または finished ステータスのイベントのみ削除できます",
    };
  }

  await db.delete(events).where(eq(events.id, eventId));

  revalidatePath("/events");
  redirect("/events");
}

export async function updateEventStatus(
  eventId: string,
  newStatus: EventStatus,
) {
  const session = await requireSession();

  // 主催者権限チェック
  const member = await db.query.eventMembers.findFirst({
    where: and(
      eq(eventMembers.eventId, eventId),
      eq(eventMembers.userId, session.user.id),
      eq(eventMembers.role, "organizer"),
    ),
  });

  if (!member) {
    return { error: "権限がありません" };
  }

  const event = await db.query.events.findFirst({
    where: eq(events.id, eventId),
  });

  if (!event) {
    return { error: "イベントが見つかりません" };
  }

  if (!canTransition(event.status, newStatus)) {
    return {
      error: `${event.status} から ${newStatus} への遷移はできません`,
    };
  }

  const [updated] = await db
    .update(events)
    .set({ status: newStatus })
    .where(eq(events.id, eventId))
    .returning();

  revalidatePath("/events");
  // 段階はサイドバー・タブの押せる / 押せないにも効くため layout ごと更新する
  revalidatePath(`/events/${eventId}`, "layout");

  return { event: updated };
}
