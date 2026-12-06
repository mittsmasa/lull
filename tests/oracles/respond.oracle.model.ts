/*
 * respond.oracle.db.test.ts のモデル。本番（src/）は import しない（禁止パターン B4）。
 * 請求額は payment.oracle.model の billing（法則 L1〜L3 のモデル）を借りる。
 * 1 件の招待に回答を重ね、法則 R1〜R5 の文から、各回答の結果（通る・どの理由で
 * 断られるか）と、そのあとの招待・同伴者・受領の行・expire の呼び出しを出す。
 */
import { billing } from "./payment.oracle.model";

export type EventStatus = "draft" | "published" | "ongoing" | "finished";
export type Status = "pending" | "accepted" | "declined";
export type AfterParty = "attending" | "declined" | null;
export type Method = "prepaid" | "onsite" | null;

/** 生成する受領の行。stripe なら固有の Checkout セッション ID を持つ */
export type RowSeed = {
  amount: number;
  voided: boolean;
  stripe: boolean;
};

/** 生成する回答 */
export type Answer = {
  /** unknown は存在しない token で回答する */
  target: "own" | "unknown";
  attendance: "accepted" | "declined";
  /** 同伴者ごとの懇親会の参加希望。長さが同伴者数。null は希望を送らない（不参加と同じ） */
  companions: ReadonlyArray<boolean | null>;
  afterParty: AfterParty;
  method: Method;
  /** 招待に保存されたのとは別のメールアドレスを送る */
  otherEmail: boolean;
};

export type RespondHistory = {
  event: {
    status: EventStatus;
    attendanceFee: number;
    afterPartyEnabled: boolean;
    afterPartyFee: number;
    /** null は無制限 */
    seats: number | null;
    stripe: boolean;
    expireFails: boolean;
  };
  invitation: {
    status: Status;
    invalidated: boolean;
    companions: ReadonlyArray<boolean>;
    afterParty: AfterParty;
    method: Method;
    checkedIn: boolean;
    /** none: 無し、fresh: どの行にも無い ID、row0: 0 行目の受領の ID */
    session: "none" | "fresh" | "row0";
  };
  rows: ReadonlyArray<RowSeed>;
  answers: ReadonlyArray<Answer>;
};

export const GUEST_NAME = "ゲスト";
export const GUEST_EMAIL = "guest@example.com";
export const OTHER_EMAIL = "other@example.com";
export const FRESH_SESSION = "cs_fresh";
export const rowSession = (k: number) => `cs_row${k}`;
/** 各回答の時刻（driver が Date をこの値に合わせる）。添字 1 が最初の回答 */
export const answerTime = (i: number) => 1_800_000_000_000 + i * 60_000;
export const SEEDED_RESPONDED_AT = 1;
export const SEEDED_CHECKED_IN_AT = 5;

export type Companion = { name: string; afterParty: boolean };

/** 招待の観測できる状態 */
export type Inv = {
  status: Status;
  guestName: string | null;
  guestEmail: string | null;
  afterParty: AfterParty;
  method: Method;
  checkedIn: boolean;
  checkedInAt: number | null;
  sessionId: string | null;
  respondedAt: number | null;
  /** 名前の昇順 */
  companions: ReadonlyArray<Companion>;
};

export type Row = {
  amount: number;
  voided: boolean;
  checkoutSessionId: string | null;
};

/**
 * 回答の結果。fields は fieldErrors のキーと文言。文言が "*" のキーは、
 * 入力の誤り（R1 の 5 段目）でキーだけが決まっているもの
 */
export type Outcome =
  | { kind: "ok" }
  | {
      kind: "refused";
      error: string;
      code: "seat_full" | null;
      fields: Readonly<Record<string, string>> | null;
      /** 断った段（R1 の表の何段目か。0 は招待が見つからない） */
      rung: number;
    };

/** resolve が出す計画。招待の初期状態は回答の状態と矛盾しない形に直してある */
export type RespondPlan = {
  event: RespondHistory["event"];
  initial: Inv;
  invalidated: boolean;
  rows: ReadonlyArray<Row>;
  answers: ReadonlyArray<Answer>;
};

export type StepExpectation = {
  outcome: Outcome | null;
  inv: Inv;
  rows: ReadonlyArray<Row>;
  /** この回答で呼ばれる expire の引数 */
  expired: ReadonlyArray<string>;
  /** R2: この回答が請求の下限で断られるか */
  floorRefused: boolean;
  /** 下限の判定まで進んだ回答の、今の請求額・受領の合計・新しい請求額 */
  bill: Bill | null;
};

export type Bill = { current: number; paid: number; total: number };

