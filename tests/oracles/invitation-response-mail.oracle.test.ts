/*
 * この oracle は、招待への回答のメールが、出欠と前回の回答に合った件名とリード文を
 * 選び、回答内容・請求・支払い案内を正しい条件で載せることを保証する。見るのは
 * buildInvitationResponseMail の件名と、本文のリード文と「■ 回答内容」「■ ご請求」
 * 「■ お支払い」の欄。対象は src/lib/emails/invitation-response.ts。
 *
 * ```ts
 * // 欠席の回答: 「- 発表会: 欠席」が載り、同伴者・懇親会・請求の欄は出ない
 * // 入金済み: お支払い欄は「確認済み」の種類の案内だけで、案内文（paymentNote）は出ない
 * ```
 *
 * 間違えやすいのは支払い案内。入金済み、未入金で事前払い、それ以外（当日払い・
 * 未設定）の 3 種類があり、案内文は未入金のときだけ添える。種類が 3 つに分かれる
 * ことは兄弟の入力と比べて見て、どの種類かは種類ごとの目印の語（「確認済み」
 * 「オンラインで支払う」「当日」）で見る。
 *
 * 動く部品は 5 つある。会の名前、出欠と前回の回答、同伴者と懇親会の回答、請求
 * （calcBilling が返す形）、支払いの設定（方法・案内文・入金済みか）。
 *
 * 法則は 3 つ。
 * I1：すべての入力について、件名は M1 と同じ扱いの会の名前を「」で含み、出席と欠席で
 *     違う件名になる。件名は本文の「- 発表会:」と同じ出欠の言葉（出席・欠席）を使い、
 *     件名にも本文にも「辞退」は出ない。リード文は会の名前を同じ扱いで含み、前回が
 *     未回答かどうかで 2 種類に分かれ、回答済みのときだけ「更新」と書く。
 * I2：すべての入力について、回答内容に発表会の出欠、名前、メールを載せる。同伴者
 *     （無ければ「なし」）は出席のときだけ。懇親会の行は出席で懇親会の回答がある
 *     ときだけ。会場は参加で会場があるときだけ、開始時刻はあれば添える。
 * I3：すべての入力について、請求欄は請求合計が 0 より大きいときだけ載り、小計が
 *     0 より大きい行と合計を出す。支払い案内は入金済み、未入金で事前払い、それ以外の
 *     3 種類で、入金済みは「確認済み」、事前払いは「オンラインで支払う」の導線、
 *     それ以外は「当日」を書き、事前払い以外は導線を出さない。案内文は未入金で
 *     空でないときだけ載る。
 *
 * 履歴は、会の名前を文字の並びで、出欠・前回の回答・支払いの設定を全組み合わせから、
 * 同伴者を 0〜3 人、懇親会を null か回答で作る。請求は calcBilling の形に限り、
 * 欠席なら人数は 0。種類の区別は、driver が同じ入力の出欠・前回の回答・支払いの
 * 設定だけを替えた兄弟を作って比べる。
 *
 * 限界：リード文・支払い案内は目印の語だけを見て、文の残りと締めの文言は見ない。件名の前置きは
 * 支払い完了のメールと空白の有無が揃っていない（未決）。宛名と招待状の URL を
 * 載せることは法則にない。
 */
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import fc from "fast-check";
import type {
  AfterPartyAttendance,
  InvitationStatus,
  PaymentMethod,
} from "../../src/db/schema";
import {
  buildInvitationResponseMail,
  type InvitationResponseMailInput,
} from "../../src/lib/emails/invitation-response";
import type { Billing } from "../../src/lib/payment";

const DECISION =
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05";
const WIDENED =
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-06: 種類の区別に加えて、種類ごとに約束する中身（出欠の言葉、更新の明示、支払いの導線の有無）まで見るよう広げる";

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

type BillingGen = {
  attendanceFee: number;
  companionCount: number;
  afterPartyFee: number;
  afterPartyCount: number;
};

type AfterPartyGen = {
  attendance: AfterPartyAttendance;
  totalCount: number;
  venue: string | null;
  startTime: string | null;
};

type ResponseMailHistory = {
  eventName: string[];
  guestName: string;
  attendance: "accepted" | "declined";
  prevStatus: InvitationStatus;
  companionNames: string[];
  afterParty: AfterPartyGen | null;
  billing: BillingGen | null;
  paymentMethod: PaymentMethod | null;
  paymentNote: string | null;
  /** "omit" は渡さない（既定は未入金） */
  paid: boolean | "omit";
};

