/*
 * receipts.oracle.db.test.ts と checkout.oracle.db.test.ts が共有する driver と観測の形。
 * 履歴ごとに test DB を空にし、factories で会と招待を作って、本物の action と webhook を呼ぶ。
 * Stripe は既存の db テストと同じ差し込み口（globalThis.__mockStripe）に、セッションの表を
 * 持つモックを置く。モックはモデルと同じ規則で ID を振る（生成に成功した順に cs_1, cs_2, …）。
 * メールは setup.ts のモックが globalThis に記録したものを、after() を待ってから読む。
 */
import { pass, violation } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { eq, sql } from "drizzle-orm";
import {
  markInvitationPaid,
  unmarkInvitationPaid,
} from "@/app/(main)/events/[eventId]/(app)/(tabbed)/invitations/_actions";
import {
  checkInvitationPayment,
  createOnsiteCheckoutSession,
  lookupInvitationByToken,
  receiveOnsitePayment,
} from "@/app/(main)/events/[eventId]/(fullscreen)/reception/_actions";
import {
  confirmCheckoutPayment,
  createCheckoutSession,
} from "@/app/i/[token]/_actions";
import { db } from "@/db";
import { companions, invitations, payments } from "@/db/schema";
import { stripeWebhookRoute } from "@/server/routes/stripe-webhook";
import {
  addEventMember,
  addInvitation,
  createEvent,
  createUser,
} from "../db/factories";
import { clearAfterTasks, flushAfter } from "../db/helpers/after";
import { loginAs, logout } from "../db/helpers/auth";
import { clearSentMails, sentMails } from "../db/helpers/mail";
import { resetDb } from "../db/reset";
import {
  type Actor,
  type Answer,
  BOGUS_SESSION,
  FOREIGN_SESSIONS,
  type Mail,
  type Method,
  OTHER_SESSION,
  type Payment,
  type ReceiptPlan,
  type RefusedWebhook,
  type Row,
  type Session,
  sessionUrl,
} from "./receipts.oracle.model";

// ============================================================
// 観測の形
// ============================================================

export type ObservedPayment = {
  billingTotal: number;
  paymentMethod: string | null;
  paidAmount: number;
  receipts: { amount: number; method: string; session: string | null }[];
};
export type ObservedOutcome =
  | { kind: "create"; result: unknown }
  | { kind: "onsiteCreate"; result: unknown }
  | { kind: "confirm"; paid: boolean }
  | { kind: "webhook"; status: number }
  | { kind: "reception"; code: string; payment: ObservedPayment | null }
  | {
      kind: "lookup";
      code: string;
      payment: ObservedPayment | null;
      afterParty: { attendance: string | null; count: number } | null;
    }
  | { kind: "admin"; error: string | null }
  | { kind: "raceReceive"; onsite: string; mark: string | null }
  | { kind: "raceDeliver"; webhook: number; paid: boolean }
  | { kind: "none" };
export type ObservedRow = {
  amount: number;
  method: string;
  session: string | null;
  voidedAt: number | null;
};
export type ObservedSession = {
  id: string;
  status: string;
  paid: boolean;
  amount: number;
  lines: { unitAmount: number; quantity: number }[];
};
export type ObservedMail = {
  to: string;
  amount: number | null;
  total: number | null;
  breakdown: boolean;
};
export type ObservedInvitation = {
  receipts: { session: string | null; voided: boolean }[];
  stored: string | null;
};
export type ObservedState = {
  rows: ObservedRow[];
  stored: string | null;
  sessions: ObservedSession[];
  /** この会のもう 1 つの招待 */
  other: ObservedInvitation;
  /** 別の会の招待 */
  foreign: ObservedInvitation;
  mails: ObservedMail[];
};

export const GUEST_EMAIL = "guest@example.com";

// ============================================================
// Stripe のモック
// ============================================================

type MockSession = {
  id: string;
  status: "open" | "expired" | "complete" | "missing";
  paid: boolean;
  amount: number;
  invitationId: string;
  lines: { unitAmount: number; quantity: number }[];
};

function missingError(id: string) {
  return Object.assign(new Error(`No such checkout.session: ${id}`), {
    code: "resource_missing",
  });
}

