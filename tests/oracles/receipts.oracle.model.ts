/*
 * receipts.oracle.db.test.ts と checkout.oracle.db.test.ts のモデル。本番（src/）は import しない。
 * 招待 1 件の「台帳（payments の行）」「保存中のセッション ID」と、Stripe 側の
 * 「セッションの表」を持ち、法則 R1〜R9 の文から、各操作の結果とそのあとの状態を出す。
 * 請求の計算は payment.oracle.model.ts の billing（L1〜L3）を使い、ここでは書き直さない。
 */
import { billing } from "./payment.oracle.model";

export type Actor = "organizer" | "performer" | "outsider";
export type EventStatus = "draft" | "published" | "ongoing" | "finished";
export type Fees = {
  attendanceFee: number;
  afterPartyEnabled: boolean;
  afterPartyFee: number;
};
/** 回答。同伴者は本人が懇親会に参加するときだけ全員参加する */
export type Answer = {
  status: "pending" | "accepted" | "declined";
  companions: number;
  afterParty: boolean;
};

/** webhook が記録まで進まないリクエストの種類 */
export type RefusedWebhook =
  | "unconfigured"
  | "noSignature"
  | "badSignature"
  | "failedType"
  | "otherType";
/** 次の Stripe 呼び出しを 1 回だけ失敗させる指示 */
export type FailOp =
  | "retrieveError"
  | "retrieveMissing"
  | "expireError"
  | "expireAlready"
  | "createError";
export type DeliverVia = "webhook" | "async" | "confirm" | "confirmBogus";
/** 招待に保存された支払い方法。onsite は当日支払いの廃止前に回答した招待 */
export type PaymentMethod = "prepaid" | "onsite";

/**
 * 生成する操作。pick はその時点の候補から選ぶ番号（候補が無ければ操作を落とす）。
 * foreign なら、この会の操作で別の会の招待の id を渡す（招待状からの生成は token で
 * 引くので、いつもこの招待）
 */
export type ReceiptAction =
  /** ゲストの回答が変わる（請求が動く） */
  | { type: "answer"; accept: boolean; companions: number; afterParty: boolean }
  /** Checkout セッションの生成。guest は招待状、onsite は受付の決済 QR */
  | { type: "create"; via: "guest" | "onsite"; actor: Actor; foreign: boolean }
  /** ゲストが Stripe で払う。settle なら確定、そうでなければ確定待ち（complete・unpaid） */
  | { type: "pay"; pick: number; settle: boolean }
  /** セッションの受領を届ける。webhook / async は webhook、confirm は招待状の確認 */
  | { type: "deliver"; via: DeliverVia; pick: number }
  /** 受付の確認（保存中のセッションを問い合わせる） */
  | { type: "check"; actor: Actor; foreign: boolean }
  | { type: "webhookRefused"; kind: RefusedWebhook; pick: number }
  | { type: "mark"; actor: Actor; foreign: boolean }
  | { type: "onsite"; actor: Actor; foreign: boolean }
  | { type: "unmark"; actor: Actor; foreign: boolean }
  /** 受付が QR で招待を検索する */
  | { type: "lookup"; actor: Actor }
  | { type: "fail"; op: FailOp }
  /** 同時に押す。receive は当日受領と手動記録、deliver は webhook と招待状の確認 */
  | { type: "race"; kind: "receive" | "deliver"; pick: number };

export type ReceiptHistory = {
  fees: Fees;
  answer: Answer;
  status: EventStatus;
  /** 無効化した招待で始める（回答は変えられない） */
  invalidated: boolean;
  email: boolean;
  stripe: boolean;
  paymentMethod: PaymentMethod;
  actions: ReadonlyArray<ReceiptAction>;
};

/** resolve が出す、対象を決めた操作 */
export type ReceiptStep =
  | { type: "answer"; answer: Answer }
  | { type: "create"; via: "guest" | "onsite"; actor: Actor; foreign: boolean }
  | { type: "pay"; session: string; settle: boolean }
  | { type: "deliver"; via: DeliverVia; session: string }
  | { type: "check"; actor: Actor; foreign: boolean }
  | { type: "webhookRefused"; kind: RefusedWebhook; session: string }
  | { type: "mark"; actor: Actor; foreign: boolean }
  | { type: "onsite"; actor: Actor; foreign: boolean }
  | { type: "unmark"; actor: Actor; foreign: boolean }
  | { type: "lookup"; actor: Actor }
  | { type: "fail"; op: FailOp }
  | { type: "race"; kind: "receive" }
  | { type: "race"; kind: "deliver"; session: string };

