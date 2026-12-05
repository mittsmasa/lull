/*
 * この oracle は、会の作成（createEvent）と設定の編集（updateEvent）のフォームが、
 * 欄ごとの規則を破るときだけ断り、断るときは規則を破った欄にエラーを返すことを保証
 * する。test DB を通して本物の Server Action を呼び、結果（通った・断った、エラーの
 * 入った欄）と、保存された会の行を DB から読んで比べる。対象は createEvent と
 * updateEvent。
 *
 * ```ts
 * await createEvent(null, form)          // → { event }: どの欄も規則を守るとき。呼んだ人が主催者になる
 * await updateEvent(eventId, null, form) // → { event }: 同じ。保存した値はフォームの値
 *   // → { error, fieldErrors: { totalSeats: "座席数は 1 以上に…" } }: 座席 0 のとき。何も保存しない
 * // 開催日 "2030-04-26" は、2030-04-26T14:59:59Z なら通り、15:00:00Z なら断る（JST の日付）
 * ```
 *
 * 間違えやすいのは開催日の「当日」。サーバーの時計は UTC で、UTC の 15:00 に JST の
 * 日付が変わる。UTC の日付で比べると、JST の朝 9 時までは前日の会を作れてしまう。
 *
 * 動く部品は、欄ごとの規則の表と、いまの JST の日付。規則は requirements.md と、
 * 欄のそばに出すエラー文（直し方まで書いた文）から引く。
 *
 * 法則は 1 つ。
 * V1：フォームは、どれかの欄が規則を破るときだけ断る。断ったら fieldErrors に 1 つ
 *     以上の欄が入り、入る欄はどれも規則を破った欄で、会の行は変わらない（作成なら
 *     会を作らない）。通ったら、保存された値はフォームの値（開催日時は日付と時刻を
 *     つなげたもの、座席の空欄は無制限）。作成では呼んだ人が主催者になる。
 * 規則：名前は 1〜100 文字、会場は 1〜200 文字、開催日は JST の今日以降、開演と開場は
 * 「19:00」の形、開場は開演以前、座席は空欄か 1〜9999 の整数、参加費と懇親会費は
 * 0〜1,000,000 の整数で、オンライン決済（Stripe）が有効なら 0 円か 50 円以上。
 * 法則が破れると、座席 0 の会ができる、昨日の会を作れる、決済で必ず落ちる料金が
 * 保存される、エラーが関係ない欄に出る、といったことが起きる。
 *
 * 履歴は、作成か編集かと、画面と同じく全部の欄を埋めたフォーム（各欄は通る値と
 * 規則の境目の値から選ぶ）、Stripe の有無、いまの時刻（JST の日付が変わる前後）。
 * 編集は、招待のない下書きの会（2030-05-01 13:00 開演）に対して主催者が送る。
 *
 * 限界：一度に返すエラーは検証の段ごと（形の検証 → Stripe の下限 → 開催日 → 開場）
 * なので、破った欄が全部入るとは見ない。編集で名前や会場を空欄にした送信と、一部の
 * 欄だけの送信（画面は送らない）は作らない。住所・懇親会の会場と時刻・支払いの案内は
 * 送らない。座席の下限（出席より少なくできない）は seats oracle が見る。
 */
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type {
  ConstructedHistory,
  Observation,
  Verdict,
} from "@tanstack/oracles";
import { eq } from "drizzle-orm";
import fc from "fast-check";
import { vi } from "vite-plus/test";
import { createEvent, updateEvent } from "@/app/(main)/events/_actions";
import { db } from "@/db";
import { eventMembers, events } from "@/db/schema";
import {
  addEventMember,
  createEvent as seedEvent,
  createUser,
} from "../db/factories";
import { loginAs } from "../db/helpers/auth";
import { resetDb } from "../db/reset";

// ============================================================
// 履歴の文法
// ============================================================

/** JST 2030-04-26 12:00、23:59:59、2030-04-27 00:00 */
const NOWS = [
  "2030-04-26T03:00:00Z",
  "2030-04-26T14:59:59Z",
  "2030-04-26T15:00:00Z",
] as const;

type Common = {
  name: string;
  date: string;
  startTime: string;
  openTime: string;
  venue: string;
  totalSeats: string;
};
type FormHistory =
  | { kind: "create"; now: string; fields: Common }
  | {
      kind: "update";
      now: string;
      stripe: boolean;
      fields: Common & { attendanceFee: string; afterPartyFee: string };
    };