function createMockStripe() {
  const sessions = new Map<string, MockSession>();
  const fail = {
    retrieve: null as "error" | "missing" | null,
    expire: null as "error" | "already" | null,
    create: false,
    signature: false,
  };
  let created = 0;
  const payload = (s: MockSession) => ({
    id: s.id,
    status: s.status,
    payment_status: s.paid ? "paid" : "unpaid",
    amount_total: s.amount,
    metadata: { invitationId: s.invitationId },
  });
  const api = {
    webhooks: {
      constructEventAsync: async (body: string) => {
        if (fail.signature) {
          fail.signature = false;
          throw new Error(
            "No signatures found matching the expected signature",
          );
        }
        return JSON.parse(body);
      },
    },
    checkout: {
      sessions: {
        retrieve: async (id: string) => {
          const f = fail.retrieve;
          fail.retrieve = null;
          if (f === "error") throw new Error("api down");
          const s = sessions.get(id);
          if (f === "missing" || !s || s.status === "missing") {
            if (s) s.status = "missing";
            throw missingError(id);
          }
          return payload(s);
        },
        expire: async (id: string) => {
          const f = fail.expire;
          fail.expire = null;
          if (f === "error") throw new Error("api down");
          const s = sessions.get(id);
          if (s) s.status = "expired";
          if (f === "already")
            throw new Error(
              "This Checkout Session cannot be expired because it is already expired.",
            );
          return {};
        },
        create: async (args: {
          line_items: {
            price_data: { unit_amount: number };
            quantity: number;
          }[];
          metadata: { invitationId: string };
        }) => {
          if (fail.create) {
            fail.create = false;
            throw new Error("rate limit");
          }
          created += 1;
          const id = `cs_${created}`;
          const lines = args.line_items.map((l) => ({
            unitAmount: l.price_data.unit_amount,
            quantity: l.quantity,
          }));
          sessions.set(id, {
            id,
            status: "open",
            paid: false,
            amount: lines.reduce((s, l) => s + l.unitAmount * l.quantity, 0),
            invitationId: args.metadata.invitationId,
            lines,
          });
          return { id, url: sessionUrl(id) };
        },
      },
    },
  };
  return { api, sessions, fail, payload };
}

// ============================================================
// Driver
// ============================================================

/** 招待の回答を DB に直に書く（請求を動かすため。回答の action は通さない） */
async function writeAnswer(invitationId: string, answer: Answer) {
  await db
    .update(invitations)
    .set({
      status: answer.status,
      afterPartyAttendance:
        answer.status === "accepted"
          ? answer.afterParty
            ? "attending"
            : "declined"
          : null,
    })
    .where(eq(invitations.id, invitationId));
  await db.delete(companions).where(eq(companions.invitationId, invitationId));
  for (let k = 0; k < answer.companions; k++) {
    await db.insert(companions).values({
      id: crypto.randomUUID(),
      invitationId,
      name: `同伴${k + 1}`,
      afterPartyAttending: answer.afterParty,
    });
  }
}

const yen = (line: string | undefined) =>
  line === undefined ? null : Number(line.replace(/[^0-9]/g, ""));

function readMail(m: { to: string; text: string }): ObservedMail {
  const lines = m.text.split("\n");
  return {
    to: m.to,
    amount: yen(lines.find((l) => l.startsWith("- 受領額:"))),
    total: yen(lines.find((l) => l.startsWith("- 受領済みの合計:"))),
    breakdown: lines.includes("■ 内訳"),
  };
}

function readPayment(p: {
  billing: { total: number };
  paymentMethod: string | null;
  paidAmount: number;
  receipts: {
    amount: number;
    method: string;
    checkoutSessionId: string | null;
  }[];
}): ObservedPayment {
  return {
    billingTotal: p.billing.total,
    paymentMethod: p.paymentMethod,
    paidAmount: p.paidAmount,
    receipts: p.receipts.map((r) => ({
      amount: r.amount,
      method: r.method,
      session: r.checkoutSessionId,
    })),
  };
}

/**
 * 取消時刻は実行ごとに変わるので、現れた順の番号（1, 2, …）に置き換えて観測する。
 * 一度付いた時刻が書き換わると、別の番号になる
 */
