/*
 * receipts.oracle.db.test.ts と checkout.oracle.db.test.ts が共有する履歴の文法と到達の判定。
 * 履歴は、料金設定・最初の回答・会の段階・無効化・メールアドレス・Stripe の有無に、
 * 操作を 8 件まで並べたもの。法則が要る状態には、それぞれ構成済み履歴を 1 本ずつ置く。
 */
import type { ConstructedHistory, Observation } from "@tanstack/oracles";
import fc from "fast-check";
import {
  type Actor,
  type ReceiptAction,
  type ReceiptExpectation,
  type ReceiptHistory,
  type ReceiptPlan,
  type ReceiptStep,
  MSG,
} from "./receipts.oracle.model";

// ============================================================
// 文法
// ============================================================

const actorArb: fc.Arbitrary<Actor> = fc.oneof(
  { arbitrary: fc.constant<Actor>("organizer"), weight: 4 },
  { arbitrary: fc.constant<Actor>("performer"), weight: 1 },
  { arbitrary: fc.constant<Actor>("outsider"), weight: 1 },
);
const pickArb = fc.nat({ max: 4 });
/** 8 回に 1 回、別の会の招待を指す */
const foreignArb = fc.oneof(
  { arbitrary: fc.constant(false), weight: 7 },
  { arbitrary: fc.constant(true), weight: 1 },
);

const actionArb: fc.Arbitrary<ReceiptAction> = fc.oneof(
  {
    arbitrary: fc.record({
      type: fc.constant<"answer">("answer"),
      accept: fc.oneof(
        { arbitrary: fc.constant(true), weight: 3 },
        { arbitrary: fc.constant(false), weight: 1 },
      ),
      companions: fc.integer({ min: 0, max: 2 }),
      afterParty: fc.boolean(),
    }),
    weight: 2,
  },
  {
    arbitrary: fc.record({
      type: fc.constant<"create">("create"),
      via: fc.constantFrom<"guest" | "onsite">("guest", "onsite"),
      actor: actorArb,
      foreign: foreignArb,
    }),
    weight: 4,
  },
  {
    arbitrary: fc.record({
      type: fc.constant<"pay">("pay"),
      pick: pickArb,
      settle: fc.oneof(
        { arbitrary: fc.constant(true), weight: 3 },
        { arbitrary: fc.constant(false), weight: 1 },
      ),
    }),
    weight: 4,
  },
  {
    arbitrary: fc.record({
      type: fc.constant<"deliver">("deliver"),
      via: fc.constantFrom<"webhook" | "async" | "confirm" | "confirmBogus">(
        "webhook",
        "async",
        "confirm",
        "confirmBogus",
      ),
      pick: pickArb,
    }),
    weight: 4,
  },
  {
    arbitrary: fc.record({
      type: fc.constant<"check">("check"),
      actor: actorArb,
      foreign: foreignArb,
    }),
    weight: 2,
  },
  {
    arbitrary: fc.record({
      type: fc.constant<"webhookRefused">("webhookRefused"),
      kind: fc.constantFrom<
        | "unconfigured"
        | "noSignature"
        | "badSignature"
        | "failedType"
        | "otherType"
      >(
        "unconfigured",
        "noSignature",
        "badSignature",
        "failedType",
        "otherType",
      ),
      pick: pickArb,
    }),
    weight: 1,
  },
  {
    arbitrary: fc.record({
      type: fc.constant<"mark">("mark"),
      actor: actorArb,
      foreign: foreignArb,
    }),
    weight: 2,
  },
  {
    arbitrary: fc.record({
      type: fc.constant<"onsite">("onsite"),
      actor: actorArb,
      foreign: foreignArb,
    }),
    weight: 2,
  },
  {
    arbitrary: fc.record({
      type: fc.constant<"unmark">("unmark"),
      actor: actorArb,
      foreign: foreignArb,
    }),
    weight: 2,
  },
  {
    arbitrary: fc.record({
      type: fc.constant<"lookup">("lookup"),
      actor: actorArb,
    }),
    weight: 2,
  },
  {
    arbitrary: fc.record({
      type: fc.constant<"fail">("fail"),
      op: fc.constantFrom<
        | "retrieveError"
        | "retrieveMissing"
        | "expireError"
        | "expireAlready"
        | "createError"
      >(
        "retrieveError",
        "retrieveMissing",
        "expireError",
        "expireAlready",
        "createError",
      ),
    }),
    weight: 2,
  },
  {
    arbitrary: fc.record({
      type: fc.constant<"race">("race"),
      kind: fc.constantFrom<"receive" | "deliver">("receive", "deliver"),
      pick: pickArb,
    }),
    weight: 1,
  },
);