const feeArb = fc.oneof(
  fc.constantFrom(0, 500, 3000),
  fc.integer({ min: 0, max: 20_000 }),
);

const historyArb: fc.Arbitrary<ResponseMailHistory> = fc.record({
  eventName: fc.array(fc.constantFrom(...NAME_CHARS), { maxLength: 8 }),
  guestName: fc.constantFrom("山田花子", "森 由紀"),
  attendance: fc.constantFrom("accepted" as const, "declined" as const),
  prevStatus: fc.constantFrom(
    "pending" as const,
    "accepted" as const,
    "declined" as const,
  ),
  companionNames: fc.array(fc.constantFrom("山田太郎", "森 葵", "a"), {
    maxLength: 3,
  }),
  afterParty: fc.option(
    fc.record({
      attendance: fc.constantFrom("attending" as const, "declined" as const),
      totalCount: fc.integer({ min: 1, max: 5 }),
      venue: fc.option(fc.constantFrom("公民館", "カフェ 森"), { nil: null }),
      startTime: fc.option(fc.constantFrom("18:00", "19:30"), { nil: null }),
    }),
    { nil: null },
  ),
  billing: fc.option(
    fc.record({
      attendanceFee: feeArb,
      companionCount: fc.integer({ min: 0, max: 3 }),
      afterPartyFee: feeArb,
      afterPartyCount: fc.integer({ min: 0, max: 4 }),
    }),
    { nil: null },
  ),
  paymentMethod: fc.constantFrom(null, "prepaid" as const, "onsite" as const),
  paymentNote: fc.constantFrom(null, "", "振込先は受付でお伝えします。"),
  paid: fc.constantFrom(true, false, "omit" as const),
});

/** calcBilling が返す形。欠席なら人数は 0 */
function billingOf(
  g: BillingGen,
  attendance: ResponseMailHistory["attendance"],
): Billing {
  const accepted = attendance === "accepted";
  const attendeeCount = accepted ? 1 + g.companionCount : 0;
  const afterPartyCount = accepted ? g.afterPartyCount : 0;
  const attendanceSubtotal = g.attendanceFee * attendeeCount;
  const afterPartySubtotal = g.afterPartyFee * afterPartyCount;
  return {
    attendanceFee: g.attendanceFee,
    attendeeCount,
    attendanceSubtotal,
    afterPartyFee: g.afterPartyFee,
    afterPartyCount,
    afterPartySubtotal,
    total: attendanceSubtotal + afterPartySubtotal,
  };
}

function inputOf(h: ResponseMailHistory): InvitationResponseMailInput {
  return {
    eventName: h.eventName.join(""),
    guestName: h.guestName,
    guestEmail: "guest@example.com",
    attendance: h.attendance,
    prevStatus: h.prevStatus,
    companionNames: h.companionNames,
    invitationUrl: "https://example.com/i/token123",
    afterParty: h.afterParty,
    billing: h.billing ? billingOf(h.billing, h.attendance) : null,
    paymentMethod: h.paymentMethod,
    paymentNote: h.paymentNote,
    ...(h.paid === "omit" ? {} : { paid: h.paid }),
  };
}

// ============================================================
// モデル（法則の文をそのまま書く）
// ============================================================

const safeName = (name: string) => name.replace(/[\r\n\t]+/g, " ").trim();

const yen = (n: number) => `${String(n).replace(/\B(?=(\d{3})+$)/g, ",")} 円`;

function expectedResponse(h: ResponseMailHistory): string[] {
  const accepted = h.attendance === "accepted";
  const rows = [
    `- 発表会: ${accepted ? "出席" : "欠席"}`,
    `- お名前: ${h.guestName}`,
    "- メール: guest@example.com",
  ];
  if (!accepted) return rows;
  rows.push(
    `- 同伴者: ${h.companionNames.length > 0 ? h.companionNames.join("、") : "なし"}`,
  );
  const ap = h.afterParty;
  if (!ap) return rows;
  if (ap.attendance !== "attending") return [...rows, "- 懇親会: 不参加"];
  rows.push(`- 懇親会: 参加（${ap.totalCount}名）`);
  if (ap.venue)
    rows.push(
      `- 懇親会会場: ${ap.venue}${ap.startTime ? ` ${ap.startTime}〜` : ""}`,
    );
  return rows;
}