const voidedOrder = new Map<number, number>();
const voidedLabel = (t: number | null) => {
  if (t === null) return null;
  if (!voidedOrder.has(t)) voidedOrder.set(t, voidedOrder.size + 1);
  return voidedOrder.get(t) ?? null;
};

/** 解除の前に時計を 1 ミリ秒以上進め、前の取消時刻と重ならないようにする */
function nextMillisecond() {
  const start = Date.now();
  while (Date.now() === start) {
    // 待つ
  }
}

/** payments の行を足した順（rowid）に読む。receivedAt は同じミリ秒で並ぶことがある */
async function readRows(invitationId: string): Promise<ObservedRow[]> {
  const rows = await db
    .select()
    .from(payments)
    .where(eq(payments.invitationId, invitationId))
    .orderBy(sql`rowid`);
  return rows.map((r) => ({
    amount: r.amount,
    method: r.method,
    session: r.checkoutSessionId,
    voidedAt: voidedLabel(r.voidedAt),
  }));
}

/** 本番のログ（警告・エラー）は観測しない。断る経路で必ず出るので、走らせる間だけ黙らせる */
async function quietly<T>(run: () => Promise<T>): Promise<T> {
  const { warn, error } = console;
  console.warn = () => {};
  console.error = () => {};
  try {
    return await run();
  } finally {
    console.warn = warn;
    console.error = error;
  }
}