/** 料金は 0 円・50 円未満（導入前の少額設定）・通常の額を混ぜ、差額 50 円未満を作れるようにする */
export const historyArb: fc.Arbitrary<ReceiptHistory> = fc.record({
  fees: fc.record({
    attendanceFee: fc.constantFrom(0, 30, 500, 1000),
    afterPartyEnabled: fc.boolean(),
    afterPartyFee: fc.constantFrom(0, 40, 50, 1000),
  }),
  answer: fc.record({
    status: fc.oneof(
      { arbitrary: fc.constant<"accepted">("accepted"), weight: 6 },
      { arbitrary: fc.constant<"pending">("pending"), weight: 1 },
      { arbitrary: fc.constant<"declined">("declined"), weight: 1 },
    ),
    companions: fc.integer({ min: 0, max: 2 }),
    afterParty: fc.boolean(),
  }),
  status: fc.oneof(
    { arbitrary: fc.constant<"ongoing">("ongoing"), weight: 6 },
    { arbitrary: fc.constant<"published">("published"), weight: 3 },
    { arbitrary: fc.constant<"draft">("draft"), weight: 1 },
    { arbitrary: fc.constant<"finished">("finished"), weight: 1 },
  ),
  invalidated: fc.oneof(
    { arbitrary: fc.constant(false), weight: 9 },
    { arbitrary: fc.constant(true), weight: 1 },
  ),
  email: fc.oneof(
    { arbitrary: fc.constant(true), weight: 3 },
    { arbitrary: fc.constant(false), weight: 1 },
  ),
  stripe: fc.oneof(
    { arbitrary: fc.constant(true), weight: 9 },
    { arbitrary: fc.constant(false), weight: 1 },
  ),
  paymentMethod: fc.oneof(
    { arbitrary: fc.constant<"prepaid">("prepaid"), weight: 3 },
    { arbitrary: fc.constant<"onsite">("onsite"), weight: 1 },
  ),
  actions: fc.array(actionArb, { maxLength: 8 }),
});

// ============================================================
// 状態
// ============================================================

type Ctx = {
  plan: ReceiptPlan;
  s: ReceiptStep;
  before: ReceiptExpectation;
  after: ReceiptExpectation;
};
const self = (e: ReceiptExpectation, id: string) =>
  e.sessions.find((x) => x.id === id);
const stripeRows = (e: ReceiptExpectation) =>
  e.rows.filter((r) => r.method === "stripe").length;
const createResult = (c: Ctx) =>
  c.after.outcome.kind === "create"
    ? c.after.outcome.result
    : c.after.outcome.kind === "onsiteCreate"
      ? c.after.outcome.result
      : null;
const errorOf = (c: Ctx) => {
  const r = createResult(c);
  return r && "error" in r ? r.error : null;
};
const isCreate = (c: Ctx) => c.s.type === "create";
/** 届けたセッションの ID（届ける操作でなければ null） */
const delivered = (c: Ctx) => (c.s.type === "deliver" ? c.s.session : null);
const newSession = (c: Ctx) =>
  c.after.sessions.length > c.before.sessions.length;
/** 受付の検索の結果の code（検索でなければ null） */
const lookupCode = (c: Ctx) =>
  c.after.outcome.kind === "lookup" ? c.after.outcome.code : null;

