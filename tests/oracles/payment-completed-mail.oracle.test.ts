/*
 * この oracle は、お支払い完了のメールが、会の名前を安全に件名と本文へ入れ、
 * お支払い欄と内訳を正しい条件で載せることを保証する。見るのは
 * buildPaymentCompletedMail の件名と、本文の「■ お支払い」「■ 内訳」の欄。
 * 対象は src/lib/emails/payment-completed.ts。
 *
 * ```ts
 * buildPaymentCompletedMail({ eventName: "春の\r\n発表会", ... }).subject
 *   // → "[Lull]「春の 発表会」のお支払いを承りました"
 * // 受領 1,000 円・受領合計 3,000 円なら「- 受領済みの合計: 3,000 円」が載る
 * ```
 *
 * 間違えやすいのは内訳。受領の後に回答が変わると請求額は動くので、内訳は請求合計が
 * 受領合計と一致するときだけ載せる。小計が片方しかないなら受領額の再掲になるので
 * 載せない。
 *
 * 動く部品は 4 つある。会の名前、今回の受領額と受領合計、支払い方法と受領日時、
 * 受領時点の請求内訳（calcBilling が返す形）。
 *
 * 法則は 3 つ。
 * M1：すべての会の名前について、件名は会の名前の CR/LF/Tab の連なりを 1 つの空白に
 *     して前後を trim したものを「」に入れる。本文のリード文の会の名前も同じ。
 * M2：すべての入力について、お支払い欄に受領額、支払い方法のラベル、受領日時（JST）
 *     を載せる。「受領済みの合計」は受領合計が今回の額と違うときだけ載る。
 * M3：すべての入力について、内訳は請求合計が受領合計と一致し、参加費と懇親会費の
 *     小計が両方 0 より大きいときだけ載り、載るときは各小計の単価・人数・小計を出す。
 *
 * 履歴は、会の名前を文字（和文・空白・CR・LF・Tab・かぎ括弧）の並びで、受領合計を
 * 「請求合計と同じ」か任意の整数で、今回の額を「受領合計と同じ」か任意の整数で作る。
 * 請求は calcBilling の形（小計 = 単価 × 人数、合計 = 小計の和）に限る。モデルは
 * 金額を 3 桁ごとのカンマと「 円」、受領日時を UTC に 9 時間足した「YYYY/MM/DD HH:mm」
 * で書く。
 *
 * 限界：リード文・招待状の案内・締めの文言は見ない（手放した観点）。宛名と招待状の
 * URL を載せることは法則にない。会の名前の U+2028・VT・FF は件名に残る（未決）。
 */
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import fc from "fast-check";
import type { PaidMethod } from "../../src/db/schema";
import { buildPaymentCompletedMail } from "../../src/lib/emails/payment-completed";
import type { Billing } from "../../src/lib/payment";

const DECISION =
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05";

function checkAll(
  law: string,
  observations: ReadonlyArray<Observation>,
  expected: ReadonlyArray<readonly [string, unknown]>,
): Verdict {
  const error = observations.find((o) => o.checkpoint === "error");
  if (error) {
    return violation(
      "error",
      `本番が例外を投げた: ${String(error.value)}`,
      law,
    );
  }
  for (const [checkpoint, value] of expected) {
    const actual = observations.find((o) => o.checkpoint === checkpoint)?.value;
    const verdict = differs(checkpoint, law, actual, value);
    if (verdict) return verdict;
  }
  return pass;
}

function corrupt(
  trace: ReadonlyArray<Observation>,
  checkpoint: string,
  value: unknown,
): ReadonlyArray<Observation> {
  return trace.map((o) => (o.checkpoint === checkpoint ? { ...o, value } : o));
}

// ============================================================
// 履歴
// ============================================================

const NAME_CHARS = ["春", "会", " ", "\r", "\n", "\t", "「", "」", "a"];
const PAID_METHODS: PaidMethod[] = ["stripe", "cash", "electronic", "manual"];
const EPOCH_MIN = Date.UTC(1952, 0, 1);
const EPOCH_MAX = Date.UTC(9999, 11, 31, 14, 59, 59, 999);

type BillingGen = {
  attendanceFee: number;
  attendeeCount: number;
  afterPartyFee: number;
  afterPartyCount: number;
};

type PaymentMailHistory = {
  eventName: string[];
  guestName: string;
  billing: BillingGen | null;
  /** 受領合計: "billing" は請求合計と同じ */
  paid: "billing" | number;
  /** 今回の額: "all" は受領合計と同じ。数なら受領合計を上限にする */
  received: "all" | number;
  paidMethod: PaidMethod;
  paidAt: number;
  invitationUrl: string;
};