export type ReceiptPlan = Omit<ReceiptHistory, "actions"> & {
  steps: ReadonlyArray<ReceiptStep>;
};

/** 手動記録と当日受領が同時に走ったとき、どちらが行を足すかは決まらない */
export type Method = "stripe" | "manual" | "electronic" | "manualOrElectronic";
export type Row = {
  amount: number;
  method: Method;
  session: string | null;
  voided: boolean;
};
export type Line = { unitAmount: number; quantity: number };
export type SessionOwner = "self" | "other" | "missing";
export type Session = {
  id: string;
  owner: SessionOwner;
  status: "open" | "expired" | "complete" | "missing";
  paid: boolean;
  amount: number;
  lines: ReadonlyArray<Line>;
};
export type Mail = { amount: number; total: number | null; breakdown: boolean };

/** 受付が返す受領（取消を除いた合計と一覧、現請求額、支払い方法） */
export type Payment = {
  billingTotal: number;
  paymentMethod: PaymentMethod;
  paidAmount: number;
  receipts: ReadonlyArray<{
    amount: number;
    method: Method;
    session: string | null;
  }>;
};

export type CreateResult = { url: string } | { paid: true } | { error: string };
/** 受付の決済 QR。open は url、paid は受領、それ以外は code（checkout_unavailable は理由の文） */
export type OnsiteCreateResult =
  | { code: "open"; url: string }
  | { code: "paid"; payment: Payment }
  | { code: string; error: string | null };
/** 同時に押した 2 つの結果。onsite は code、mark はエラー文（通れば null） */
export type RaceReceive = {
  onsite: string;
  mark: string | null;
  method: "manual" | "electronic" | null;
};

/** 操作の結果。受付の action は code、それ以外は戻り値を写した形 */
export type Outcome =
  | { kind: "create"; result: CreateResult }
  | { kind: "onsiteCreate"; result: OnsiteCreateResult }
  | { kind: "confirm"; paid: boolean }
  | { kind: "webhook"; status: number }
  | { kind: "reception"; code: string; payment: Payment | null }
  /** 受付の検索。通れば受領と懇親会（参加・人数）を返す */
  | {
      kind: "lookup";
      code: string;
      payment: Payment | null;
      afterParty: AfterParty | null;
    }
  | { kind: "admin"; error: string | null }
  | { kind: "raceReceive"; allowed: ReadonlyArray<RaceReceive> }
  | { kind: "raceDeliver"; webhook: number; paid: boolean }
  | { kind: "none" };

export type AfterParty = {
  attendance: "attending" | "declined" | null;
  count: number;
};

/** この会のもう 1 つの招待の受領（足した順）と、保存中のセッション ID */
export type OtherInvitation = {
  receipts: ReadonlyArray<{ session: string | null; voided: boolean }>;
  stored: string | null;
};

export type ReceiptExpectation = {
  outcome: Outcome;
  rows: ReadonlyArray<Row>;
  stored: string | null;
  sessions: ReadonlyArray<Session>;
  other: OtherInvitation;
  /** この操作で送られた決済完了メール */
  mails: ReadonlyArray<Mail>;
  /** 操作のあとの請求額 */
  billingTotal: number;
};

// ============================================================
// 文面（本番のエラー文・URL。法則が観測として語る値）
// ============================================================

export const MSG = {
  stripeOff: "オンライン決済は現在ご利用いただけません",
  invalidated: "この招待ではお支払いいただけません",
  notAccepting: "現在お支払いを受け付けていません",
  alreadyPaid: "すでにお支払い済みです",
  nothing: "お支払いいただく金額はありません",
  minimum: "オンライン決済は 50 円以上のお支払いでご利用いただけます",
  processing:
    "お支払いの確認処理中です。しばらくしてからページを再読み込みしてください",
  unavailable: "決済ページを開けませんでした。時間をおいて再試行してください",
  forbidden: "権限がありません",
  noBilling: "請求額がないため入金を記録できません",
  fullyPaid: "すでに全額受領済みです。変更するには先に解除してください",
  noRecord: "入金記録がありません",
  notFound: "招待が見つかりません",
} as const;