export const MESSAGES = {
  notFound: "招待が見つかりません",
  locked: "この招待は変更できません",
  invalid: "この招待リンクは無効です",
  draft: "現在準備中です",
  finished: "この招待リンクは期限切れです",
  closed: "回答の変更期間は終了しました",
  input: "入力内容を確認してください",
  emailLocked: "メールアドレスは変更できません",
  afterPartyMissing: "懇親会の参加可否を選択してください",
  floor:
    "ご請求額が減る変更は、こちらの画面では承れません。恐れ入りますが招待者・主催者へお問い合わせいただくか、当日受付でご相談ください",
  methodMissing: "お支払い方法を選択してください",
  prepaidOff: "オンライン決済は現在ご利用いただけません",
  seatFull: "満席のため出席回答を受け付けられません",
  declineCompanions: "欠席の場合、同伴者は入力できません",
  declineAfterParty: "欠席の場合、懇親会には参加できません",
} as const;

const byName = (a: Companion, b: Companion) => (a.name < b.name ? -1 : 1);

/** 招待の初期状態。未回答・欠席は同伴者・懇親会・支払い方法・来場を持たない */
export function resolveRespond(history: RespondHistory): RespondPlan {
  const { invitation: seed } = history;
  const accepted = seed.status === "accepted";
  const responded = seed.status !== "pending";
  const rows: Row[] = history.rows.map((r, k) => ({
    amount: r.amount,
    voided: r.voided,
    checkoutSessionId: r.stripe ? rowSession(k) : null,
  }));
  const sessionId =
    seed.session === "fresh"
      ? FRESH_SESSION
      : seed.session === "row0"
        ? (rows[0]?.checkoutSessionId ?? FRESH_SESSION)
        : null;
  return {
    event: history.event,
    invalidated: seed.invalidated,
    rows,
    answers: history.answers,
    initial: {
      status: seed.status,
      guestName: responded ? GUEST_NAME : null,
      guestEmail: responded ? GUEST_EMAIL : null,
      afterParty: accepted ? seed.afterParty : null,
      method: accepted ? seed.method : null,
      checkedIn: accepted && seed.checkedIn,
      checkedInAt: accepted && seed.checkedIn ? SEEDED_CHECKED_IN_AT : null,
      sessionId,
      respondedAt: responded ? SEEDED_RESPONDED_AT : null,
      companions: accepted
        ? seed.companions
            .map((afterParty, k) => ({ name: `既存${k}`, afterParty }))
            .sort(byName)
        : [],
    },
  };
}

type Settings = Pick<
  RespondHistory["event"],
  "attendanceFee" | "afterPartyEnabled" | "afterPartyFee"
>;

function totalOf(
  settings: Settings,
  status: Status,
  afterParty: AfterParty,
  companions: ReadonlyArray<boolean>,
): number {
  return billing(settings, {
    status,
    companionCount: companions.length,
    afterPartyAttendance: afterParty,
    afterPartyCompanionCount: companions.filter(Boolean).length,
  }).total;
}

const refuse = (
  rung: number,
  error: string,
  fields: Record<string, string> | null = null,
  code: "seat_full" | null = null,
): Outcome => ({ kind: "refused", error, code, fields, rung });

type Decision = {
  outcome: Outcome;
  /** 通ったときの新しい状態 */
  next: Inv | null;
  floorRefused: boolean;
  bill: Bill | null;
};