/** 状態の名前と、その状態に入ったかの判定（計画とモデルの期待値だけを読む） */
export const STATES = {
  // R1
  redeliver: {
    name: "記録済みのセッションを別の経路で届け直す",
    enters: (c: Ctx) =>
      c.before.rows.some(
        (r) => r.session !== null && r.session === delivered(c) && !r.voided,
      ),
  },
  deliverAfterVoid: {
    name: "解除した受領のセッションを届け直す",
    enters: (c: Ctx) =>
      c.before.rows.some(
        (r) => r.session !== null && r.session === delivered(c) && r.voided,
      ),
  },
  deliverUnpaid: {
    name: "確定待ちのセッションを webhook で届ける",
    enters: (c: Ctx) =>
      c.s.type === "deliver" &&
      c.s.via === "webhook" &&
      self(c.before, c.s.session)?.paid === false,
  },
  foreignConfirm: {
    name: "別の招待のセッション ID で招待状の確認をする",
    enters: (c: Ctx) =>
      c.s.type === "deliver" &&
      c.s.via === "confirm" &&
      self(c.before, c.s.session)?.owner === "other",
  },
  foreignWebhook: {
    name: "別の招待と存在しない招待のセッションを webhook で届ける",
    enters: (c: Ctx) =>
      c.s.type === "deliver" &&
      c.s.via !== "confirm" &&
      self(c.before, c.s.session)?.owner === "missing",
  },
  raceDeliver: {
    name: "webhook と招待状の確認が同時に届く",
    enters: (c: Ctx) =>
      c.s.type === "race" &&
      c.s.kind === "deliver" &&
      stripeRows(c.after) > stripeRows(c.before),
  },
  overBilling: {
    name: "請求を超える額面のセッションを記録する",
    enters: (c: Ctx) =>
      stripeRows(c.after) > stripeRows(c.before) &&
      c.after.rows.filter((r) => !r.voided).reduce((a, r) => a + r.amount, 0) >
        c.after.billingTotal,
  },
  recordByCheck: {
    name: "受付の確認で、webhook の届かない受領を記録する",
    enters: (c: Ctx) =>
      c.s.type === "check" && stripeRows(c.after) > stripeRows(c.before),
  },
  asyncSucceeded: {
    name: "async_payment_succeeded で受領を記録する",
    enters: (c: Ctx) =>
      c.s.type === "deliver" &&
      c.s.via === "async" &&
      stripeRows(c.after) > stripeRows(c.before),
  },
  // R2
  markPartial: {
    name: "Stripe で一部受領済みの招待に、手動で残額を記録する",
    enters: (c: Ctx) =>
      c.s.type === "mark" &&
      c.after.rows.length > c.before.rows.length &&
      c.before.rows.some((r) => !r.voided),
  },
  onsiteSmallDue: {
    name: "当日受領で 50 円未満の残額を受け取る",
    enters: (c: Ctx) =>
      c.s.type === "onsite" &&
      c.after.rows.length > c.before.rows.length &&
      c.after.rows[c.after.rows.length - 1].amount < 50,
  },
  markRefusedFull: {
    name: "全額受領後の手動記録を断る",
    enters: (c: Ctx) =>
      c.s.type === "mark" &&
      c.after.outcome.kind === "admin" &&
      c.after.outcome.error === MSG.fullyPaid,
  },
  onsiteRefusedFull: {
    name: "全額受領後の当日受領を断る",
    enters: (c: Ctx) =>
      c.s.type === "onsite" &&
      c.after.outcome.kind === "reception" &&
      c.after.outcome.code === "already_paid",
  },
  nothingToReceive: {
    name: "請求 0 円の招待の手動記録と当日受領を断る",
    enters: (c: Ctx) =>
      (c.after.outcome.kind === "reception" &&
        c.after.outcome.code === "nothing_to_receive") ||
      (c.after.outcome.kind === "admin" &&
        c.after.outcome.error === MSG.noBilling),
  },
  raceReceive: {
    name: "当日受領と手動記録を同時に押す",
    enters: (c: Ctx) =>
      c.after.outcome.kind === "raceReceive" &&
      c.after.outcome.allowed.length === 2,
  },
  // R3
  unmarkMixed: {
    name: "前に取り消した行と有効な行がある招待を解除する",
    enters: (c: Ctx) =>
      c.s.type === "unmark" &&
      c.after.outcome.kind === "admin" &&
      c.after.outcome.error === null &&
      c.before.rows.some((r) => r.voided),
  },
  unmarkNone: {
    name: "有効な行が無い招待の解除を断る",
    enters: (c: Ctx) =>
      c.after.outcome.kind === "admin" &&
      c.after.outcome.error === MSG.noRecord,
  },
  receiptsAfterVoid: {
    name: "解除のあと、受付が受領を読み直す",
    enters: (c: Ctx) =>
      c.after.outcome.kind === "reception" &&
      c.after.outcome.code === "ok" &&
      c.before.rows.some((r) => r.voided),
  },
  // R4
  createBreakdown: {
    name: "受領 0 で、参加費と懇親会費の 2 行の明細を作る",
    enters: (c: Ctx) =>
      isCreate(c) &&
      newSession(c) &&
      c.after.sessions[c.after.sessions.length - 1].lines.length === 2,
  },
  createDueLine: {
    name: "一部受領済みで、差額 1 行の明細を作る",
    enters: (c: Ctx) =>
      isCreate(c) && newSession(c) && c.before.rows.some((r) => !r.voided),
  },
  createOnsite: {
    name: "受付の決済 QR でセッションを作る",
    enters: (c: Ctx) =>
      c.s.type === "create" && c.s.via === "onsite" && newSession(c),
  },
  createAtMinimum: {
    name: "差額ちょうど 50 円のセッションを作る",
    enters: (c: Ctx) =>
      isCreate(c) &&
      newSession(c) &&
      c.after.sessions[c.after.sessions.length - 1].amount === 50,
  },
  createBelowMinimum: {
    name: "差額 50 円未満の生成を断る",
    enters: (c: Ctx) => errorOf(c) === MSG.minimum,
  },
  createGuarded: {
    name: "Stripe 無効・無効化・受付外の段階の生成を断る",
    enters: (c: Ctx) =>
      errorOf(c) === MSG.stripeOff ||
      errorOf(c) === MSG.invalidated ||
      errorOf(c) === MSG.notAccepting,
  },
  createNothingDue: {
    name: "差額 0 の生成を断る（受領済みと請求なし）",
    enters: (c: Ctx) =>
      errorOf(c) === MSG.alreadyPaid || errorOf(c) === MSG.nothing,
  },
  onsiteNotAccepted: {
    name: "出席でない招待の受付の決済 QR を断る",
    enters: (c: Ctx) =>
      c.after.outcome.kind === "onsiteCreate" &&
      c.after.outcome.result.code === "not_accepted",
  },
  // R5
  expireOpen: {
    name: "open のセッションを失効させてから作り直す",
    enters: (c: Ctx) =>
      isCreate(c) &&
      newSession(c) &&
      c.before.sessions.some(
        (x) =>
          x.status === "open" &&
          c.after.sessions.find((y) => y.id === x.id)?.status === "expired",
      ),
  },
  recoverPaid: {
    name: "生成の前に、webhook の届かない受領を記録する",
    enters: (c: Ctx) =>
      isCreate(c) && stripeRows(c.after) > stripeRows(c.before),
  },
  completeUnpaid: {
    name: "確定待ちのセッションがあるときの生成を断る",
    enters: (c: Ctx) => errorOf(c) === MSG.processing,
  },
  missingProceeds: {
    name: "Stripe から消えたセッションを飛ばして作る",
    enters: (c: Ctx) =>
      isCreate(c) &&
      newSession(c) &&
      c.after.sessions.some(
        (x) =>
          x.status === "missing" &&
          c.before.sessions.find((y) => y.id === x.id)?.status !== "missing",
      ),
  },
  expiredProceeds: {
    name: "保存中のセッションが失効済みなら、そのまま作る",
    enters: (c: Ctx) =>
      isCreate(c) &&
      newSession(c) &&
      c.before.stored !== null &&
      self(c.before, c.before.stored)?.status === "expired",
  },
  // R6
  retrieveFailed: {
    name: "旧セッションの問い合わせに失敗して生成を中断する",
    enters: (c: Ctx) =>
      errorOf(c) === MSG.unavailable &&
      c.plan.steps.some((x) => x.type === "fail" && x.op === "retrieveError"),
  },
  expireFailed: {
    name: "旧セッションの失効に失敗して生成を中断する",
    enters: (c: Ctx) =>
      errorOf(c) === MSG.unavailable &&
      c.before.sessions.some((x) => x.status === "open") &&
      c.plan.steps.some((x) => x.type === "fail" && x.op === "expireError"),
  },
  createFailed: {
    name: "セッションの生成に失敗する",
    enters: (c: Ctx) =>
      errorOf(c) === MSG.unavailable &&
      c.plan.steps.some((x) => x.type === "fail" && x.op === "createError"),
  },
  expireAlready: {
    name: "失効済みのエラーを無視して作る",
    enters: (c: Ctx) =>
      isCreate(c) &&
      newSession(c) &&
      c.plan.steps.some((x) => x.type === "fail" && x.op === "expireAlready"),
  },
  confirmRetrieveFailed: {
    name: "招待状の確認で Stripe への問い合わせに失敗する",
    enters: (c: Ctx) =>
      c.s.type === "deliver" &&
      c.s.via === "confirm" &&
      c.after.outcome.kind === "confirm" &&
      !c.after.outcome.paid &&
      self(c.before, c.s.session)?.paid === true &&
      self(c.before, c.s.session)?.owner === "self",
  },
  // R7
  mailBreakdown: {
    name: "1 回で全額を受け取り、内訳つきのメールを送る",
    enters: (c: Ctx) => c.after.mails.some((m) => m.breakdown),
  },
  mailTotal: {
    name: "差額の受領で、受領済みの合計つきのメールを送る",
    enters: (c: Ctx) => c.after.mails.some((m) => m.total !== null),
  },
  noEmail: {
    name: "メールアドレスの無い招待で受領を記録する",
    enters: (c: Ctx) =>
      !c.plan.email && stripeRows(c.after) > stripeRows(c.before),
  },
  // R8
  webhookRefused: {
    name: "未設定・署名なし・署名不正・対象外の webhook",
    enters: (c: Ctx) =>
      c.s.type === "webhookRefused" &&
      c.plan.steps.filter((x) => x.type === "webhookRefused").length >= 5,
  },
  stripeOff: {
    name: "Stripe 無効の環境で webhook と確認が届く",
    enters: (c: Ctx) => !c.plan.stripe && c.s.type === "deliver",
  },
  // R9
  outsider: {
    name: "部外者の手動記録・解除・当日受領・確認・決済 QR を断る",
    enters: (c: Ctx) =>
      "actor" in c.s &&
      c.s.actor === "outsider" &&
      c.plan.steps.filter((x) => "actor" in x && x.actor === "outsider")
        .length >= 5,
  },
  performer: {
    name: "出演者の手動記録と解除を断る",
    enters: (c: Ctx) =>
      (c.s.type === "mark" || c.s.type === "unmark") &&
      "actor" in c.s &&
      c.s.actor === "performer",
  },
  foreignInvitation: {
    name: "別の会の招待の手動記録・解除・当日受領・確認・決済 QR を断る",
    enters: (c: Ctx) =>
      new Set(
        c.plan.steps.flatMap((x) =>
          "foreign" in x && x.foreign ? x.type : [],
        ),
      ).size === 5 &&
      ((c.after.outcome.kind === "admin" &&
        c.after.outcome.error === MSG.notFound) ||
        (c.after.outcome.kind === "reception" &&
          c.after.outcome.code === "not_found") ||
        (c.after.outcome.kind === "onsiteCreate" &&
          c.after.outcome.result.code === "not_found")),
  },
  notReceivable: {
    name: "開催中でない会の当日受領・確認・決済 QR を断る",
    enters: (c: Ctx) =>
      c.after.outcome.kind === "reception" &&
      c.after.outcome.code === "not_receivable",
  },
  // R4（支払い方法）
  createOnsiteMethod: {
    name: "支払い方法が onsite の招待でセッションを作る",
    enters: (c: Ctx) =>
      c.plan.paymentMethod === "onsite" && isCreate(c) && newSession(c),
  },
  // R10
  lookupFound: {
    name: "受付の検索で、取り消した行と当日受領のある招待の受領と懇親会を返す",
    enters: (c: Ctx) =>
      lookupCode(c) === "found" &&
      c.after.rows.some((r) => r.voided) &&
      c.after.rows.some((r) => !r.voided && r.method === "electronic") &&
      c.after.outcome.kind === "lookup" &&
      (c.after.outcome.afterParty?.count ?? 0) >= 2,
  },
  lookupFinished: {
    name: "終了した会でも受付の検索は受領を返す",
    enters: (c: Ctx) =>
      lookupCode(c) === "found" && c.plan.status === "finished",
  },
  lookupAnswer: {
    name: "部外者の検索と、未回答・欠席の招待の検索を断る",
    enters: (c: Ctx) =>
      lookupCode(c) === "declined" &&
      c.plan.answer.status === "pending" &&
      c.plan.steps.some((x) => x.type === "lookup" && x.actor === "outsider"),
  },
  lookupNotStarted: {
    name: "開催前の会の受付の検索を断る",
    enters: (c: Ctx) => lookupCode(c) === "not_started",
  },
  lookupInvalidated: {
    name: "無効化した招待の受付の検索を断る",
    enters: (c: Ctx) => lookupCode(c) === "invalidated",
  },
  invalidatedReception: {
    name: "無効化した招待の当日受領・確認・決済 QR を断る",
    enters: (c: Ctx) =>
      (c.after.outcome.kind === "reception" &&
        c.after.outcome.code === "invalidated") ||
      (c.after.outcome.kind === "onsiteCreate" &&
        c.after.outcome.result.code === "invalidated"),
  },
} as const;
export type StateKey = keyof typeof STATES;