/** Stripe の最低請求額（JPY） */
export const MINIMUM = 50;
export const OTHER_SESSION = "cs_other";
export const UNKNOWN_SESSION = "cs_unknown";
export const BOGUS_SESSION = "pi_bogus";
export const sessionUrl = (id: string) => `https://checkout.stripe.test/${id}`;
/** モックの create が付ける ID（生成に成功した順に 1, 2, …） */
export const createdId = (n: number) => `cs_${n}`;

/** 別の招待のセッションと、存在しない招待のセッション。どちらも確定済み */
export const FOREIGN_SESSIONS: ReadonlyArray<Session> = [
  {
    id: OTHER_SESSION,
    owner: "other",
    status: "complete",
    paid: true,
    amount: 700,
    lines: [],
  },
  {
    id: UNKNOWN_SESSION,
    owner: "missing",
    status: "complete",
    paid: true,
    amount: 700,
    lines: [],
  },
];

// ============================================================
// 世界
// ============================================================

type Fail = {
  retrieve: "error" | "missing" | null;
  expire: "error" | "already" | null;
  create: boolean;
};
type World = {
  answer: Answer;
  rows: ReadonlyArray<Row>;
  stored: string | null;
  sessions: ReadonlyArray<Session>;
  other: OtherInvitation;
  created: number;
  fail: Fail;
};
type Constants = Omit<ReceiptHistory, "actions" | "answer">;

function initialWorld(answer: Answer): World {
  return {
    answer,
    rows: [],
    stored: null,
    sessions: FOREIGN_SESSIONS,
    // 現金の受領が 1 行ある（driver が置く行と同じ）
    other: { receipts: [{ session: null, voided: false }], stored: null },
    created: 0,
    fail: { retrieve: null, expire: null, create: false },
  };
}

export function billOf(fees: Fees, answer: Answer) {
  return billing(fees, {
    status: answer.status,
    companionCount: answer.companions,
    afterPartyAttendance:
      answer.status === "accepted"
        ? answer.afterParty
          ? "attending"
          : "declined"
        : null,
    afterPartyCompanionCount: answer.afterParty ? answer.companions : 0,
  });
}

const live = (rows: ReadonlyArray<Row>) => rows.filter((r) => !r.voided);
/** R3: 受領合計は取消していない行の和 */
const paidOf = (rows: ReadonlyArray<Row>) =>
  live(rows).reduce((sum, r) => sum + r.amount, 0);
/** R1: 取消した行も、そのセッションを記録済みとして数える */
const recorded = (rows: ReadonlyArray<Row>, id: string) =>
  rows.some((r) => r.session === id);

function paymentOf(c: Constants, w: World): Payment {
  return {
    billingTotal: billOf(c.fees, w.answer).total,
    paymentMethod: c.paymentMethod,
    paidAmount: paidOf(w.rows),
    receipts: live(w.rows).map(({ amount, method, session }) => ({
      amount,
      method,
      session,
    })),
  };
}

const setSession = (w: World, id: string, next: Partial<Session>): World => ({
  ...w,
  sessions: w.sessions.map((s) => (s.id === id ? { ...s, ...next } : s)),
});
const sessionOf = (w: World, id: string) => w.sessions.find((s) => s.id === id);

type Effect = { world: World; mails: Mail[] };

/**
 * R1 / R7: paid なセッションの受領を記録する。expectSelf は招待状・受付からの呼び出し
 * （別の招待のセッションは記録しない）。settled は「記録済みとみなせるか」
 */
function record(
  c: Constants,
  w: World,
  s: Session,
  expectSelf: boolean,
): Effect & { settled: boolean } {
  const none = { world: w, mails: [], settled: false };
  if (s.status !== "complete" || !s.paid) return none;
  if (expectSelf && s.owner !== "self") return none;
  if (s.owner === "missing") return none;
  if (s.owner === "other") {
    const { receipts } = w.other;
    const other = receipts.some((x) => x.session === s.id)
      ? w.other
      : {
          receipts: [...receipts, { session: s.id, voided: false }],
          stored: s.id,
        };
    return { world: { ...w, other }, mails: [], settled: true };
  }
  if (recorded(w.rows, s.id)) return { ...none, settled: true };
  const rows = [
    ...w.rows,
    {
      amount: s.amount,
      method: "stripe" as const,
      session: s.id,
      voided: false,
    },
  ];
  const mails: Mail[] = [];
  if (c.email) {
    // R7: 受領額はこの行。合計は今回を含む有効な行の和で、今回だけなら出さない。
    // 内訳は合計が請求と一致し、参加費と懇親会費の両方に小計があるときだけ
    const bill = billOf(c.fees, w.answer);
    const total = paidOf(rows);
    mails.push({
      amount: s.amount,
      total: total === s.amount ? null : total,
      breakdown:
        total === bill.total &&
        bill.attendanceSubtotal > 0 &&
        bill.afterPartySubtotal > 0,
    });
  }
  return { world: { ...w, rows, stored: s.id }, mails, settled: true };
}