/** R1〜R3: 1 つの回答の結果と、通ったときの新しい状態 */
function decide(plan: RespondPlan, inv: Inv, a: Answer, i: number): Decision {
  const { event } = plan;
  let bill: Bill | null = null;
  const done = (outcome: Outcome): Decision => ({
    outcome,
    next: null,
    floorRefused: outcome.kind === "refused" && outcome.rung === 8,
    bill,
  });
  if (a.target === "unknown") return done(refuse(0, MESSAGES.notFound));
  // R1 の 1 段目: 無効化は段階より先。出席の招待は「変更できません」
  if (plan.invalidated)
    return done(
      refuse(1, inv.status === "accepted" ? MESSAGES.locked : MESSAGES.invalid),
    );
  if (event.status === "draft") return done(refuse(2, MESSAGES.draft));
  if (event.status === "finished") return done(refuse(3, MESSAGES.finished));
  // 4 段目: 回答済みの変更は公開中だけ（未回答は公開中・開催中で受け付ける）
  if (inv.status !== "pending" && event.status !== "published")
    return done(refuse(4, MESSAGES.closed));
  // 5 段目: 入力の誤り。誤りのあるキーを並べる（重なったときにどれを返すかは check が許す集合で見る）
  const fields: Record<string, string> = {};
  if (a.companions.length > 4) fields.companions = "*";
  if (a.attendance === "declined" && a.companions.length > 0)
    fields.companions ??= MESSAGES.declineCompanions;
  if (a.attendance === "declined" && a.afterParty === "attending")
    fields.afterPartyAttendance = MESSAGES.declineAfterParty;
  if (Object.keys(fields).length > 0)
    return done(refuse(5, MESSAGES.input, fields));
  const email = a.otherEmail ? OTHER_EMAIL : GUEST_EMAIL;
  // 6 段目: 回答済みならメールアドレスは変えられない
  if (inv.status !== "pending" && inv.guestEmail !== email)
    return done(
      refuse(6, MESSAGES.input, { guestEmail: MESSAGES.emailLocked }),
    );
  // R3: 懇親会の回答は、出席かつ懇親会が有効な会でだけ残る
  const accepted = a.attendance === "accepted";
  const afterParty = accepted && event.afterPartyEnabled ? a.afterParty : null;
  // 7 段目
  if (accepted && event.afterPartyEnabled && afterParty === null)
    return done(
      refuse(7, MESSAGES.input, {
        afterPartyAttendance: MESSAGES.afterPartyMissing,
      }),
    );
  // R3: 本人が懇親会に参加しないなら、同伴者も参加しない
  const companions = accepted
    ? a.companions.map((wants) => afterParty === "attending" && wants === true)
    : [];
  const total = totalOf(event, a.attendance, afterParty, companions);
  // 8 段目 = R2: 今の請求額と、取消されていない受領の合計の大きい方を下回れない
  const current = totalOf(
    event,
    inv.status,
    inv.afterParty,
    inv.companions.map((c) => c.afterParty),
  );
  const paid = plan.rows
    .filter((r) => !r.voided)
    .reduce((sum, r) => sum + r.amount, 0);
  bill = { current, paid, total };
  if (total < Math.max(current, paid)) return done(refuse(8, MESSAGES.floor));
  // 9 段目。請求 0 なら支払い方法は問わず、保存もしない（R3）
  if (total > 0 && a.method === null)
    return done(
      refuse(9, MESSAGES.input, { paymentMethod: MESSAGES.methodMissing }),
    );
  if (total > 0 && a.method === "prepaid" && !event.stripe)
    return done(
      refuse(9, MESSAGES.input, { paymentMethod: MESSAGES.prepaidOff }),
    );
  // 10 段目: 招待が 1 件だけの会なので、残りの席はいつも座席数（座席 oracle Z1）
  if (accepted && event.seats !== null && 1 + companions.length > event.seats)
    return done(refuse(10, MESSAGES.seatFull, null, "seat_full"));
  // R5: どの受領の行（取消済みも）にも無いセッション ID は消す
  const unpaid =
    inv.sessionId !== null &&
    !plan.rows.some((r) => r.checkoutSessionId === inv.sessionId);
  return {
    outcome: { kind: "ok" },
    floorRefused: false,
    bill,
    next: {
      status: a.attendance,
      guestName: GUEST_NAME,
      guestEmail: email,
      afterParty,
      method: total > 0 ? a.method : null,
      // R3: 欠席は来場記録を戻す
      checkedIn: accepted ? inv.checkedIn : false,
      checkedInAt: accepted ? inv.checkedInAt : null,
      sessionId: unpaid ? null : inv.sessionId,
      respondedAt: answerTime(i),
      companions: companions
        .map((afterParty, k) => ({ name: `同伴${k + 1}`, afterParty }))
        .sort(byName),
    },
  };
}

/** 開始状態と、各回答のあとの期待値を並べる（添字 0 が開始状態） */
export function expectedRespond(plan: RespondPlan): StepExpectation[] {
  let inv = plan.initial;
  const out: StepExpectation[] = [
    {
      outcome: null,
      inv,
      rows: plan.rows,
      expired: [],
      floorRefused: false,
      bill: null,
    },
  ];
  plan.answers.forEach((a, k) => {
    const d = decide(plan, inv, a, k + 1);
    // R5: 消したセッション ID は、Stripe が有効なら expire する
    const expired =
      d.next &&
      inv.sessionId !== null &&
      d.next.sessionId === null &&
      plan.event.stripe
        ? [inv.sessionId]
        : [];
    // R1: 断られた回答は何も変えない。R4: 受領の行はいつも同じ
    inv = d.next ?? inv;
    out.push({
      outcome: d.outcome,
      inv,
      rows: plan.rows,
      expired,
      floorRefused: d.floorRefused,
      bill: d.bill,
    });
  });
  return out;
}