function billingTotal(h: ResponseMailHistory): number {
  return h.billing ? billingOf(h.billing, h.attendance).total : 0;
}

function expectedBilling(h: ResponseMailHistory): string[] | null {
  if (!h.billing) return null;
  const b = billingOf(h.billing, h.attendance);
  if (!(b.total > 0)) return null;
  return [
    ...(b.attendanceSubtotal > 0
      ? [
          `- 参加費: ${yen(b.attendanceFee)} × ${b.attendeeCount}名 = ${yen(b.attendanceSubtotal)}`,
        ]
      : []),
    ...(b.afterPartySubtotal > 0
      ? [
          `- 懇親会費: ${yen(b.afterPartyFee)} × ${b.afterPartyCount}名 = ${yen(b.afterPartySubtotal)}`,
        ]
      : []),
    `- 合計: ${yen(b.total)}`,
  ];
}

/** 0 = 入金済み、1 = 未入金で事前払い、2 = それ以外 */
const guideKind = (h: Pick<ResponseMailHistory, "paid" | "paymentMethod">) =>
  h.paid === true ? 0 : h.paymentMethod === "prepaid" ? 1 : 2;

/** 種類ごとの目印: 入金済みは確認済み、事前払いはオンラインの導線、それ以外は当日 */
const GUIDE_MARKS = [
  { confirmed: true, online: false, onsite: false },
  { confirmed: false, online: true, onsite: false },
  { confirmed: false, online: false, onsite: true },
] as const;

function expectedPayment(h: ResponseMailHistory) {
  if (!(billingTotal(h) > 0)) return null;
  return {
    kinds: [0, 1, 2],
    kind: guideKind(h),
    marks: GUIDE_MARKS[guideKind(h)],
    note: h.paid !== true && h.paymentNote ? [h.paymentNote] : [],
  };
}

// ============================================================
// 観測
// ============================================================

function section(lines: string[], heading: string): string[] | null {
  const start = lines.indexOf(heading);
  if (start < 0) return null;
  const rest = lines.slice(start + 1);
  const end = rest.indexOf("");
  return end < 0 ? rest : rest.slice(0, end);
}

const linesOf = (input: InvitationResponseMailInput) =>
  buildInvitationResponseMail(input).text.split("\n");

/** 値の並びを「最初に同じ値が出た位置」の並びにする。種類の分かれ方だけが残る */
const classes = (values: ReadonlyArray<unknown>) =>
  values.map((v) => values.indexOf(v));

const ATTENDANCE_WORDS = ["出席", "欠席"] as const;

const GUIDE_SIBLINGS = [
  { paid: true, paymentMethod: "prepaid" },
  { paid: false, paymentMethod: "prepaid" },
  { paid: false, paymentMethod: "onsite" },
] as const;

function drive(
  h: ResponseMailHistory,
  observe: (checkpoint: string, value: unknown) => void,
): void {
  try {
    const input = inputOf(h);
    const mail = buildInvitationResponseMail(input);
    const lines = mail.text.split("\n");
    const quoted = `「${safeName(input.eventName)}」`;

    // I1: 件名とリード文（リード文は宛名・空行の次の行）
    const flipped = buildInvitationResponseMail({
      ...input,
      attendance: h.attendance === "accepted" ? "declined" : "accepted",
    });
    observe("subjectNamesEvent", mail.subject.includes(quoted));
    observe("subjectByAttendance", mail.subject !== flipped.subject);
    observe("leadNamesEvent", lines[2]?.includes(quoted) ?? false);
    observe("leadSaysUpdate", lines[2]?.includes("更新") ?? false);
    observe(
      "subjectWords",
      ATTENDANCE_WORDS.filter((w) => mail.subject.includes(w)),
    );
    observe(
      "bodyWords",
      ATTENDANCE_WORDS.filter((w) =>
        (lines.find((l) => l.startsWith("- 発表会: ")) ?? "").includes(w),
      ),
    );
    observe(
      "saysJitai",
      mail.subject.includes("辞退") || mail.text.includes("辞退"),
    );
    observe(
      "leadByPrev",
      classes(
        (["pending", "accepted", "declined"] as const).map(
          (prevStatus) => linesOf({ ...input, prevStatus })[2],
        ),
      ),
    );

    // I2・I3
    observe("response", section(lines, "■ 回答内容"));
    observe("billing", section(lines, "■ ご請求"));
    const payment = section(lines, "■ お支払い");
    if (!payment) {
      observe("payment", null);
    } else {
      const guides = GUIDE_SIBLINGS.map(
        (s) => section(linesOf({ ...input, ...s }), "■ お支払い")?.[0],
      );
      observe("payment", {
        kinds: classes(guides.map((g) => g ?? null)),
        kind: payment[0] === undefined ? null : guides.indexOf(payment[0]),
        marks: {
          confirmed: payment[0]?.includes("確認済み") ?? false,
          online: payment.some((l) => l.includes("オンラインで支払う")),
          onsite: payment[0]?.includes("当日") ?? false,
        },
        note: payment.slice(1),
      });
    }
  } catch (error) {
    observe("error", error instanceof Error ? error.message : error);
  }
}