/** R6: Stripe にセッションを問い合わせる。失敗の指示があればここで使い切る */
function retrieve(
  w: World,
  id: string,
): {
  world: World;
  session: Session | null;
  error: "error" | "missing" | null;
} {
  const fail = w.fail.retrieve;
  const consumed = { ...w, fail: { ...w.fail, retrieve: null } };
  if (fail === "error")
    return { world: consumed, session: null, error: "error" };
  if (fail === "missing") {
    // 存在しないと答えたセッションは、Stripe 側でも消えたものとして扱う
    return {
      world: setSession(consumed, id, { status: "missing" }),
      session: null,
      error: "missing",
    };
  }
  const s = sessionOf(w, id);
  if (!s || s.status === "missing")
    return { world: w, session: null, error: "missing" };
  return { world: w, session: s, error: null };
}

/** 招待状・受付の確認。Stripe が無いか Checkout の ID でなければ問い合わせない */
function sync(c: Constants, w: World, id: string): Effect & { paid: boolean } {
  if (!c.stripe || !id.startsWith("cs_"))
    return { world: w, mails: [], paid: false };
  const got = retrieve(w, id);
  if (!got.session) return { world: got.world, mails: [], paid: false };
  const r = record(c, got.world, got.session, true);
  return { world: r.world, mails: r.mails, paid: r.settled };
}

/** R4 / R5 / R6: Checkout セッションの生成（招待状と受付の共通部分） */
function createSession(
  c: Constants,
  w: World,
): Effect & { result: CreateResult } {
  const fail = (error: string, world = w) => ({
    world,
    mails: [],
    result: { error },
  });
  if (!c.stripe) return fail(MSG.stripeOff);
  if (c.invalidated) return fail(MSG.invalidated);
  if (c.status !== "published" && c.status !== "ongoing")
    return fail(MSG.notAccepting);
  const bill = billOf(c.fees, w.answer);
  const paid = paidOf(w.rows);
  const due = Math.max(0, bill.total - paid);
  if (due <= 0) return fail(paid > 0 ? MSG.alreadyPaid : MSG.nothing);
  if (due < MINIMUM) return fail(MSG.minimum);

  let world = w;
  // R5: 保存中で、まだ記録していないセッションだけを見る
  const pending = w.stored && !recorded(w.rows, w.stored) ? w.stored : null;
  if (pending) {
    const got = retrieve(world, pending);
    world = got.world;
    if (got.error === "error") return fail(MSG.unavailable, world);
    const old = got.session;
    if (old?.status === "complete") {
      const r = record(c, world, old, true);
      if (r.settled)
        return { world: r.world, mails: r.mails, result: { paid: true } };
      return fail(MSG.processing, world);
    }
    if (old?.status === "open") {
      const expire = world.fail.expire;
      world = { ...world, fail: { ...world.fail, expire: null } };
      if (expire === "error") return fail(MSG.unavailable, world);
      world = setSession(world, pending, { status: "expired" });
    }
  }
  if (world.fail.create) {
    return fail(MSG.unavailable, {
      ...world,
      fail: { ...world.fail, create: false },
    });
  }
  // R4: 受領 0 なら参加費と懇親会費の明細（0 の行は除く）、受領ありなら差額 1 行
  const lines: Line[] =
    paid > 0
      ? [{ unitAmount: due, quantity: 1 }]
      : [
          { unitAmount: bill.attendanceFee, quantity: bill.attendeeCount },
          { unitAmount: bill.afterPartyFee, quantity: bill.afterPartyCount },
        ].filter((l) => l.unitAmount > 0 && l.quantity > 0);
  const id = createdId(world.created + 1);
  world = {
    ...world,
    created: world.created + 1,
    stored: id,
    sessions: [
      ...world.sessions,
      { id, owner: "self", status: "open", paid: false, amount: due, lines },
    ],
  };
  return { world, mails: [], result: { url: sessionUrl(id) } };
}