const LONG_NAME = "名".repeat(101);
const LONG_VENUE = "場".repeat(201);
const commonArb = (blank: boolean): fc.Arbitrary<Common> =>
  fc.record({
    name: fc.constantFrom(
      "発表会",
      "名".repeat(100),
      LONG_NAME,
      ...(blank ? [""] : []),
    ),
    date: fc.constantFrom(
      "2030-04-25",
      "2030-04-26",
      "2030-04-27",
      "2030-05-01",
    ),
    startTime: fc.constantFrom("13:00", "09:00", "7時"),
    openTime: fc.constantFrom("", "12:30", "13:00", "13:01", "8:00"),
    venue: fc.constantFrom(
      "ホール",
      "場".repeat(200),
      LONG_VENUE,
      ...(blank ? [""] : []),
    ),
    totalSeats: fc.constantFrom("", "0", "1", "9999", "10000", "1.5", "abc"),
  });
const feeArb = fc.constantFrom(
  "0",
  "1",
  "49",
  "50",
  "1000000",
  "1000001",
  "-1",
);
const historyArb: fc.Arbitrary<FormHistory> = fc.oneof(
  fc.record({
    kind: fc.constant("create" as const),
    now: fc.constantFrom(...NOWS),
    fields: commonArb(true),
  }),
  fc.record({
    kind: fc.constant("update" as const),
    now: fc.constantFrom(...NOWS),
    stripe: fc.boolean(),
    fields: fc.record({
      name: fc.constantFrom("発表会", "名".repeat(100), LONG_NAME),
      date: fc.constantFrom(
        "2030-04-25",
        "2030-04-26",
        "2030-04-27",
        "2030-05-01",
      ),
      startTime: fc.constantFrom("13:00", "09:00", "7時"),
      openTime: fc.constantFrom("", "12:30", "13:00", "13:01", "8:00"),
      venue: fc.constantFrom("ホール", "場".repeat(200), LONG_VENUE),
      totalSeats: fc.constantFrom("", "0", "1", "9999", "10000", "1.5", "abc"),
      attendanceFee: feeArb,
      afterPartyFee: feeArb,
    }),
  }),
);

// ============================================================
// モデル
// ============================================================

type Saved = {
  name: string;
  venue: string;
  startDatetime: string;
  openDatetime: string | null;
  totalSeats: number | null;
  attendanceFee: number;
  afterPartyFee: number;
};
type Expected = {
  /** 規則を破った欄。空なら通る */
  invalid: string[];
  /** 通ったときに保存される値（断るなら、編集前の値か、作らない null） */
  saved: Saved | null;
};

/** 編集する会の、編集前の値（driver の setup と同じ） */
const BEFORE: Saved = {
  name: "発表会",
  venue: "ホール",
  startDatetime: "2030-05-01T13:00",
  openDatetime: "2030-05-01T12:30",
  totalSeats: 10,
  attendanceFee: 0,
  afterPartyFee: 0,
};

const TIME = /^\d{2}:\d{2}$/;
/** JST のいまの日付（YYYY-MM-DD） */
const jstToday = (now: string) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(
    new Date(now),
  );
const isInteger = (text: string) => /^-?\d+$/.test(text);
const seatsOf = (text: string) => (text === "" ? null : Number(text));

/** V1 の規則表。破った欄の名前を返す */
function invalidFields(h: FormHistory): string[] {
  const f = h.fields;
  const bad: string[] = [];
  if (f.name.length < 1 || f.name.length > 100) bad.push("name");
  if (f.venue.length < 1 || f.venue.length > 200) bad.push("venue");
  if (f.date < jstToday(h.now)) bad.push("date");
  if (!TIME.test(f.startTime)) bad.push("startTime");
  if (
    f.openTime !== "" &&
    (!TIME.test(f.openTime) ||
      (TIME.test(f.startTime) && f.openTime > f.startTime))
  )
    bad.push("openTime");
  const seats = seatsOf(f.totalSeats);
  if (
    seats !== null &&
    !(isInteger(f.totalSeats) && seats >= 1 && seats <= 9999)
  )
    bad.push("totalSeats");
  if (h.kind === "update") {
    for (const key of ["attendanceFee", "afterPartyFee"] as const) {
      const fee = Number(h.fields[key]);
      const inRange = isInteger(h.fields[key]) && fee >= 0 && fee <= 1_000_000;
      // Stripe Checkout は合計 50 円未満を断るので、0 円か 50 円以上
      const online = !h.stripe || fee === 0 || fee >= 50;
      if (!inRange || !online) bad.push(key);
    }
  }
  return bad.sort();
}