const STATES = {
  declined: "欠席",
  updated: "前回の回答を更新",
  noCompanion: "同伴者なしで出席",
  venueWithTime: "懇親会に参加し会場と開始時刻がある",
  venueNoTime: "懇親会の会場だけある",
  apDeclined: "懇親会に不参加",
  billed: "請求がある",
  oneSubtotal: "請求の小計が片方だけ",
  paid: "入金済み",
  paidOmitted: "入金済みかを渡さない",
  prepaidNote: "未入金の事前払いで案内文がある",
  emptyNote: "案内文が空文字列",
} as const;

function reached(h: ResponseMailHistory): string[] {
  const states: string[] = [];
  const accepted = h.attendance === "accepted";
  const ap = h.afterParty;
  if (!accepted) states.push(STATES.declined);
  if (h.prevStatus !== "pending") states.push(STATES.updated);
  if (accepted && h.companionNames.length === 0)
    states.push(STATES.noCompanion);
  if (accepted && ap?.attendance === "attending" && ap.venue) {
    states.push(ap.startTime ? STATES.venueWithTime : STATES.venueNoTime);
  }
  if (accepted && ap?.attendance === "declined") states.push(STATES.apDeclined);
  const total = billingTotal(h);
  if (total > 0) {
    states.push(STATES.billed);
    const b = billingOf(h.billing as BillingGen, h.attendance);
    if (b.attendanceSubtotal > 0 !== b.afterPartySubtotal > 0)
      states.push(STATES.oneSubtotal);
    if (h.paid === true) states.push(STATES.paid);
    if (h.paid === "omit") states.push(STATES.paidOmitted);
    if (h.paid !== true && h.paymentMethod === "prepaid" && h.paymentNote)
      states.push(STATES.prepaidNote);
    if (h.paymentNote === "") states.push(STATES.emptyNote);
  }
  return states;
}

const BILLING: BillingGen = {
  attendanceFee: 500,
  companionCount: 1,
  afterPartyFee: 1000,
  afterPartyCount: 2,
};

const accepted = (g: ResponseMailHistory): ResponseMailHistory => ({
  ...g,
  attendance: "accepted",
});