/** R9: 受付の action のガード。通れば null */
function receptionGuard(
  c: Constants,
  actor: Actor,
  foreign: boolean,
): string | null {
  if (actor === "outsider") return "forbidden";
  if (c.status !== "ongoing") return "not_receivable";
  if (foreign) return "not_found";
  if (c.invalidated) return "invalidated";
  return null;
}

/** R10: 受付の検索。権限、開催状況、無効化、回答の順に断る */
function lookupGuard(c: Constants, w: World, actor: Actor): string | null {
  if (actor === "outsider") return "forbidden";
  if (c.status !== "ongoing" && c.status !== "finished") return "not_started";
  if (c.invalidated) return "invalidated";
  if (w.answer.status !== "accepted") return w.answer.status;
  return null;
}

/**
 * R10: 懇親会の参加と人数。参加なら本人と同伴者全員（同伴者は本人と同じに答える）。
 * 人数は請求と同じ数で、懇親会が無効なら回答が残っていても 0
 */
function afterPartyOf(fees: Fees, answer: Answer): AfterParty {
  if (answer.status !== "accepted") return { attendance: null, count: 0 };
  if (!answer.afterParty) return { attendance: "declined", count: 0 };
  return {
    attendance: "attending",
    count: fees.afterPartyEnabled ? 1 + answer.companions : 0,
  };
}

/** R2: 当日受領。通れば残額ちょうどの行を足す */
function onsiteReceive(c: Constants, w: World, actor: Actor, foreign: boolean) {
  const guard = receptionGuard(c, actor, foreign);
  if (guard) return { code: guard, world: w };
  const bill = billOf(c.fees, w.answer);
  const paid = paidOf(w.rows);
  if (bill.total <= 0) return { code: "nothing_to_receive", world: w };
  if (paid >= bill.total) return { code: "already_paid", world: w };
  const row: Row = {
    amount: bill.total - paid,
    method: "electronic",
    session: null,
    voided: false,
  };
  return { code: "ok", world: { ...w, rows: [...w.rows, row] } };
}

/** R2: 手動記録。通れば残額ちょうどの行を足す */
function mark(c: Constants, w: World, actor: Actor, foreign: boolean) {
  if (actor !== "organizer") return { error: MSG.forbidden, world: w };
  if (foreign) return { error: MSG.notFound, world: w };
  const bill = billOf(c.fees, w.answer);
  if (bill.total <= 0) return { error: MSG.noBilling, world: w };
  const due = Math.max(0, bill.total - paidOf(w.rows));
  if (due <= 0) return { error: MSG.fullyPaid, world: w };
  const row: Row = {
    amount: due,
    method: "manual",
    session: null,
    voided: false,
  };
  return { error: null, world: { ...w, rows: [...w.rows, row] } };
}