/** 計画とモデルの期待値から、入った状態を数える */
export function reached(
  plan: ReceiptPlan,
  _trace: ReadonlyArray<Observation>,
  expected: ReadonlyArray<ReceiptExpectation>,
): Iterable<string> {
  const names = new Set<string>();
  plan.steps.forEach((s, i) => {
    const c: Ctx = { plan, s, before: expected[i], after: expected[i + 1] };
    for (const state of Object.values(STATES))
      if (state.enters(c)) names.add(state.name);
  });
  return names;
}

// ============================================================
// 構成済み履歴
// ============================================================

/** 参加費 500・懇親会費 1000、出席で同伴者 1 人と懇親会に参加（請求 3000） */
const base: Omit<ReceiptHistory, "actions"> = {
  fees: { attendanceFee: 500, afterPartyEnabled: true, afterPartyFee: 1000 },
  answer: { status: "accepted", companions: 1, afterParty: true },
  status: "ongoing",
  invalidated: false,
  email: true,
  stripe: true,
  paymentMethod: "prepaid",
};

const A = {
  create: (
    via: "guest" | "onsite" = "guest",
    actor: Actor = "organizer",
    foreign = false,
  ): ReceiptAction => ({
    type: "create",
    via,
    actor,
    foreign,
  }),
  pay: (settle = true, pick = 0): ReceiptAction => ({
    type: "pay",
    pick,
    settle,
  }),
  /** 確定済みのセッションは [cs_other, cs_unknown, 自分のセッション…] の順に並ぶ */
  webhook: (pick = 2): ReceiptAction => ({
    type: "deliver",
    via: "webhook",
    pick,
  }),
  async: (pick = 2): ReceiptAction => ({ type: "deliver", via: "async", pick }),
  /** 確認はすべてのセッションから選ぶ */
  confirm: (pick = 2): ReceiptAction => ({
    type: "deliver",
    via: "confirm",
    pick,
  }),
  check: (actor: Actor = "organizer", foreign = false): ReceiptAction => ({
    type: "check",
    actor,
    foreign,
  }),
  mark: (actor: Actor = "organizer", foreign = false): ReceiptAction => ({
    type: "mark",
    actor,
    foreign,
  }),
  onsite: (actor: Actor = "organizer", foreign = false): ReceiptAction => ({
    type: "onsite",
    actor,
    foreign,
  }),
  unmark: (actor: Actor = "organizer", foreign = false): ReceiptAction => ({
    type: "unmark",
    actor,
    foreign,
  }),
  lookup: (actor: Actor = "organizer"): ReceiptAction => ({
    type: "lookup",
    actor,
  }),
  answer: (
    companions: number,
    afterParty = true,
    accept = true,
  ): ReceiptAction => ({
    type: "answer",
    accept,
    companions,
    afterParty,
  }),
  fail: (
    op:
      | "retrieveError"
      | "retrieveMissing"
      | "expireError"
      | "expireAlready"
      | "createError",
  ): ReceiptAction => ({ type: "fail", op }),
  refused: (
    kind:
      | "unconfigured"
      | "noSignature"
      | "badSignature"
      | "failedType"
      | "otherType",
  ): ReceiptAction => ({ type: "webhookRefused", kind, pick: 2 }),
  race: (kind: "receive" | "deliver"): ReceiptAction => ({
    type: "race",
    kind,
    pick: 0,
  }),
};