function expectedForm(h: FormHistory): Expected {
  const invalid = invalidFields(h);
  if (invalid.length > 0)
    return { invalid, saved: h.kind === "create" ? null : BEFORE };
  const f = h.fields;
  return {
    invalid,
    saved: {
      name: f.name,
      venue: f.venue,
      startDatetime: `${f.date}T${f.startTime}`,
      openDatetime: f.openTime === "" ? null : `${f.date}T${f.openTime}`,
      totalSeats: seatsOf(f.totalSeats),
      attendanceFee: h.kind === "update" ? Number(h.fields.attendanceFee) : 0,
      afterPartyFee: h.kind === "update" ? Number(h.fields.afterPartyFee) : 0,
    },
  };
}

// ============================================================
// Driver
// ============================================================

type ObservedOutcome = {
  ok: boolean;
  /** エラーの入った欄 */
  fields: string[];
  /** フォーム全体のエラー文があるか */
  error: boolean;
};

async function driver(
  h: FormHistory,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> {
  const g = globalThis as { __mockStripe?: unknown };
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date(h.now));
    await resetDb();
    const user = await createUser({ name: "主催者" });
    let eventId: string | null = null;
    if (h.kind === "update") {
      const event = await seedEvent({
        status: "draft",
        ...BEFORE,
      });
      eventId = event.id;
      await addEventMember({
        eventId: event.id,
        userId: user.id,
        role: "organizer",
      });
      if (h.stripe) g.__mockStripe = {};
    }
    loginAs(user);
    const form = new FormData();
    for (const [k, v] of Object.entries(h.fields)) form.set(k, v);
    const result =
      h.kind === "create"
        ? await createEvent(null, form)
        : await updateEvent(eventId ?? "", null, form);
    const ok = result !== null && "event" in result;
    observe("outcome", {
      ok,
      fields: Object.keys(
        (result && "fieldErrors" in result ? result.fieldErrors : null) ?? {},
      ).sort(),
      error: Boolean(result && "error" in result && result.error),
    } satisfies ObservedOutcome);
    const rows = await db.select().from(events);
    const row = rows[0];
    observe("events", rows.length);
    observe(
      "saved",
      row
        ? ({
            name: row.name,
            venue: row.venue,
            startDatetime: row.startDatetime,
            openDatetime: row.openDatetime,
            totalSeats: row.totalSeats,
            attendanceFee: row.attendanceFee,
            afterPartyFee: row.afterPartyFee,
          } satisfies Saved)
        : null,
    );
    const members = row
      ? await db
          .select({
            userId: eventMembers.userId,
            role: eventMembers.role,
            displayName: eventMembers.displayName,
          })
          .from(eventMembers)
          .where(eq(eventMembers.eventId, row.id))
      : [];
    observe(
      "organizers",
      members
        .filter((m) => m.role === "organizer" && m.userId === user.id)
        .map((m) => (h.kind === "create" ? m.displayName : "既存")),
    );
  } catch (error) {
    observe(
      "error",
      error instanceof Error ? error.message : JSON.stringify(error),
    );
  } finally {
    delete g.__mockStripe;
    vi.useRealTimers();
  }
}

// ============================================================
// Check
// ============================================================

function valueAt(
  observations: ReadonlyArray<Observation>,
  checkpoint: string,
): unknown {
  return observations.find((o) => o.checkpoint === checkpoint)?.value;
}