function step(
  c: Constants,
  w: World,
  s: ReceiptStep,
): { outcome: Outcome; world: World; mails: Mail[] } {
  const done = (outcome: Outcome, world = w, mails: Mail[] = []) => ({
    outcome,
    world,
    mails,
  });
  switch (s.type) {
    case "answer":
      return done({ kind: "none" }, { ...w, answer: s.answer });
    case "pay":
      return done(
        { kind: "none" },
        setSession(w, s.session, { status: "complete", paid: s.settle }),
      );
    case "fail": {
      const fail = { ...w.fail };
      if (s.op === "retrieveError") fail.retrieve = "error";
      if (s.op === "retrieveMissing") fail.retrieve = "missing";
      if (s.op === "expireError") fail.expire = "error";
      if (s.op === "expireAlready") fail.expire = "already";
      if (s.op === "createError") fail.create = true;
      return done({ kind: "none" }, { ...w, fail });
    }
    case "create": {
      if (s.via === "guest") {
        const r = createSession(c, w);
        return done({ kind: "create", result: r.result }, r.world, r.mails);
      }
      const guard =
        receptionGuard(c, s.actor, s.foreign) ??
        (w.answer.status !== "accepted" ? "not_accepted" : null);
      if (guard)
        return done({
          kind: "onsiteCreate",
          result: { code: guard, error: null },
        });
      const r = createSession(c, w);
      const result: OnsiteCreateResult =
        "url" in r.result
          ? { code: "open", url: r.result.url }
          : "paid" in r.result
            ? { code: "paid", payment: paymentOf(c, r.world) }
            : { code: "checkout_unavailable", error: r.result.error };
      return done({ kind: "onsiteCreate", result }, r.world, r.mails);
    }
    case "deliver": {
      if (s.via === "webhook" || s.via === "async") {
        if (!c.stripe) return done({ kind: "webhook", status: 503 });
        // webhook はペイロードのセッションをそのまま使う（Stripe に問い合わせない）
        const session = sessionOf(w, s.session);
        const r = session ? record(c, w, session, false) : null;
        return done({ kind: "webhook", status: 200 }, r?.world, r?.mails);
      }
      const id = s.via === "confirmBogus" ? BOGUS_SESSION : s.session;
      // 記録済みのセッションは Stripe に問い合わせず paid
      if (recorded(w.rows, id)) return done({ kind: "confirm", paid: true });
      const r = sync(c, w, id);
      return done({ kind: "confirm", paid: r.paid }, r.world, r.mails);
    }
    case "check": {
      const guard = receptionGuard(c, s.actor, s.foreign);
      if (guard) return done({ kind: "reception", code: guard, payment: null });
      const r: Effect =
        w.stored && !recorded(w.rows, w.stored)
          ? sync(c, w, w.stored)
          : { world: w, mails: [] };
      return done(
        { kind: "reception", code: "ok", payment: paymentOf(c, r.world) },
        r.world,
        r.mails,
      );
    }
    case "webhookRefused": {
      // R8: 未設定は 503、署名なし・不正は 400、対象外の種類は 200。どれも記録しない
      if (!c.stripe || s.kind === "unconfigured")
        return done({ kind: "webhook", status: 503 });
      if (s.kind === "noSignature" || s.kind === "badSignature")
        return done({ kind: "webhook", status: 400 });
      return done({ kind: "webhook", status: 200 });
    }
    case "mark": {
      const r = mark(c, w, s.actor, s.foreign);
      return done({ kind: "admin", error: r.error }, r.world);
    }
    case "onsite": {
      const r = onsiteReceive(c, w, s.actor, s.foreign);
      return done(
        {
          kind: "reception",
          code: r.code,
          payment: r.code === "ok" ? paymentOf(c, r.world) : null,
        },
        r.world,
      );
    }
    case "lookup": {
      const guard = lookupGuard(c, w, s.actor);
      if (guard)
        return done({
          kind: "lookup",
          code: guard,
          payment: null,
          afterParty: null,
        });
      return done({
        kind: "lookup",
        code: "found",
        payment: paymentOf(c, w),
        afterParty: afterPartyOf(c.fees, w.answer),
      });
    }
    case "unmark": {
      if (s.actor !== "organizer")
        return done({ kind: "admin", error: MSG.forbidden });
      if (s.foreign) return done({ kind: "admin", error: MSG.notFound });
      if (live(w.rows).length === 0)
        return done({ kind: "admin", error: MSG.noRecord });
      // R3: 有効な行すべてを取り消す。前に取り消した行はそのまま
      return done(
        { kind: "admin", error: null },
        { ...w, rows: w.rows.map((r) => ({ ...r, voided: true })) },
      );
    }
    case "race": {
      if (s.kind === "deliver") {
        // 同じセッションを webhook と招待状の確認から同時に届ける
        const session = sessionOf(w, s.session);
        if (!c.stripe || !session)
          return done({ kind: "raceDeliver", webhook: 503, paid: false });
        const r = record(c, w, session, true);
        return done(
          { kind: "raceDeliver", webhook: 200, paid: r.settled },
          r.world,
          r.mails,
        );
      }
      // 主催者が当日受領と手動記録を同時に押す
      const onsite = onsiteReceive(c, w, "organizer", false);
      const manual = mark(c, w, "organizer", false);
      if (onsite.code === "ok" && manual.error === null) {
        // どちらも通れる状態なら、行を足すのはどちらか 1 つ（どちらかは決まらない）
        const added = onsite.world.rows[onsite.world.rows.length - 1];
        return done(
          {
            kind: "raceReceive",
            allowed: [
              { onsite: "ok", mark: MSG.fullyPaid, method: "electronic" },
              { onsite: "already_paid", mark: null, method: "manual" },
            ],
          },
          {
            ...w,
            rows: [...w.rows, { ...added, method: "manualOrElectronic" }],
          },
        );
      }
      // 当日受領がガードで断られるときは、手動記録だけが走る
      return done(
        {
          kind: "raceReceive",
          allowed: [
            {
              onsite: onsite.code,
              mark: manual.error,
              method: manual.error === null ? "manual" : null,
            },
          ],
        },
        manual.world,
      );
    }
  }
}