const built =
  (actions: ReadonlyArray<ReceiptAction>, over: Partial<ReceiptHistory> = {}) =>
  (_g: ReceiptHistory): ReceiptHistory => ({ ...base, ...over, actions });

const paidOnce = [A.create(), A.pay(), A.webhook()];

export const CONSTRUCTED: Record<
  StateKey,
  ConstructedHistory<ReceiptHistory>
> = {
  redeliver: {
    name: "同じセッションを webhook・async・招待状の確認・受付の確認で届け直す",
    enters: [STATES.redeliver.name],
    build: built([...paidOnce, A.async(), A.confirm(), A.webhook(), A.check()]),
  },
  deliverAfterVoid: {
    name: "受領を解除してから、同じセッションを webhook と確認で届け直す",
    enters: [STATES.deliverAfterVoid.name],
    build: built([
      ...paidOnce,
      A.unmark(),
      A.webhook(),
      A.confirm(),
      A.check(),
    ]),
  },
  deliverUnpaid: {
    name: "確定待ちのセッションを webhook で届け、確定してから届ける",
    enters: [STATES.deliverUnpaid.name],
    build: built([
      A.create(),
      A.pay(false),
      A.webhook(),
      A.pay(true),
      A.webhook(),
    ]),
  },
  foreignConfirm: {
    name: "別の招待のセッション ID で招待状の確認をする",
    enters: [STATES.foreignConfirm.name],
    build: built([A.confirm(0), A.confirm(1)]),
  },
  foreignWebhook: {
    name: "別の招待と存在しない招待のセッションを webhook で届ける",
    enters: [STATES.foreignWebhook.name],
    build: built([A.webhook(0), A.webhook(1), A.webhook(0)]),
  },
  raceDeliver: {
    name: "webhook と招待状の確認を同時に届ける",
    enters: [STATES.raceDeliver.name],
    build: built([A.create(), A.pay(), A.race("deliver"), A.webhook()]),
  },
  overBilling: {
    name: "生成のあと欠席に変わり、請求 0 円で 3000 円の決済が届く",
    enters: [STATES.overBilling.name],
    build: built([
      A.create(),
      A.answer(0, false, false),
      A.pay(),
      A.webhook(),
      A.mark(),
    ]),
  },
  recordByCheck: {
    name: "受付の確認で、webhook の届かない受領を記録する",
    enters: [STATES.recordByCheck.name],
    build: built([
      A.create("onsite"),
      A.pay(),
      A.check("performer"),
      A.check(),
    ]),
  },
  asyncSucceeded: {
    name: "async_payment_succeeded で受領を記録する",
    enters: [STATES.asyncSucceeded.name],
    build: built([A.create(), A.pay(), A.async()]),
  },
  markPartial: {
    name: "Stripe で 3000 円を受けたあと同伴者が増え、手動で残額 1500 円を記録する",
    enters: [STATES.markPartial.name],
    build: built([...paidOnce, A.answer(2), A.mark(), A.mark()]),
  },
  onsiteSmallDue: {
    name: "懇親会費 40 円が増え、当日受領で 40 円を受け取る",
    enters: [STATES.onsiteSmallDue.name],
    build: built(
      [
        A.create(),
        A.pay(),
        A.webhook(),
        A.answer(0, true),
        A.create(),
        A.onsite(),
      ],
      {
        fees: {
          attendanceFee: 500,
          afterPartyEnabled: true,
          afterPartyFee: 40,
        },
        answer: { status: "accepted", companions: 0, afterParty: false },
      },
    ),
  },
  markRefusedFull: {
    name: "手動記録を 2 回押す",
    enters: [STATES.markRefusedFull.name],
    build: built([A.mark(), A.mark()]),
  },
  onsiteRefusedFull: {
    name: "当日受領を出演者が 2 回押す",
    enters: [STATES.onsiteRefusedFull.name],
    build: built([A.onsite("performer"), A.onsite("performer")]),
  },
  nothingToReceive: {
    name: "未回答の招待に手動記録と当日受領を押す",
    enters: [STATES.nothingToReceive.name],
    build: built([A.mark(), A.onsite()], {
      answer: { status: "pending", companions: 0, afterParty: false },
    }),
  },
  raceReceive: {
    name: "当日受領と手動記録を同時に押す",
    enters: [STATES.raceReceive.name],
    build: built([A.race("receive"), A.race("receive")]),
  },
  unmarkMixed: {
    name: "手動記録・解除・Stripe の受領のあと、もう一度解除する",
    enters: [STATES.unmarkMixed.name],
    build: built([A.mark(), A.unmark(), ...paidOnce, A.unmark(), A.check()]),
  },
  unmarkNone: {
    name: "受領の無い招待を解除し、記録と解除のあとにもう一度解除する",
    enters: [STATES.unmarkNone.name],
    build: built([A.unmark(), A.mark(), A.unmark(), A.unmark()]),
  },
  receiptsAfterVoid: {
    name: "解除のあと、当日受領で受け取り直す",
    enters: [STATES.receiptsAfterVoid.name],
    build: built([A.onsite(), A.unmark(), A.onsite(), A.check()]),
  },
  createBreakdown: {
    name: "受領 0 で、参加費と懇親会費の明細のセッションを作る",
    enters: [STATES.createBreakdown.name],
    build: built([A.create()]),
  },
  createDueLine: {
    name: "3000 円を受けたあと同伴者が増え、差額 1500 円の 1 行のセッションを作って払う",
    enters: [STATES.createDueLine.name],
    build: built([
      ...paidOnce,
      A.answer(2),
      A.create(),
      A.pay(),
      A.webhook(3),
      A.create(),
    ]),
  },
  createOnsite: {
    name: "受付の決済 QR でセッションを作り、作り直す",
    enters: [STATES.createOnsite.name],
    build: built([A.create("onsite", "performer"), A.create("onsite")]),
  },
  createAtMinimum: {
    name: "差額ちょうど 50 円の生成は断らない",
    enters: [STATES.createAtMinimum.name],
    build: built([A.mark(), A.answer(0, true), A.create()], {
      fees: { attendanceFee: 500, afterPartyEnabled: true, afterPartyFee: 50 },
      answer: { status: "accepted", companions: 0, afterParty: false },
    }),
  },
  createBelowMinimum: {
    name: "差額 40 円の生成を断る",
    enters: [STATES.createBelowMinimum.name],
    build: built(
      [A.mark(), A.answer(0, true), A.create(), A.create("onsite")],
      {
        fees: {
          attendanceFee: 500,
          afterPartyEnabled: true,
          afterPartyFee: 40,
        },
        answer: { status: "accepted", companions: 0, afterParty: false },
      },
    ),
  },
  createGuarded: {
    name: "無効化した招待のセッション生成を断る",
    enters: [STATES.createGuarded.name],
    build: built([A.create(), A.create("onsite")], {
      invalidated: true,
      answer: { status: "pending", companions: 0, afterParty: false },
    }),
  },
  createNothingDue: {
    name: "全額受領後と、欠席に変わったあとの生成を断る",
    enters: [STATES.createNothingDue.name],
    build: built([
      A.mark(),
      A.create(),
      A.unmark(),
      A.answer(0, false, false),
      A.create(),
    ]),
  },
  onsiteNotAccepted: {
    name: "欠席の招待の受付の決済 QR を断る",
    enters: [STATES.onsiteNotAccepted.name],
    build: built([A.create("onsite")], {
      answer: { status: "declined", companions: 0, afterParty: false },
    }),
  },
  expireOpen: {
    name: "open のセッションがあるときに作り直す",
    enters: [STATES.expireOpen.name],
    build: built([A.create(), A.create("onsite"), A.create()]),
  },
  recoverPaid: {
    name: "払ったが webhook の届かないセッションがあるときに作り直す",
    enters: [STATES.recoverPaid.name],
    build: built([A.create(), A.pay(), A.answer(2), A.create(), A.create()]),
  },
  completeUnpaid: {
    name: "確定待ちのセッションがあるときの生成を断り、確定後は記録する",
    enters: [STATES.completeUnpaid.name],
    build: built([
      A.create(),
      A.pay(false),
      A.create(),
      A.pay(true),
      A.create("onsite"),
    ]),
  },
  missingProceeds: {
    name: "保存中のセッションが Stripe から消えていても作る",
    enters: [STATES.missingProceeds.name],
    build: built([
      A.create(),
      A.fail("retrieveMissing"),
      A.create(),
      A.confirm(2),
    ]),
  },
  expiredProceeds: {
    name: "失効させたあと生成に失敗し、もう一度作る",
    enters: [STATES.expiredProceeds.name],
    build: built([A.create(), A.fail("createError"), A.create(), A.create()]),
  },
  retrieveFailed: {
    name: "旧セッションの問い合わせに失敗する",
    enters: [STATES.retrieveFailed.name],
    build: built([A.create(), A.fail("retrieveError"), A.create(), A.create()]),
  },
  expireFailed: {
    name: "旧セッションの失効に失敗する",
    enters: [STATES.expireFailed.name],
    build: built([
      A.create(),
      A.fail("expireError"),
      A.create("onsite"),
      A.create(),
    ]),
  },
  createFailed: {
    name: "最初のセッションの生成に失敗する",
    enters: [STATES.createFailed.name],
    build: built([A.fail("createError"), A.create(), A.create()]),
  },
  expireAlready: {
    name: "旧セッションが失効済みと返っても作る",
    enters: [STATES.expireAlready.name],
    build: built([A.create(), A.fail("expireAlready"), A.create()]),
  },
  confirmRetrieveFailed: {
    name: "招待状の確認で問い合わせに失敗し、もう一度確認する",
    enters: [STATES.confirmRetrieveFailed.name],
    build: built([
      A.create(),
      A.pay(),
      A.fail("retrieveError"),
      A.confirm(),
      A.confirm(),
    ]),
  },
  mailBreakdown: {
    name: "1 回で全額 3000 円を受け取る",
    enters: [STATES.mailBreakdown.name],
    build: built(paidOnce),
  },
  mailTotal: {
    name: "3000 円のあと差額 1500 円を Stripe で受け取る",
    enters: [STATES.mailTotal.name],
    build: built([...paidOnce, A.answer(2), A.create(), A.pay(), A.confirm(3)]),
  },
  noEmail: {
    name: "メールアドレスの無い招待で受領を記録する",
    enters: [STATES.noEmail.name],
    build: built(paidOnce, { email: false }),
  },
  webhookRefused: {
    name: "記録まで進まない webhook を 5 種類送る",
    enters: [STATES.webhookRefused.name],
    build: built([
      A.create(),
      A.pay(),
      A.refused("unconfigured"),
      A.refused("noSignature"),
      A.refused("badSignature"),
      A.refused("failedType"),
      A.refused("otherType"),
      A.webhook(),
    ]),
  },
  stripeOff: {
    name: "Stripe 無効の環境で webhook と確認が届く",
    enters: [STATES.stripeOff.name],
    build: built([A.webhook(0), A.confirm(0), A.create(), A.mark()], {
      stripe: false,
    }),
  },
  outsider: {
    name: "部外者が手動記録・解除・当日受領・確認・決済 QR を押す",
    enters: [STATES.outsider.name],
    build: built([
      A.mark("outsider"),
      A.unmark("outsider"),
      A.onsite("outsider"),
      A.check("outsider"),
      A.create("onsite", "outsider"),
    ]),
  },
  performer: {
    name: "出演者が手動記録と解除を押す",
    enters: [STATES.performer.name],
    build: built([
      A.mark("performer"),
      A.onsite("performer"),
      A.unmark("performer"),
    ]),
  },
  foreignInvitation: {
    name: "別の会の招待を、主催者が手動記録・解除・当日受領・確認・決済 QR で指す",
    enters: [STATES.foreignInvitation.name],
    build: built([
      A.mark("organizer", true),
      A.unmark("organizer", true),
      A.onsite("organizer", true),
      A.check("organizer", true),
      A.create("onsite", "organizer", true),
    ]),
  },
  notReceivable: {
    name: "公開中の会で、当日受領・確認・決済 QR と同時押しを断る",
    enters: [STATES.notReceivable.name],
    build: built(
      [
        A.create(),
        A.onsite(),
        A.check(),
        A.create("onsite"),
        A.race("receive"),
      ],
      {
        status: "published",
      },
    ),
  },
  createOnsiteMethod: {
    name: "支払い方法が onsite の招待で、招待状と決済 QR からセッションを作る",
    enters: [STATES.createOnsiteMethod.name],
    build: built([A.create(), A.create("onsite")], { paymentMethod: "onsite" }),
  },
  lookupFound: {
    name: "Stripe の受領を解除して当日受領し、検索する（支払い方法 onsite）",
    enters: [STATES.lookupFound.name],
    build: built(
      [A.lookup(), ...paidOnce, A.unmark(), A.onsite(), A.lookup("performer")],
      { paymentMethod: "onsite" },
    ),
  },
  lookupFinished: {
    name: "終了した会で手動記録し、検索する",
    enters: [STATES.lookupFinished.name],
    build: built([A.lookup(), A.mark(), A.lookup()], { status: "finished" }),
  },
  lookupAnswer: {
    name: "部外者が検索し、未回答と欠席の招待を検索する",
    enters: [STATES.lookupAnswer.name],
    build: built(
      [A.lookup("outsider"), A.lookup(), A.answer(0, false, false), A.lookup()],
      { answer: { status: "pending", companions: 0, afterParty: false } },
    ),
  },
  lookupNotStarted: {
    name: "公開中の会で検索する",
    enters: [STATES.lookupNotStarted.name],
    build: built([A.lookup(), A.lookup("outsider")], { status: "published" }),
  },
  lookupInvalidated: {
    name: "無効化した招待を検索する",
    enters: [STATES.lookupInvalidated.name],
    build: built([A.lookup()], {
      invalidated: true,
      answer: { status: "declined", companions: 0, afterParty: false },
    }),
  },
  invalidatedReception: {
    name: "無効化した招待の当日受領・確認・決済 QR を断る",
    enters: [STATES.invalidatedReception.name],
    build: built([A.onsite(), A.check(), A.create("onsite"), A.mark()], {
      invalidated: true,
      answer: { status: "declined", companions: 0, afterParty: false },
    }),
  },
};

const ALL = Object.keys(STATES) as StateKey[];

export function histories(keys: ReadonlyArray<StateKey>) {
  return {
    arbitrary: historyArb,
    states: keys.map((k) => STATES[k].name),
    measured: ALL.filter((k) => !keys.includes(k)).map((k) => STATES[k].name),
    runs: 25,
    fixedSeeds: [20261205],
    constructed: keys.map((k) => CONSTRUCTED[k]),
  };
}

export const AUTHORITY_DECISION =
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: 各 action・webhook・stripe-payment / stripe-checkout / receive-due の JSDoc とコメントを根拠に法則 R1〜R9 を採用";

/** 会と招待の絞り込みまで法則の文を広げた決定（R3・R5・R9） */
export const AUTHORITY_SCOPE =
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-12: 記録・解除・受付の操作はこの会の招待だけを対象にし、ほかの招待の受領と保存中のセッション ID を変えない";