function check(
  h: FormHistory,
  observations: ReadonlyArray<Observation>,
  expected: Expected,
): Verdict {
  const error = valueAt(observations, "error");
  if (error !== undefined)
    return violation(
      "error",
      `本番が例外を投げた: ${JSON.stringify(error)}`,
      "V1",
    );
  const outcome = valueAt(observations, "outcome") as
    | ObservedOutcome
    | undefined;
  const refuse = expected.invalid.length > 0;
  const kind = differs("outcome", "V1", outcome?.ok, !refuse);
  if (kind) return kind;
  if (refuse) {
    if (!outcome || outcome.fields.length === 0)
      return violation(
        "outcome",
        `断ったのに欄のエラーが無い: ${JSON.stringify(outcome)}`,
        "V1",
      );
    const stray = outcome.fields.filter((f) => !expected.invalid.includes(f));
    if (stray.length > 0)
      return violation(
        "outcome",
        `規則を守った欄にエラーが入った: ${stray.join(", ")}（破った欄は ${expected.invalid.join(", ")}）`,
        "V1",
      );
  }
  return (
    differs(
      "events",
      "V1",
      valueAt(observations, "events"),
      expected.saved ? 1 : 0,
    ) ??
    differs("saved", "V1", valueAt(observations, "saved"), expected.saved) ??
    differs(
      "organizers",
      "V1",
      valueAt(observations, "organizers"),
      h.kind === "update" ? ["既存"] : refuse ? [] : ["主催者"],
    ) ??
    pass
  );
}

// ============================================================
// Reach
// ============================================================

const STATES = {
  jstBefore: "JST 23:59 に今日の会を作る",
  jstAfter: "JST 0:00 になって昨日の会を断る",
  seatsZero: "座席 0 を断る",
  seatsBlank: "座席の空欄で無制限の会を作る",
  openAfterStart: "開場が開演より後で断る",
  stripeLow: "Stripe が有効で 1〜49 円を断る",
  stripeOff: "Stripe が無効なら 1〜49 円を保存する",
  saved: "全部の欄を保存する",
} as const;
type StateName = (typeof STATES)[keyof typeof STATES];
const ALL_STATES = Object.values(STATES) as StateName[];

function reached(
  h: FormHistory,
  _trace: ReadonlyArray<Observation>,
  expected: Expected,
): Iterable<string> {
  const states = new Set<StateName>();
  const f = h.fields;
  const ok = expected.invalid.length === 0;
  if (f.date === "2030-04-26" && h.now === "2030-04-26T14:59:59Z" && ok)
    states.add(STATES.jstBefore);
  if (f.date === "2030-04-26" && h.now === "2030-04-26T15:00:00Z")
    states.add(STATES.jstAfter);
  if (f.totalSeats === "0") states.add(STATES.seatsZero);
  if (f.totalSeats === "" && ok) states.add(STATES.seatsBlank);
  if (expected.invalid.includes("openTime") && TIME.test(f.openTime))
    states.add(STATES.openAfterStart);
  if (h.kind === "update") {
    const low = (v: string) => Number(v) >= 1 && Number(v) <= 49;
    if (low(h.fields.attendanceFee) || low(h.fields.afterPartyFee))
      states.add(
        h.stripe ? STATES.stripeLow : ok ? STATES.stripeOff : STATES.stripeLow,
      );
    if (ok) states.add(STATES.saved);
  }
  return states;
}

// ============================================================
// 状態に入る構成済み履歴
// ============================================================

const GOOD: Common = {
  name: "発表会",
  date: "2030-05-01",
  startTime: "13:00",
  openTime: "12:30",
  venue: "ホール",
  totalSeats: "100",
};
const create =
  (now: string, fields: Partial<Common>) =>
  (_h: FormHistory): FormHistory => ({
    kind: "create",
    now,
    fields: { ...GOOD, totalSeats: "1", ...fields },
  });
const update =
  (
    stripe: boolean,
    fields: Partial<Common & { attendanceFee: string; afterPartyFee: string }>,
  ) =>
  (_h: FormHistory): FormHistory => ({
    kind: "update",
    now: NOWS[0],
    stripe,
    fields: {
      ...GOOD,
      totalSeats: "1",
      attendanceFee: "0",
      afterPartyFee: "0",
      ...fields,
    },
  });