// ============================================================
// resolve と期待値
// ============================================================

const constantsOf = (h: Omit<ReceiptHistory, "actions">): Constants => ({
  fees: h.fees,
  status: h.status,
  invalidated: h.invalidated,
  email: h.email,
  stripe: h.stripe,
  paymentMethod: h.paymentMethod,
});

/** 無効化した招待は出席のままではない（未回答か欠席） */
export function startAnswer(h: Omit<ReceiptHistory, "actions">): Answer {
  return h.invalidated && h.answer.status === "accepted"
    ? { ...h.answer, status: "declined" }
    : h.answer;
}

/** 生成した操作を、その時点の世界で対象の決まった操作に直す。候補の無い操作は落とす */
export function resolveReceipts(history: ReceiptHistory): ReceiptPlan {
  const c = constantsOf(history);
  const answer = startAnswer(history);
  let w = initialWorld(answer);
  const steps: ReceiptStep[] = [];
  const pick = <T>(n: number, list: ReadonlyArray<T>) =>
    list.length === 0 ? null : list[n % list.length];
  for (const a of history.actions) {
    let s: ReceiptStep | null = null;
    switch (a.type) {
      case "answer":
        if (!c.invalidated)
          s = {
            type: "answer",
            answer: {
              status: a.accept ? "accepted" : "declined",
              companions: a.accept ? a.companions : 0,
              afterParty: a.accept && a.afterParty,
            },
          };
        break;
      case "pay": {
        const target = pick(
          a.pick,
          w.sessions.filter(
            (x) =>
              x.owner === "self" &&
              (x.status === "open" ||
                (a.settle && x.status === "complete" && !x.paid)),
          ),
        );
        if (target) s = { type: "pay", session: target.id, settle: a.settle };
        break;
      }
      case "deliver": {
        const confirm = a.via === "confirm" || a.via === "confirmBogus";
        const target = pick(
          a.pick,
          w.sessions.filter((x) => confirm || x.status === "complete"),
        );
        if (target) s = { type: "deliver", via: a.via, session: target.id };
        break;
      }
      case "webhookRefused": {
        const target = pick(
          a.pick,
          w.sessions.filter((x) => x.status === "complete"),
        );
        if (target)
          s = { type: "webhookRefused", kind: a.kind, session: target.id };
        break;
      }
      case "race": {
        if (a.kind === "receive") {
          s = { type: "race", kind: "receive" };
          break;
        }
        // 確認が Stripe に問い合わせるかは到着順で変わるので、失敗の指示が残る間は走らせない
        if (w.fail.retrieve !== null) break;
        const target = pick(
          a.pick,
          w.sessions.filter(
            (x) => x.owner === "self" && x.status === "complete" && x.paid,
          ),
        );
        if (target) s = { type: "race", kind: "deliver", session: target.id };
        break;
      }
      case "create":
        s = { ...a, foreign: a.via === "onsite" && a.foreign };
        break;
      case "check":
      case "mark":
      case "onsite":
      case "unmark":
      case "lookup":
      case "fail":
        s = a;
        break;
    }
    if (s === null) continue;
    steps.push(s);
    w = step(c, w, s).world;
  }
  const { actions: _actions, ...rest } = history;
  return { ...rest, answer, steps };
}

/** 開始状態と、各操作のあとの期待値を並べる（添字 0 が開始状態） */
export function expectedReceipts(plan: ReceiptPlan): ReceiptExpectation[] {
  const c = constantsOf(plan);
  let w = initialWorld(plan.answer);
  const snapshot = (outcome: Outcome, mails: Mail[]): ReceiptExpectation => ({
    outcome,
    rows: w.rows,
    stored: w.stored,
    sessions: w.sessions,
    other: w.other,
    mails,
    billingTotal: billOf(c.fees, w.answer).total,
  });
  const out = [snapshot({ kind: "none" }, [])];
  for (const s of plan.steps) {
    const r = step(c, w, s);
    w = r.world;
    out.push(snapshot(r.outcome, r.mails));
  }
  return out;
}