const CONSTRUCTED = [
  {
    name: "欠席に更新",
    enters: [STATES.declined, STATES.updated],
    build: (g: ResponseMailHistory): ResponseMailHistory => ({
      ...g,
      attendance: "declined",
      prevStatus: "accepted",
    }),
  },
  {
    name: "同伴者なしで出席",
    enters: [STATES.noCompanion],
    build: (g: ResponseMailHistory): ResponseMailHistory => ({
      ...accepted(g),
      companionNames: [],
    }),
  },
  {
    name: "懇親会に参加し公民館 18:00",
    enters: [STATES.venueWithTime],
    build: (g: ResponseMailHistory): ResponseMailHistory => ({
      ...accepted(g),
      afterParty: {
        attendance: "attending",
        totalCount: 2,
        venue: "公民館",
        startTime: "18:00",
      },
    }),
  },
  {
    name: "懇親会の会場だけ",
    enters: [STATES.venueNoTime],
    build: (g: ResponseMailHistory): ResponseMailHistory => ({
      ...accepted(g),
      afterParty: {
        attendance: "attending",
        totalCount: 1,
        venue: "公民館",
        startTime: null,
      },
    }),
  },
  {
    name: "懇親会に不参加",
    enters: [STATES.apDeclined],
    build: (g: ResponseMailHistory): ResponseMailHistory => ({
      ...accepted(g),
      afterParty: {
        attendance: "declined",
        totalCount: 1,
        venue: "公民館",
        startTime: "18:00",
      },
    }),
  },
  {
    name: "参加費だけの請求",
    enters: [STATES.billed, STATES.oneSubtotal],
    build: (g: ResponseMailHistory): ResponseMailHistory => ({
      ...accepted(g),
      billing: { ...BILLING, afterPartyCount: 0 },
    }),
  },
  {
    name: "入金済みで案内文あり",
    enters: [STATES.billed, STATES.paid],
    build: (g: ResponseMailHistory): ResponseMailHistory => ({
      ...accepted(g),
      billing: BILLING,
      paid: true,
      paymentMethod: "prepaid",
      paymentNote: "振込先は受付でお伝えします。",
    }),
  },
  {
    name: "未入金の事前払いで案内文あり",
    enters: [STATES.billed, STATES.prepaidNote],
    build: (g: ResponseMailHistory): ResponseMailHistory => ({
      ...accepted(g),
      billing: BILLING,
      paid: false,
      paymentMethod: "prepaid",
      paymentNote: "振込先は受付でお伝えします。",
    }),
  },
  {
    name: "入金済みかを渡さず案内文あり",
    enters: [STATES.billed, STATES.paidOmitted],
    build: (g: ResponseMailHistory): ResponseMailHistory => ({
      ...accepted(g),
      billing: BILLING,
      paid: "omit",
      paymentNote: "振込先は受付でお伝えします。",
    }),
  },
  {
    name: "案内文が空",
    enters: [STATES.billed, STATES.emptyNote],
    build: (g: ResponseMailHistory): ResponseMailHistory => ({
      ...accepted(g),
      billing: BILLING,
      paid: false,
      paymentNote: "",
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
  id: "invitation-response-mail-I1-subject-lead",
  law: {
    statement:
      "すべての入力について、件名は M1 と同じ扱いの会の名前を「」で含み、出席と欠席で違う件名になる。件名は本文の「- 発表会:」と同じ出欠の言葉（出席・欠席）を使い、件名にも本文にも「辞退」は出ない。リード文は会の名前を同じ扱いで含み、前回が未回答かどうかで 2 種類に分かれ、回答済みのときだけ「更新」と書く",
    authority: `src/lib/emails/invitation-response.ts のコメント「subject ヘッダのヘッダーインジェクション対策と、本文中の表示崩れ防止」、消した invitation-response.test.ts の「件名と本文を「欠席」でそろえる」。${DECISION}: I1 を採用。${WIDENED}`,
    limits:
      "件名とリード文は出欠の言葉・「辞退」・「更新」の有無だけを見て、文の残りは見ない。件名の前置き「[Lull] 「」と支払い完了の「[Lull]「」の揃いは未決",
  },
  owns: ["src/lib/emails/invitation-response.ts#buildInvitationResponseMail"],
  histories: histories([STATES.declined, STATES.updated]),
  model: (h) =>
    [
      ["subjectNamesEvent", true],
      ["subjectByAttendance", true],
      ["leadNamesEvent", true],
      ["leadByPrev", [0, 1, 1]],
      ["leadSaysUpdate", h.prevStatus !== "pending"],
      ["subjectWords", [h.attendance === "accepted" ? "出席" : "欠席"]],
      ["bodyWords", [h.attendance === "accepted" ? "出席" : "欠席"]],
      ["saysJitai", false],
    ] as const,
  reached: reachedIn([STATES.declined, STATES.updated]),
  driver: drive,
  check: (_h, observations, expected) => checkAll("I1", observations, expected),
  calibrations: [
    {
      name: "更新でも初回と同じリード文",
      law: "I1",
      history: { constructed: "欠席に更新" },
      corrupt: (trace) => corrupt(trace, "leadByPrev", [0, 0, 0]),
    },
    {
      name: "欠席の件名に出席と書く",
      law: "I1",
      history: { constructed: "欠席に更新" },
      corrupt: (trace) => corrupt(trace, "subjectWords", ["出席"]),
    },
    {
      name: "更新なのに更新と書かない",
      law: "I1",
      history: { constructed: "欠席に更新" },
      corrupt: (trace) => corrupt(trace, "leadSaysUpdate", false),
    },
  ],
});

oracleProperty({
  id: "invitation-response-mail-I2-response",
  law: {
    statement:
      "すべての入力について、回答内容に発表会の出欠、名前、メールを載せる。同伴者（無ければ「なし」）は出席のときだけ。懇親会の行は出席で懇親会の回答があるときだけ。会場は参加で会場があるときだけ、開始時刻はあれば添える",
    authority: `src/lib/emails/invitation-response.ts InvitationResponseMailInput の JSDoc「懇親会の回答（懇親会が無効・未回答なら null）」、消した invitation-response.test.ts の「懇親会未回答（null）なら懇親会の行が出ない」。${DECISION}: I2 を採用`,
    limits: "同伴者は 3 人まで。会場と開始時刻は 2 通りずつ",
  },
  owns: ["src/lib/emails/invitation-response.ts#buildInvitationResponseMail"],
  histories: histories([
    STATES.declined,
    STATES.noCompanion,
    STATES.venueWithTime,
    STATES.venueNoTime,
    STATES.apDeclined,
  ]),
  model: (h) => [["response", expectedResponse(h)]] as const,
  reached: reachedIn([
    STATES.declined,
    STATES.noCompanion,
    STATES.venueWithTime,
    STATES.venueNoTime,
    STATES.apDeclined,
  ]),
  driver: drive,
  check: (_h, observations, expected) => checkAll("I2", observations, expected),
  calibrations: [
    {
      name: "同伴者なしの行を落とす",
      law: "I2",
      history: { constructed: "同伴者なしで出席" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "response" && Array.isArray(o.value)
            ? {
                ...o,
                value: o.value.filter(
                  (line: string) => !line.startsWith("- 同伴者"),
                ),
              }
            : o,
        ),
    },
  ],
});

oracleProperty({
  id: "invitation-response-mail-I3-billing-payment",
  law: {
    statement:
      "すべての入力について、請求欄は請求合計が 0 より大きいときだけ載り、小計が 0 より大きい行と合計を出す。支払い案内は入金済み、未入金で事前払い、それ以外の 3 種類で、入金済みは「確認済み」、事前払いは「オンラインで支払う」の導線、それ以外は「当日」を書き、事前払い以外は導線を出さない。案内文は未入金で空でないときだけ載る",
    authority: `src/lib/emails/invitation-response.ts InvitationResponseMailInput の JSDoc「請求内訳（total 0 なら支払い案内は出さない）」「入金記録済みか（記録済みなら支払い導線の案内を出さない）」。${DECISION}: I3 を採用。${WIDENED}`,
    limits:
      "請求は calcBilling の形で、欠席なら人数 0。支払い案内は目印の語（確認済み・オンラインで支払う・当日）だけを見る",
  },
  owns: ["src/lib/emails/invitation-response.ts#buildInvitationResponseMail"],
  histories: histories([
    STATES.billed,
    STATES.oneSubtotal,
    STATES.paid,
    STATES.paidOmitted,
    STATES.prepaidNote,
    STATES.emptyNote,
  ]),
  model: (h) =>
    [
      ["billing", expectedBilling(h)],
      ["payment", expectedPayment(h)],
    ] as const,
  reached: reachedIn([
    STATES.billed,
    STATES.oneSubtotal,
    STATES.paid,
    STATES.paidOmitted,
    STATES.prepaidNote,
    STATES.emptyNote,
  ]),
  driver: drive,
  check: (_h, observations, expected) => checkAll("I3", observations, expected),
  calibrations: [
    {
      name: "入金済みでも案内文を載せる",
      law: "I3",
      history: { constructed: "入金済みで案内文あり" },
      corrupt: (trace) =>
        corrupt(trace, "payment", {
          kinds: [0, 1, 2],
          kind: 0,
          marks: GUIDE_MARKS[0],
          note: ["振込先は受付でお伝えします。"],
        }),
    },
    {
      name: "事前払いに当日払いの案内を出す",
      law: "I3",
      history: { constructed: "未入金の事前払いで案内文あり" },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "payment" && o.value && typeof o.value === "object"
            ? { ...o, value: { ...o.value, marks: GUIDE_MARKS[2] } }
            : o,
        ),
    },
  ],
});