const amountArb = fc.oneof(
  fc.constantFrom(0, 500, 1000, 3000),
  fc.integer({ min: 0, max: 2_000_000 }),
);

const billingArb: fc.Arbitrary<BillingGen> = fc.record({
  attendanceFee: fc.oneof(
    fc.constantFrom(0, 500, 1500),
    fc.integer({ min: 0, max: 20_000 }),
  ),
  attendeeCount: fc.integer({ min: 0, max: 4 }),
  afterPartyFee: fc.oneof(
    fc.constantFrom(0, 1000, 4000),
    fc.integer({ min: 0, max: 20_000 }),
  ),
  afterPartyCount: fc.integer({ min: 0, max: 4 }),
});

const historyArb: fc.Arbitrary<PaymentMailHistory> = fc.record({
  eventName: fc.array(fc.constantFrom(...NAME_CHARS), { maxLength: 8 }),
  guestName: fc.constantFrom("山田花子", "森 由紀"),
  billing: fc.option(billingArb, { nil: null }),
  paid: fc.oneof(fc.constant("billing" as const), amountArb),
  received: fc.oneof(fc.constant("all" as const), amountArb),
  paidMethod: fc.constantFrom(...PAID_METHODS),
  paidAt: fc.integer({ min: EPOCH_MIN, max: EPOCH_MAX }),
  invitationUrl: fc.constantFrom(
    "https://example.com/i/token123",
    "https://lull.example/i/abc",
  ),
});

/** calcBilling が返す形: 小計 = 単価 × 人数、合計 = 小計の和 */
function billingOf(g: BillingGen): Billing {
  const attendanceSubtotal = g.attendanceFee * g.attendeeCount;
  const afterPartySubtotal = g.afterPartyFee * g.afterPartyCount;
  return {
    ...g,
    attendanceSubtotal,
    afterPartySubtotal,
    total: attendanceSubtotal + afterPartySubtotal,
  };
}

function inputOf(h: PaymentMailHistory) {
  const billing = h.billing ? billingOf(h.billing) : null;
  const paidAmount = h.paid === "billing" ? (billing?.total ?? 0) : h.paid;
  const receivedAmount =
    h.received === "all" ? paidAmount : Math.min(h.received, paidAmount);
  return {
    eventName: h.eventName.join(""),
    guestName: h.guestName,
    receivedAmount,
    paidAmount,
    paidMethod: h.paidMethod,
    paidAt: h.paidAt,
    invitationUrl: h.invitationUrl,
    billing,
  };
}

// ============================================================
// モデル（法則の文をそのまま書く）
// ============================================================

/** 支払い方法のラベル（受付と管理画面で見せる言葉） */
const METHOD_LABELS: Record<PaidMethod, string> = {
  stripe: "カード",
  cash: "現金",
  electronic: "受付で電子決済",
  manual: "振込など",
};

/** CR/LF/Tab の連なりを 1 つの空白にして前後を trim */
const safeName = (name: string) => name.replace(/[\r\n\t]+/g, " ").trim();

/** 3 桁ごとのカンマと「 円」 */
const yen = (n: number) => `${String(n).replace(/\B(?=(\d{3})+$)/g, ",")} 円`;

/** UTC に 9 時間足した「YYYY/MM/DD HH:mm」 */
function jst(ts: number) {
  const d = new Date(ts + 9 * 3600_000);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}/${two(d.getUTCMonth() + 1)}/${two(d.getUTCDate())} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
}

function expectedBreakdown(h: PaymentMailHistory): string[] | null {
  const input = inputOf(h);
  const b = input.billing;
  if (!b || b.total !== input.paidAmount) return null;
  if (!(b.attendanceSubtotal > 0 && b.afterPartySubtotal > 0)) return null;
  return [
    `- 参加費: ${yen(b.attendanceFee)} × ${b.attendeeCount}名 = ${yen(b.attendanceSubtotal)}`,
    `- 懇親会費: ${yen(b.afterPartyFee)} × ${b.afterPartyCount}名 = ${yen(b.afterPartySubtotal)}`,
  ];
}

function expectedPayment(h: PaymentMailHistory): string[] {
  const input = inputOf(h);
  return [
    `- 受領額: ${yen(input.receivedAmount)}`,
    `- お支払い方法: ${METHOD_LABELS[input.paidMethod]}`,
    `- 受領日時: ${jst(input.paidAt)}`,
    ...(input.paidAmount !== input.receivedAmount
      ? [`- 受領済みの合計: ${yen(input.paidAmount)}`]
      : []),
  ];
}