export async function driver(
  plan: ReceiptPlan,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> {
  await quietly(async () => {
    try {
      await run(plan, observe);
    } catch (error) {
      observe(
        "error",
        error instanceof Error ? error.message : JSON.stringify(error),
      );
    } finally {
      logout();
      delete (globalThis as { __mockStripe?: unknown }).__mockStripe;
      delete process.env.STRIPE_WEBHOOK_SECRET;
    }
  });
}

async function run(
  plan: ReceiptPlan,
  observe: (checkpoint: string, value: unknown) => void,
) {
  await resetDb();
  voidedOrder.clear();
  clearAfterTasks();
  clearSentMails();
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_oracle";

  const users: Record<Actor, { id: string }> = {
    organizer: await createUser(),
    performer: await createUser(),
    outsider: await createUser(),
  };
  // 別の会。この会より先に、開催中かどうかを逆にして作り、部外者をその主催者にする。
  // 会で絞らない検索は、こちらの会・メンバーを先に拾う
  const otherEvent = await createEvent({
    status: plan.status === "ongoing" ? "finished" : "ongoing",
    totalSeats: null,
    attendanceFee: 800,
  });
  await addEventMember({
    eventId: otherEvent.id,
    userId: users.outsider.id,
    role: "organizer",
  });
  const foreign = await addInvitation({
    eventId: otherEvent.id,
    status: "accepted",
    payments: [{ amount: 300, method: "cash" }],
  });
  const event = await createEvent({
    status: plan.status,
    totalSeats: null,
    attendanceFee: plan.fees.attendanceFee,
    afterPartyEnabled: plan.fees.afterPartyEnabled,
    afterPartyFee: plan.fees.afterPartyFee,
  });
  const memberId = await addEventMember({
    eventId: event.id,
    userId: users.organizer.id,
    role: "organizer",
  });
  await addEventMember({
    eventId: event.id,
    userId: users.performer.id,
    role: "performer",
  });
  // この会のもう 1 つの招待（メールアドレスなし、現金の受領 1 行）。cs_other はこの招待の
  // セッション。
  // 先に入れて、条件の抜けた検索がこちらを拾うようにする
  const other = await addInvitation({
    eventId: event.id,
    memberId,
    status: "accepted",
    guestEmail: null,
    payments: [{ amount: 200, method: "cash" }],
  });
  const inv = await addInvitation({
    eventId: event.id,
    memberId,
    status: plan.answer.status,
    guestName: "受領太郎",
    guestEmail: plan.email ? GUEST_EMAIL : null,
    paymentMethod: plan.paymentMethod,
    invalidatedAt: plan.invalidated ? 1 : null,
  });
  await writeAnswer(inv.id, plan.answer);

  const stripe = createMockStripe();
  for (const s of FOREIGN_SESSIONS) {
    stripe.sessions.set(s.id, {
      id: s.id,
      status: s.status,
      paid: s.paid,
      amount: s.amount,
      invitationId: s.id === OTHER_SESSION ? other.id : "no-such-invitation",
      lines: [],
    });
  }
  if (plan.stripe)
    (globalThis as { __mockStripe?: unknown }).__mockStripe = stripe.api;

  const post = (
    session: MockSession | undefined,
    type = "checkout.session.completed",
    signature: string | null = "t=1,v1=sig",
  ) =>
    stripeWebhookRoute.request("/webhook", {
      method: "POST",
      headers: signature ? { "stripe-signature": signature } : {},
      body: JSON.stringify({
        type,
        data: { object: session ? stripe.payload(session) : {} },
      }),
    });
  const refused = async (kind: RefusedWebhook, session?: MockSession) => {
    if (kind === "unconfigured") {
      delete process.env.STRIPE_WEBHOOK_SECRET;
      try {
        return await post(session);
      } finally {
        process.env.STRIPE_WEBHOOK_SECRET = "whsec_oracle";
      }
    }
    if (kind === "noSignature") return post(session, undefined, null);
    if (kind === "badSignature") {
      stripe.fail.signature = true;
      return post(session);
    }
    return post(
      session,
      kind === "failedType"
        ? "checkout.session.async_payment_failed"
        : "payment_intent.succeeded",
    );
  };

  let mailsSeen = 0;
  const record = async (i: number) => {
    await flushAfter();
    const all = sentMails();
    const mails = all.slice(mailsSeen).map(readMail);
    mailsSeen = all.length;
    const storedOf = async (id: string) =>
      (
        await db.query.invitations.findFirst({
          where: eq(invitations.id, id),
          columns: { stripeCheckoutSessionId: true },
        })
      )?.stripeCheckoutSessionId ?? null;
    const invitationState = async (
      id: string,
    ): Promise<ObservedInvitation> => ({
      receipts: (await readRows(id)).map((r) => ({
        session: r.session,
        voided: r.voidedAt !== null,
      })),
      stored: await storedOf(id),
    });
    const state: ObservedState = {
      rows: await readRows(inv.id),
      stored: await storedOf(inv.id),
      sessions: [...stripe.sessions.values()].map((s) => ({
        id: s.id,
        status: s.status,
        paid: s.paid,
        amount: s.amount,
        lines: s.lines,
      })),
      other: await invitationState(other.id),
      foreign: await invitationState(foreign.id),
      mails,
    };
    observe(`state#${i}`, state);
  };
  await record(0);
  /** 受付と管理の操作に渡す招待の id */
  const targetOf = (s: { foreign: boolean }) => (s.foreign ? foreign : inv).id;

  for (const [index, s] of plan.steps.entries()) {
    let outcome: ObservedOutcome = { kind: "none" };
    switch (s.type) {
      case "answer":
        await writeAnswer(inv.id, s.answer);
        break;
      case "pay": {
        const target = stripe.sessions.get(s.session);
        if (target) {
          target.status = "complete";
          target.paid = s.settle;
        }
        break;
      }
      case "fail":
        if (s.op === "retrieveError") stripe.fail.retrieve = "error";
        if (s.op === "retrieveMissing") stripe.fail.retrieve = "missing";
        if (s.op === "expireError") stripe.fail.expire = "error";
        if (s.op === "expireAlready") stripe.fail.expire = "already";
        if (s.op === "createError") stripe.fail.create = true;
        break;
      case "create": {
        if (s.via === "guest") {
          outcome = {
            kind: "create",
            result: await createCheckoutSession(inv.token),
          };
          break;
        }
        loginAs(users[s.actor]);
        const res = await createOnsiteCheckoutSession(event.id, targetOf(s));
        outcome = {
          kind: "onsiteCreate",
          result: !res.ok
            ? {
                code: res.code,
                error: res.code === "checkout_unavailable" ? res.error : null,
              }
            : res.status === "open"
              ? { code: "open", url: res.url }
              : { code: "paid", payment: readPayment(res.payment) },
        };
        break;
      }
      case "deliver": {
        const session = stripe.sessions.get(s.session);
        if (s.via === "webhook" || s.via === "async") {
          const res = await post(
            session,
            s.via === "webhook"
              ? "checkout.session.completed"
              : "checkout.session.async_payment_succeeded",
          );
          outcome = { kind: "webhook", status: res.status };
          break;
        }
        const id = s.via === "confirmBogus" ? BOGUS_SESSION : s.session;
        const res = await confirmCheckoutPayment(inv.token, id);
        outcome = { kind: "confirm", paid: res.paid };
        break;
      }
      case "check": {
        loginAs(users[s.actor]);
        const res = await checkInvitationPayment(event.id, targetOf(s));
        outcome = res.ok
          ? { kind: "reception", code: "ok", payment: readPayment(res.payment) }
          : { kind: "reception", code: res.code, payment: null };
        break;
      }
      case "webhookRefused": {
        const res = await refused(s.kind, stripe.sessions.get(s.session));
        outcome = { kind: "webhook", status: res.status };
        break;
      }
      case "mark":
      case "unmark": {
        loginAs(users[s.actor]);
        if (s.type === "unmark") nextMillisecond();
        const act =
          s.type === "mark" ? markInvitationPaid : unmarkInvitationPaid;
        const res = await act(event.id, targetOf(s));
        outcome = { kind: "admin", error: res?.error ?? null };
        break;
      }
      case "lookup": {
        loginAs(users[s.actor]);
        const res = await lookupInvitationByToken(event.id, inv.token);
        outcome = res.ok
          ? {
              kind: "lookup",
              code: res.code,
              payment: readPayment(res.invitation.payment),
              afterParty: {
                attendance: res.invitation.afterPartyAttendance,
                count: res.invitation.afterPartyCount,
              },
            }
          : { kind: "lookup", code: res.code, payment: null, afterParty: null };
        break;
      }
      case "onsite": {
        loginAs(users[s.actor]);
        const res = await receiveOnsitePayment(event.id, targetOf(s));
        outcome = res.ok
          ? { kind: "reception", code: "ok", payment: readPayment(res.payment) }
          : { kind: "reception", code: res.code, payment: null };
        break;
      }
      case "race": {
        if (s.kind === "receive") {
          loginAs(users.organizer);
          const [onsite, manual] = await Promise.all([
            receiveOnsitePayment(event.id, inv.id),
            markInvitationPaid(event.id, inv.id),
          ]);
          outcome = {
            kind: "raceReceive",
            onsite: onsite.ok ? "ok" : onsite.code,
            mark: manual?.error ?? null,
          };
          break;
        }
        const [hook, confirmed] = await Promise.all([
          post(stripe.sessions.get(s.session)),
          confirmCheckoutPayment(inv.token, s.session),
        ]);
        outcome = {
          kind: "raceDeliver",
          webhook: hook.status,
          paid: confirmed.paid,
        };
        break;
      }
    }
    observe(`outcome#${index + 1}`, outcome);
    await record(index + 1);
  }
}

// ============================================================
// Check の部品
// ============================================================

export function valueAt(
  observations: ReadonlyArray<Observation>,
  checkpoint: string,
): unknown {
  return observations.find((o) => o.checkpoint === checkpoint)?.value;
}
export const outcomeAt = (o: ReadonlyArray<Observation>, i: number) =>
  valueAt(o, `outcome#${i}`) as ObservedOutcome | undefined;
export const stateAt = (o: ReadonlyArray<Observation>, i: number) =>
  valueAt(o, `state#${i}`) as ObservedState | undefined;

/** 最後に記録した checkpoint（prefix で始まるもの）の値を書き換えた trace を返す */
export function corruptLast(
  trace: ReadonlyArray<Observation>,
  prefix: string,
  change: (value: unknown) => unknown,
): ReadonlyArray<Observation> | undefined {
  const last = [...trace]
    .reverse()
    .find((o) => o.checkpoint.startsWith(prefix));
  if (!last) return undefined;
  return trace.map((o) => (o === last ? { ...o, value: change(o.value) } : o));
}

/** 本番が例外を投げた履歴は、どの法則でも違反にする。添字 0（開始状態）から順に比べる */
export function eachStep(
  count: number,
  observations: ReadonlyArray<Observation>,
  law: string,
  compare: (i: number) => Verdict | undefined,
): Verdict {
  const error = valueAt(observations, "error");
  if (error !== undefined) {
    return violation(
      "error",
      `本番が例外を投げた: ${JSON.stringify(error)}`,
      law,
    );
  }
  for (let i = 0; i < count; i++) {
    const verdict = compare(i);
    if (verdict) return verdict;
  }
  return pass;
}

const methodMatches = (observed: string, expected: Method) =>
  expected === "manualOrElectronic"
    ? observed === "manual" || observed === "electronic"
    : observed === expected;

/** 行の並び（足した順）を比べる。voided は取消の有無だけを見る */
export function rowsDiffer(
  observed: ReadonlyArray<ObservedRow> | undefined,
  expected: ReadonlyArray<Row>,
  fields: { voided: boolean },
): string | null {
  if (!observed) return "行を観測していない";
  if (observed.length !== expected.length)
    return `行の数 ${observed.length}（期待 ${expected.length}）`;
  for (const [k, e] of expected.entries()) {
    const o = observed[k];
    if (
      o.amount !== e.amount ||
      o.session !== e.session ||
      !methodMatches(o.method, e.method) ||
      (fields.voided && (o.voidedAt !== null) !== e.voided)
    ) {
      return `行 ${k}: ${JSON.stringify(o)}（期待 ${JSON.stringify(e)}）`;
    }
  }
  return null;
}

/** 受付が返す受領（合計、一覧、現請求額）を比べる */
export function paymentDiffer(
  observed: ObservedPayment | null | undefined,
  expected: Payment | null,
): string | null {
  if (expected === null)
    return observed == null
      ? null
      : `受領を返した: ${JSON.stringify(observed)}`;
  if (!observed) return "受領を返さなかった";
  if (
    observed.billingTotal !== expected.billingTotal ||
    observed.paymentMethod !== expected.paymentMethod ||
    observed.paidAmount !== expected.paidAmount ||
    observed.receipts.length !== expected.receipts.length ||
    expected.receipts.some(
      (e, k) =>
        observed.receipts[k].amount !== e.amount ||
        observed.receipts[k].session !== e.session ||
        !methodMatches(observed.receipts[k].method, e.method),
    )
  ) {
    return `受領 ${JSON.stringify(observed)}（期待 ${JSON.stringify(expected)}）`;
  }
  return null;
}

/** Stripe 側のセッションの表（状態・確定・金額・明細）を比べる */
export function sessionsDiffer(
  observed: ReadonlyArray<ObservedSession> | undefined,
  expected: ReadonlyArray<Session>,
): string | null {
  if (!observed) return "セッションを観測していない";
  const view = (s: {
    id: string;
    status: string;
    paid: boolean;
    amount: number;
    lines: ReadonlyArray<{ unitAmount: number; quantity: number }>;
  }) => JSON.stringify([s.id, s.status, s.paid, s.amount, s.lines]);
  const o = observed.map(view);
  const e = expected.map(view);
  return JSON.stringify(o) === JSON.stringify(e)
    ? null
    : `セッション ${o.join(" ")}（期待 ${e.join(" ")}）`;
}

export function mailsDiffer(
  observed: ReadonlyArray<ObservedMail> | undefined,
  expected: ReadonlyArray<Mail>,
): string | null {
  if (!observed) return "メールを観測していない";
  const o = observed.map((m) => [m.to, m.amount, m.total, m.breakdown]);
  const e = expected.map((m) => [GUEST_EMAIL, m.amount, m.total, m.breakdown]);
  return JSON.stringify(o) === JSON.stringify(e)
    ? null
    : `メール ${JSON.stringify(o)}（期待 ${JSON.stringify(e)}）`;
}

/** 断った操作のあと、台帳・保存中の ID・セッションの表・ほかの招待が操作の前と同じか */
export function unchanged(
  observations: ReadonlyArray<Observation>,
  i: number,
): string | null {
  const before = stateAt(observations, i - 1);
  const after = stateAt(observations, i);
  const view = (s: ObservedState | undefined) =>
    JSON.stringify([s?.rows, s?.stored, s?.sessions, s?.other, s?.foreign]);
  if (after?.mails.length)
    return `断った操作でメールを送った: ${JSON.stringify(after.mails)}`;
  return view(before) === view(after)
    ? null
    : `断った操作で状態が変わった: ${view(before)} → ${view(after)}`;
}