const CONSTRUCTED: Record<StateName, ConstructedHistory<FormHistory>> = {
  [STATES.jstBefore]: {
    name: "JST 23:59:59 に 4/26 の会を作る",
    enters: [STATES.jstBefore],
    build: create(NOWS[1], { date: "2030-04-26" }),
  },
  [STATES.jstAfter]: {
    name: "JST 4/27 0:00 に 4/26 の会を作ろうとする",
    enters: [STATES.jstAfter],
    build: create(NOWS[2], { date: "2030-04-26" }),
  },
  [STATES.seatsZero]: {
    name: "座席 0 に編集しようとする",
    enters: [STATES.seatsZero],
    build: update(false, { totalSeats: "0" }),
  },
  [STATES.seatsBlank]: {
    name: "座席を空欄にして会を作る",
    enters: [STATES.seatsBlank],
    build: create(NOWS[0], { totalSeats: "" }),
  },
  [STATES.openAfterStart]: {
    name: "開場 13:01・開演 13:00 で会を作ろうとする",
    enters: [STATES.openAfterStart],
    build: create(NOWS[0], { openTime: "13:01" }),
  },
  [STATES.stripeLow]: {
    name: "Stripe が有効で懇親会費 49 円に編集しようとする",
    enters: [STATES.stripeLow],
    build: update(true, { afterPartyFee: "49" }),
  },
  [STATES.stripeOff]: {
    name: "Stripe が無効で参加費 1 円に編集する",
    enters: [STATES.stripeOff, STATES.saved],
    build: update(false, { attendanceFee: "1" }),
  },
  [STATES.saved]: {
    name: "Stripe が有効で 50 円と 0 円、座席 9999 に編集する",
    enters: [STATES.saved],
    build: update(true, {
      attendanceFee: "50",
      afterPartyFee: "0",
      totalSeats: "9999",
      date: "2030-04-26",
      openTime: "",
    }),
  },
};

oracleProperty({
  id: "event-form-V1-fields",
  law: {
    statement:
      "会の作成と編集のフォームは、どれかの欄が規則を破るときだけ断る。断ったら fieldErrors に 1 つ以上の欄が入り、入る欄はどれも規則を破った欄で、会の行は変わらない（作成なら作らない）。通ったら保存された値はフォームの値で、作成では呼んだ人が主催者になる。規則：名前 1〜100 文字、会場 1〜200 文字、開催日は JST の今日以降、開演と開場は HH:MM、開場は開演以前、座席は空欄か 1〜9999 の整数、料金は 0〜1,000,000 の整数で Stripe が有効なら 0 円か 50 円以上",
    authority:
      "docs/requirements.md L86-89（編集できる項目と、開催日は当日以降・開場は開演以前）、events/_actions.ts の欄のエラー文と「開催日バリデーション（当日以降 — JST 基準）」「Stripe Checkout (JPY) は合計 ¥50 未満のセッション生成を拒否する」のコメント。Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: フォームの法則 V1 を採用",
    limits:
      "一度に返すエラーは検証の段ごとなので、破った欄が全部入るとは見ない。編集で名前・会場を空欄にした送信と一部の欄だけの送信は作らない（画面は全部の欄を送り、名前と会場は required）。住所・懇親会の会場と時刻・支払いの案内は送らない。座席の下限は seats oracle が見る",
  },
  owns: [
    "src/app/(main)/events/_actions.ts#createEvent",
    "src/app/(main)/events/_actions.ts#updateEvent",
  ],
  histories: {
    arbitrary: historyArb,
    states: ALL_STATES,
    runs: 100,
    fixedSeeds: [20261205],
    bases: 1,
    constructed: ALL_STATES.map((state) => CONSTRUCTED[state]),
  },
  model: (h: FormHistory) => expectedForm(h),
  reached,
  driver,
  check,
  calibrations: [
    {
      name: "calibration: V1 座席 0 を受け付ける",
      law: "V1",
      history: { constructed: CONSTRUCTED[STATES.seatsZero].name },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "outcome"
            ? { ...o, value: { ok: true, fields: [], error: false } }
            : o,
        ),
    },
    {
      name: "calibration: V1 開場のエラーが開催日の欄に出る",
      law: "V1",
      history: { constructed: CONSTRUCTED[STATES.openAfterStart].name },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "outcome"
            ? { ...o, value: { ok: false, fields: ["date"], error: true } }
            : o,
        ),
    },
    {
      name: "calibration: V1 開場時刻が保存されない",
      law: "V1",
      history: { constructed: CONSTRUCTED[STATES.jstBefore].name },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "saved"
            ? { ...o, value: { ...(o.value as Saved), openDatetime: null } }
            : o,
        ),
    },
  ],
});