// ============================================================
// 観測
// ============================================================

/** 見出しの次の行から空行の手前まで。見出しが無ければ null */
function section(lines: string[], heading: string): string[] | null {
  const start = lines.indexOf(heading);
  if (start < 0) return null;
  const rest = lines.slice(start + 1);
  const end = rest.indexOf("");
  return end < 0 ? rest : rest.slice(0, end);
}

function drive(
  h: PaymentMailHistory,
  observe: (checkpoint: string, value: unknown) => void,
): void {
  try {
    const input = inputOf(h);
    const mail = buildPaymentCompletedMail(input);
    const lines = mail.text.split("\n");
    observe("subject", mail.subject);
    // リード文は宛名・空行の次の行
    observe(
      "leadNamesEvent",
      lines[2]?.includes(`「${safeName(input.eventName)}」`) ?? false,
    );
    observe("payment", section(lines, "■ お支払い"));
    observe("breakdown", section(lines, "■ 内訳"));
  } catch (error) {
    observe("error", error instanceof Error ? error.message : error);
  }
}

const STATES = {
  controlInName: "会の名前に CR/LF/Tab がある",
  partial: "差額のお支払い",
  breakdown: "内訳が載る",
  mismatch: "請求合計が受領合計とずれる",
  oneSubtotal: "小計が片方だけ",
} as const;

function reached(h: PaymentMailHistory): string[] {
  const input = inputOf(h);
  const b = input.billing;
  const states: string[] = [];
  if (/[\r\n\t]/.test(input.eventName)) states.push(STATES.controlInName);
  if (input.paidAmount !== input.receivedAmount) states.push(STATES.partial);
  if (expectedBreakdown(h)) states.push(STATES.breakdown);
  if (b && b.total !== input.paidAmount) states.push(STATES.mismatch);
  if (
    b &&
    b.total === input.paidAmount &&
    b.attendanceSubtotal > 0 !== b.afterPartySubtotal > 0
  )
    states.push(STATES.oneSubtotal);
  return states;
}

const BOTH: BillingGen = {
  attendanceFee: 500,
  attendeeCount: 2,
  afterPartyFee: 1000,
  afterPartyCount: 2,
};

const CONSTRUCTED = [
  {
    name: "改行とタブを含む会の名前",
    enters: [STATES.controlInName],
    build: (g: PaymentMailHistory): PaymentMailHistory => ({
      ...g,
      eventName: ["\r", "\n", "春", "\t", "\t", "会", " ", "\n"],
    }),
  },
  {
    name: "差額 1,000 円で合計 3,000 円",
    enters: [STATES.partial],
    build: (g: PaymentMailHistory): PaymentMailHistory => ({
      ...g,
      billing: BOTH,
      paid: "billing",
      received: 1000,
    }),
  },
  {
    name: "内訳が両方ある 3,000 円",
    enters: [STATES.breakdown],
    build: (g: PaymentMailHistory): PaymentMailHistory => ({
      ...g,
      billing: BOTH,
      paid: "billing",
      received: "all",
    }),
  },
  {
    name: "請求 3,000 円に受領 2,000 円",
    enters: [STATES.mismatch],
    build: (g: PaymentMailHistory): PaymentMailHistory => ({
      ...g,
      billing: BOTH,
      paid: 2000,
    }),
  },
  {
    name: "参加費だけの請求",
    enters: [STATES.oneSubtotal],
    build: (g: PaymentMailHistory): PaymentMailHistory => ({
      ...g,
      billing: { ...BOTH, afterPartyCount: 0 },
      paid: "billing",
    }),
  },
];

const reachedIn =
  (enters: ReadonlyArray<string>) => (h: Parameters<typeof reached>[0]) =>
    reached(h).filter((s) => enters.includes(s));

function histories(enters: ReadonlyArray<string>) {
  return {
    arbitrary: historyArb,
    states: [...enters],
    runs: 150,
    fixedSeeds: [20261205],
    // 宣言した状態だけを enters に残し、一つも残らない history は外す
    constructed: CONSTRUCTED.map((c) => ({
      ...c,
      enters: c.enters.filter((s) => enters.includes(s)),
    })).filter((c) => c.enters.length > 0),
  };
}

oracleProperty({
  id: "payment-completed-mail-M1-event-name",
  law: {
    statement:
      "すべての会の名前について、件名は会の名前の CR/LF/Tab の連なりを 1 つの空白にして前後を trim したものを「」に入れる。本文のリード文の会の名前も同じ",
    authority: `src/lib/emails/payment-completed.ts のコメント「subject ヘッダのヘッダーインジェクション対策と、本文中の表示崩れ防止」、消した payment-completed.test.ts の「件名・本文からイベント名の CR/LF/Tab を除去する」。${DECISION}: M1 を採用`,
    limits:
      "件名の前置きと結びの文言は既存の件名どおり。U+2028・VT・FF は落とさない（未決）。会の名前は 9 種の文字の 8 文字まで",
  },
  owns: ["src/lib/emails/payment-completed.ts#buildPaymentCompletedMail"],
  histories: histories([STATES.controlInName]),
  model: (h) =>
    [
      [
        "subject",
        `[Lull]「${safeName(h.eventName.join(""))}」のお支払いを承りました`,
      ],
      ["leadNamesEvent", true],
    ] as const,
  reached: reachedIn([STATES.controlInName]),
  driver: drive,
  check: (_h, observations, expected) => checkAll("M1", observations, expected),
  calibrations: [
    {
      name: "件名に改行が残る",
      law: "M1",
      history: { constructed: "改行とタブを含む会の名前" },
      corrupt: (trace) =>
        corrupt(
          trace,
          "subject",
          "[Lull]「\r\n春\t\t会 \n」のお支払いを承りました",
        ),
    },
  ],
});

oracleProperty({
  id: "payment-completed-mail-M2-payment",
  law: {
    statement:
      "すべての入力について、お支払い欄に受領額、支払い方法のラベル、受領日時（JST）を載せる。「受領済みの合計」は受領合計が今回の額と違うときだけ載る",
    authority: `src/lib/emails/payment-completed.ts PaymentCompletedMailInput の JSDoc「今回を含む受領の合計。差額決済で 2 回目以降なら receivedAmount より大きい」とコメント「差額のお支払いでは、これまでの分を含めた合計も添える」、消した payment-completed.test.ts の「受領日時を JST で表示する」。${DECISION}: M2 を採用`,
    limits:
      "金額は 0 以上の整数。受領日時は 1952 年以降（JST が +9 時間で固定の範囲）",
  },
  owns: ["src/lib/emails/payment-completed.ts#buildPaymentCompletedMail"],
  histories: histories([STATES.partial]),
  model: (h) => [["payment", expectedPayment(h)]] as const,
  reached: reachedIn([STATES.partial]),
  driver: drive,
  check: (_h, observations, expected) => checkAll("M2", observations, expected),
  calibrations: [
    {
      name: "差額でも合計を載せない",
      law: "M2",
      history: { constructed: "差額 1,000 円で合計 3,000 円" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "payment" && Array.isArray(o.value)
            ? { ...o, value: o.value.slice(0, 3) }
            : o,
        ),
    },
  ],
});

oracleProperty({
  id: "payment-completed-mail-M3-breakdown",
  law: {
    statement:
      "すべての入力について、内訳は請求合計が受領合計と一致し、参加費と懇親会費の小計が両方 0 より大きいときだけ載り、載るときは各小計の単価・人数・小計を出す",
    authority: `src/lib/emails/payment-completed.ts のコメント「内訳は受領の合計と一致するときだけ」「内訳が 1 行だけなら受領額の再掲にしかならないので出さない」。${DECISION}: M3 を採用`,
    limits: "請求は calcBilling の形（小計 = 単価 × 人数、合計 = 小計の和）",
  },
  owns: ["src/lib/emails/payment-completed.ts#buildPaymentCompletedMail"],
  histories: histories([STATES.breakdown, STATES.mismatch, STATES.oneSubtotal]),
  model: (h) => [["breakdown", expectedBreakdown(h)]] as const,
  reached: reachedIn([STATES.breakdown, STATES.mismatch, STATES.oneSubtotal]),
  driver: drive,
  check: (_h, observations, expected) => checkAll("M3", observations, expected),
  calibrations: [
    {
      name: "ずれた請求でも内訳を載せる",
      law: "M3",
      history: { constructed: "請求 3,000 円に受領 2,000 円" },
      corrupt: (trace) =>
        corrupt(trace, "breakdown", [
          "- 参加費: 500 円 × 2名 = 1,000 円",
          "- 懇親会費: 1,000 円 × 2名 = 2,000 円",
        ]),
    },
  ],
});
