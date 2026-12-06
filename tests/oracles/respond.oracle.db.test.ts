/*
 * この oracle は、ゲストが招待状から出欠を回答するときの約束を保証する。どの理由で
 * 断るか、請求が減る変更を断ること、保存する回答の形、受領の行を変えないこと、未払いの
 * Checkout セッションを失効させることを、test DB を通して本物の Server Action で確かめる。
 * 対象は src/app/i/[token]/_actions.ts#respondToInvitation。
 *
 * ```ts
 * await respondToInvitation(token, answer)
 *   // → { error }: 表の上から最初に当たる理由で断る。断ったら何も変えない
 *   // → { error: "ご請求額が減る変更は…" }: 新しい請求額 < max(今の請求額, 受領の合計)
 *   // → undefined: 欠席なら同伴者・懇親会・支払い方法・来場記録を空にして保存
 *   // → payments の行はいつも同じ
 *   // → 受領に無いセッション ID は消して expire（失敗しても通る）
 * ```
 *
 * 間違えやすいのは、欠席に回答し直したあとの招待。今の請求額は 0 円だが、受領が残って
 * いれば（返金待ち）、下限は受領の合計になる。3,000 円受け取った欠席の招待を 500 円の
 * 出席に戻す回答は断る。逆に、初めての回答（未回答）は請求も受領も 0 円なので、有料の
 * 会でも辞退できる。
 *
 * 動く部品は三つ。会の段階と料金と座席（draft / published / ongoing / finished、参加費、
 * 懇親会の有無と料金、座席数、Stripe の有無）、招待の今の回答（状態・同伴者・懇親会・
 * 支払い方法・来場・無効化・Checkout セッション ID）、受領の行（金額・取消・セッション ID）。
 *
 * 法則は 5 つ。
 * R1：回答は次の表の上から最初に当たる理由で断る。0 招待が見つからない、1 無効化（出席なら
 *     「変更できません」、ほかは「無効です」。段階より先）、2 準備中、3 期限切れ、4 回答済み
 *     で開催中（変更期間の終了）、5 入力の誤り（欠席に同伴者、欠席で懇親会参加、同伴者
 *     5 人以上。誤りが重なるときは、誤りのあるキーのうち少なくとも一つを返す）、6 回答済みでメールアドレスを変える、7 懇親会
 *     が有効な会で出席なのに懇親会が未回答、8 請求の下限（R2）、9 請求 > 0 で支払い方法なし・
 *     Stripe 無効で事前払い、10 満席。断った回答は招待・同伴者・受領の行・セッション ID を
 *     変えず、expire を呼ばない。
 * R2：新しい請求額が、今の請求額と取消されていない受領の合計の大きい方を下回る回答は断る。
 * R3：通った回答は送った内容と回答日時を保存する。ただし欠席は同伴者・懇親会・支払い方法を
 *     空にし来場記録を戻す。懇親会が無効な会では懇親会を空にする。本人が懇親会に参加しない
 *     なら同伴者も参加しない。請求 0 なら支払い方法を空にする。
 * R4：どの回答も payments の行を変えない。
 * R5：通った回答で、招待のセッション ID がどの受領の行（取消済みも）にも無ければ ID を消し、
 *     Stripe が有効なら expire を 1 回呼ぶ。expire が失敗しても回答は通る。記録済みの ID は
 *     残し、expire しない。
 * 法則が破れると、払ったお金が画面から勝手に減る、主催者が知らないうちに返金が要る状態に
 * なる、古い金額の決済画面で支払えてしまう、といったことが起きる。
 *
 * 履歴は、会と招待 1 件と受領の行（0〜2 行）を作り、回答を 1〜3 回重ねたもの。モデル
 * （respond.oracle.model.ts）は法則の文から各回答の結果と状態を出し、請求額は
 * payment.oracle.model の billing を使う。Driver は履歴ごとに test DB を空にし、Stripe
 * の有無と expire の失敗を差し替え、回答ごとに Date をその回答の時刻に合わせて呼ぶ。
 * 回答のあとに招待・同伴者・受領の行を DB から読み、その回答で呼ばれた expire を記録する。
 *
 * 限界：座席の判定式は seats.oracle.db.test.ts（Z1）が持ち、ここは招待 1 件の会で満席が
 * 表の最後に来ることだけを見る。同時に押されたとき（TOCTOU）は見ない。回答のあとに送る
 * メールの中身と、revalidatePath の対象は見ない。入力の誤りが
 * 重なるとき（同伴者 5 人で辞退するなど）、どのキーを返すかは決めていない。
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
import { respondToInvitation } from "@/app/i/[token]/_actions";
import { db } from "@/db";
import { companions, invitations } from "@/db/schema";
import {
  addCompanion,
  addInvitation,
  createEvent,
  listPayments,
} from "../db/factories";
import { flushAfter } from "../db/helpers/after";
import { resetDb } from "../db/reset";
import {
  type Answer,
  answerTime,
  type Companion,
  expectedRespond,
  type Inv,
  MESSAGES,
  type Outcome,
  type RespondHistory,
  type RespondPlan,
  resolveRespond,
  type Row,
  type StepExpectation,
} from "./respond.oracle.model";

// ============================================================
// 履歴の文法
// ============================================================

const weighted = <T>(common: T, rare: T, weight = 4) =>
  fc.oneof(
    { arbitrary: fc.constant(common), weight },
    { arbitrary: fc.constant(rare), weight: 1 },
  );

const afterPartyArb = fc.constantFrom<"attending" | "declined" | null>(
  "attending",
  "declined",
  null,
);
const methodArb = fc.constantFrom<"prepaid" | "onsite" | null>(
  "onsite",
  "prepaid",
  null,
);

const answerArb: fc.Arbitrary<Answer> = fc.record({
  target: weighted<"own" | "unknown">("own", "unknown", 12),
  attendance: fc.constantFrom<"accepted" | "declined">("accepted", "declined"),
  companions: fc.array(fc.constantFrom<boolean | null>(true, false, null), {
    maxLength: 5,
  }),
  afterParty: afterPartyArb,
  method: methodArb,
  otherEmail: weighted(false, true, 6),
});

const historyArb: fc.Arbitrary<RespondHistory> = fc.record({
  event: fc.record({
    status: fc.oneof(
      { arbitrary: fc.constant<"published">("published"), weight: 6 },
      {
        arbitrary: fc.constantFrom<"draft" | "ongoing" | "finished">(
          "draft",
          "ongoing",
          "finished",
        ),
        weight: 3,
      },
    ),
    attendanceFee: fc.constantFrom(0, 500),
    afterPartyEnabled: fc.boolean(),
    afterPartyFee: fc.constantFrom(0, 1000),
    seats: fc.constantFrom<number | null>(null, 1, 2, 3),
    stripe: fc.boolean(),
    expireFails: weighted(false, true, 3),
  }),
  invitation: fc.record({
    status: fc.constantFrom<"pending" | "accepted" | "declined">(
      "pending",
      "accepted",
      "declined",
    ),
    invalidated: weighted(false, true, 8),
    companions: fc.array(fc.boolean(), { maxLength: 2 }),
    afterParty: afterPartyArb,
    method: methodArb,
    checkedIn: fc.boolean(),
    session: fc.constantFrom<"none" | "fresh" | "row0">(
      "none",
      "fresh",
      "row0",
    ),
  }),
  rows: fc.array(
    fc.record({
      amount: fc.constantFrom(500, 1000, 1500, 3000),
      voided: weighted(false, true, 3),
      stripe: fc.boolean(),
    }),
    { maxLength: 2 },
  ),
  answers: fc.array(answerArb, { minLength: 1, maxLength: 3 }),
});

// ============================================================
// Driver
// ============================================================

type ObservedOutcome =
  | { kind: "ok" }
  | {
      kind: "refused";
      error: string | null;
      code: string | null;
      fields: Record<string, string> | null;
    };

/** 招待・同伴者を DB から直に読み、モデルの Inv と同じ形にする */
async function readInv(id: string): Promise<Inv> {
  const row = await db.query.invitations.findFirst({
    where: eq(invitations.id, id),
  });
  const rows = await db
    .select({
      name: companions.name,
      afterParty: companions.afterPartyAttending,
    })
    .from(companions)
    .where(eq(companions.invitationId, id));
  const sorted: Companion[] = rows
    .map((c) => ({ name: c.name, afterParty: c.afterParty }))
    .sort((a, b) => (a.name < b.name ? -1 : 1));
  return {
    status: (row?.status ?? "pending") as Inv["status"],
    guestName: row?.guestName ?? null,
    guestEmail: row?.guestEmail ?? null,
    afterParty: row?.afterPartyAttendance ?? null,
    method: row?.paymentMethod ?? null,
    checkedIn: row?.checkedIn ?? false,
    checkedInAt: row?.checkedInAt ?? null,
    sessionId: row?.stripeCheckoutSessionId ?? null,
    respondedAt: row?.respondedAt ?? null,
    companions: sorted,
  };
}

async function readRows(id: string): Promise<Row[]> {
  return (await listPayments(id)).map((r) => ({
    amount: r.amount,
    voided: r.voidedAt !== null,
    checkoutSessionId: r.checkoutSessionId,
  }));
}

const g = globalThis as { __mockStripe?: unknown };

async function driver(
  plan: RespondPlan,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> {
  const calls: string[] = [];
  // 本番が出したエラーログ。expire の失敗のほかに出たら、どの法則でも違反にする
  let logged = 0;
  const consoleError = console.error;
  console.error = () => {
    logged++;
  };
  try {
    await resetDb();
    const { event: e, initial } = plan;
    const event = await createEvent({
      status: e.status,
      totalSeats: e.seats,
      attendanceFee: e.attendanceFee,
      afterPartyEnabled: e.afterPartyEnabled,
      afterPartyFee: e.afterPartyFee,
    });
    const inv = await addInvitation({
      eventId: event.id,
      status: initial.status,
      guestName: initial.guestName,
      guestEmail: initial.guestEmail,
      afterPartyAttendance: initial.afterParty,
      paymentMethod: initial.method,
      checkedIn: initial.checkedIn,
      checkedInAt: initial.checkedInAt,
      stripeCheckoutSessionId: initial.sessionId,
      respondedAt: initial.respondedAt,
      invalidatedAt: plan.invalidated ? 1 : null,
      payments: plan.rows.map((r, k) => ({
        amount: r.amount,
        method: r.checkoutSessionId ? ("stripe" as const) : ("cash" as const),
        checkoutSessionId: r.checkoutSessionId,
        voidedAt: r.voided ? 9 : null,
        receivedAt: 100 + k,
      })),
    });
    for (const c of initial.companions) {
      await addCompanion({
        invitationId: inv.id,
        name: c.name,
        afterPartyAttending: c.afterParty,
      });
    }
    g.__mockStripe = e.stripe
      ? {
          checkout: {
            sessions: {
              expire: async (id: string) => {
                calls.push(id);
                if (e.expireFails) throw new Error("expire failed");
                return {};
              },
            },
          },
        }
      : undefined;
    const record = async (i: number) => {
      observe(`state#${i}`, await readInv(inv.id));
      observe(`rows#${i}`, await readRows(inv.id));
    };
    await record(0);
    vi.useFakeTimers({ toFake: ["Date"] });
    for (const [k, a] of plan.answers.entries()) {
      const i = k + 1;
      vi.setSystemTime(answerTime(i));
      calls.length = 0;
      logged = 0;
      const res = await respondToInvitation(
        a.target === "own" ? inv.token : "no-such-token",
        {
          guestName: "ゲスト",
          guestEmail: a.otherEmail ? "other@example.com" : "guest@example.com",
          attendance: a.attendance,
          companions: a.companions.map((wants, n) =>
            wants === null
              ? { name: `同伴${n + 1}` }
              : { name: `同伴${n + 1}`, afterPartyAttending: wants },
          ),
          afterPartyAttendance: a.afterParty,
          paymentMethod: a.method,
        },
      );
      await flushAfter();
      const outcome: ObservedOutcome =
        res === undefined
          ? { kind: "ok" }
          : {
              kind: "refused",
              error: res.error ?? null,
              code: res.code ?? null,
              fields: res.fieldErrors ?? null,
            };
      observe(`outcome#${i}`, outcome);
      observe(`expire#${i}`, [...calls]);
      observe(`logged#${i}`, logged);
      await record(i);
    }
  } catch (error) {
    observe(
      "error",
      error instanceof Error ? error.message : JSON.stringify(error),
    );
  } finally {
    console.error = consoleError;
    vi.useRealTimers();
    // 同じ worker の座席 oracle が Stripe 有効で走らないように戻す
    delete g.__mockStripe;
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
const outcomeAt = (o: ReadonlyArray<Observation>, i: number) =>
  valueAt(o, `outcome#${i}`) as ObservedOutcome | undefined;
const stateAt = (o: ReadonlyArray<Observation>, i: number) =>
  valueAt(o, `state#${i}`) as Inv | undefined;

/**
 * 本番が例外を投げた履歴と、expire の失敗のほかにエラーログを出した回答は、
 * どの法則でも違反にする
 */
function eachAnswer(
  plan: RespondPlan,
  expected: ReadonlyArray<StepExpectation>,
  observations: ReadonlyArray<Observation>,
  law: string,
  compare: (i: number, owed: StepExpectation) => Verdict | undefined,
): Verdict {
  const error = valueAt(observations, "error");
  if (error !== undefined) {
    return violation(
      "error",
      `本番が例外を投げた: ${JSON.stringify(error)}`,
      law,
    );
  }
  for (let i = 0; i < expected.length; i++) {
    const allowed =
      plan.event.expireFails && expected[i].expired.length > 0 ? 1 : 0;
    const logged = valueAt(observations, `logged#${i}`);
    if (i > 0 && typeof logged === "number" && logged > allowed) {
      return violation(
        `logged#${i}`,
        `expire の失敗のほかにエラーログが ${logged} 件出た`,
        law,
      );
    }
    const verdict = compare(i, expected[i]);
    if (verdict) return verdict;
  }
  return pass;
}

/** モデルの結果を観測と同じ形にする。入力の誤りのキー（"*"）は観測の文言で埋める */
function owedOutcome(
  owed: Outcome,
  seen: ObservedOutcome | undefined,
): ObservedOutcome {
  if (owed.kind === "ok") return owed;
  const seenFields = seen?.kind === "refused" ? seen.fields : null;
  // 入力の誤りが重なるとき、どのキーを返すかは決めていない（許す集合）。
  // 観測のキーが誤りのあるキーの空でない部分集合なら、その部分を期待値にする
  const seenKeys = Object.keys(seenFields ?? {});
  const subset =
    owed.rung === 5 &&
    seenKeys.length > 0 &&
    seenKeys.every((key) => owed.fields !== null && key in owed.fields);
  const fields =
    owed.fields === null
      ? null
      : Object.fromEntries(
          Object.entries(owed.fields)
            .filter(([key]) => !subset || seenKeys.includes(key))
            .map(([key, message]) => [
              key,
              message === "*" ? (seenFields?.[key] ?? "*") : message,
            ]),
        );
  return { kind: "refused", error: owed.error, code: owed.code, fields };
}

// ============================================================
// Reach
// ============================================================

const STATES = {
  notFound: "存在しない token で回答して断られる",
  invalidLocked: "無効化した出席の招待は変更できない",
  invalidBeatsStage: "準備中か終了した会でも、無効化が先に断る",
  draft: "準備中の会で断られる",
  finished: "終了した会で断られる",
  closed: "開催中の会で、回答済みの変更を断られる",
  pendingOngoing: "開催中の会で、未回答の招待が回答できる",
  input: "入力の誤りで断られる",
  tooManyCompanions: "同伴者 5 人で断られる",
  emailLocked: "回答済みでメールアドレスを変えて断られる",
  afterPartyMissing: "懇親会が未回答で断られる",
  methodMissing: "請求があるのに支払い方法が無くて断られる",
  prepaidOff: "Stripe 無効で事前払いを選んで断られる",
  prepaidOn: "Stripe 有効の会で、事前払いの出席が通る",
  seatFull: "満席で断られる",
  floorBeatsSeat: "満席でもある回答を、下限が先に断る",
  floorReduce: "出席のまま請求が減る変更を断られる",
  floorDecline: "受領のある出席から辞退して断られる",
  floorAbovePaid: "受領が今の請求額を上回り、受領の合計が下限になって断られる",
  floorUnpaid: "受領が無くても、今の請求額を下回る変更を断られる",
  floorCompanionAfterParty:
    "懇親会に参加する同伴者の分を今の請求額に入れて、下限で断られる",
  firstDecline: "有料の会で、未回答から辞退できる",
  raiseWithPaid: "受領があっても請求が増える変更は通る",
  declineClears: "出席から欠席にして、同伴者・来場記録などが消える",
  afterPartyDisabled: "懇親会が無効な会で、懇親会参加を送っても空で保存される",
  companionsForcedOff: "本人が懇親会に参加しないので、同伴者の参加希望が消える",
  companionFlagOmitted: "同伴者の懇親会の希望を送らないと、不参加で保存される",
  freeDropsMethod: "請求 0 円で、送った支払い方法が空で保存される",
  answeredTwice: "2 回続けて通る回答で、2 回目が上書きする",
  unpaidExpired: "未払いのセッションを消して expire する",
  recordedKept: "受領に記録済みのセッション ID は残る",
  voidedRecordedKept: "取消した受領に記録済みのセッション ID も残る",
  otherRecordedCleared: "別のセッションだけが受領にあるとき、今の ID は消える",
  expireFails: "expire が失敗しても回答は通る",
  stripeOffCleared: "Stripe 無効でも未払いの ID は消え、expire は呼ばない",
} as const;
type StateName = (typeof STATES)[keyof typeof STATES];
const ALL_STATES = Object.values(STATES) as StateName[];

/** 計画とモデルの期待値から、入った状態を数える */
function reached(
  plan: RespondPlan,
  _trace: ReadonlyArray<Observation>,
  expected: ReadonlyArray<StepExpectation>,
): Iterable<string> {
  const s = new Set<StateName>();
  const { event } = plan;
  plan.answers.forEach((a, k) => {
    const before = expected[k];
    const after = expected[k + 1];
    const o = after.outcome;
    const bill = after.bill;
    if (o === null) return;
    if (o.kind === "refused") {
      switch (o.rung) {
        case 0:
          s.add(STATES.notFound);
          break;
        case 1:
          if (o.error === MESSAGES.locked) s.add(STATES.invalidLocked);
          if (event.status === "draft" || event.status === "finished")
            s.add(STATES.invalidBeatsStage);
          break;
        case 2:
          s.add(STATES.draft);
          break;
        case 3:
          s.add(STATES.finished);
          break;
        case 4:
          s.add(STATES.closed);
          break;
        case 5:
          s.add(STATES.input);
          if (a.companions.length > 4) s.add(STATES.tooManyCompanions);
          break;
        case 6:
          s.add(STATES.emailLocked);
          break;
        case 7:
          s.add(STATES.afterPartyMissing);
          break;
        case 8: {
          if (bill === null) break;
          if (a.attendance === "declined") s.add(STATES.floorDecline);
          else if (before.inv.status === "accepted") s.add(STATES.floorReduce);
          if (bill.paid > bill.current) s.add(STATES.floorAbovePaid);
          if (bill.paid === 0) s.add(STATES.floorUnpaid);
          if (before.inv.companions.some((c) => c.afterParty))
            s.add(STATES.floorCompanionAfterParty);
          const heads = 1 + a.companions.length;
          if (
            a.attendance === "accepted" &&
            event.seats !== null &&
            heads > event.seats
          )
            s.add(STATES.floorBeatsSeat);
          break;
        }
        case 9:
          s.add(
            o.error === MESSAGES.input &&
              o.fields?.paymentMethod === MESSAGES.prepaidOff
              ? STATES.prepaidOff
              : STATES.methodMissing,
          );
          break;
        case 10:
          s.add(STATES.seatFull);
          break;
      }
      return;
    }
    const b = before.inv;
    const n = after.inv;
    if (event.stripe && a.method === "prepaid" && n.method === "prepaid")
      s.add(STATES.prepaidOn);
    if (b.status === "pending" && event.status === "ongoing")
      s.add(STATES.pendingOngoing);
    if (
      b.status === "pending" &&
      a.attendance === "declined" &&
      event.attendanceFee > 0
    )
      s.add(STATES.firstDecline);
    if (bill && bill.paid > 0 && bill.total > bill.current)
      s.add(STATES.raiseWithPaid);
    if (
      a.attendance === "declined" &&
      b.status === "accepted" &&
      (b.companions.length > 0 || b.checkedIn || b.method !== null)
    )
      s.add(STATES.declineClears);
    if (
      a.attendance === "accepted" &&
      !event.afterPartyEnabled &&
      a.afterParty === "attending"
    )
      s.add(STATES.afterPartyDisabled);
    if (
      a.attendance === "accepted" &&
      n.afterParty !== "attending" &&
      a.companions.some(Boolean)
    )
      s.add(STATES.companionsForcedOff);
    if (n.afterParty === "attending" && a.companions.includes(null))
      s.add(STATES.companionFlagOmitted);
    if (bill && bill.total === 0 && a.method !== null)
      s.add(STATES.freeDropsMethod);
    if (k > 0 && expected[k].outcome?.kind === "ok")
      s.add(STATES.answeredTwice);
    if (after.expired.length > 0) {
      s.add(STATES.unpaidExpired);
      if (event.expireFails) s.add(STATES.expireFails);
    }
    if (b.sessionId !== null && n.sessionId === b.sessionId) {
      const row = plan.rows.find((r) => r.checkoutSessionId === b.sessionId);
      s.add(row?.voided ? STATES.voidedRecordedKept : STATES.recordedKept);
    }
    if (b.sessionId !== null && n.sessionId === null) {
      if (plan.rows.some((r) => r.checkoutSessionId !== null))
        s.add(STATES.otherRecordedCleared);
      if (!event.stripe) s.add(STATES.stripeOffCleared);
    }
  });
  return s;
}

// ============================================================
// 状態に入る構成済み履歴
// ============================================================

type EventSeed = RespondHistory["event"];
type InvitationSeed = RespondHistory["invitation"];

const EVENT: EventSeed = {
  status: "published",
  attendanceFee: 500,
  afterPartyEnabled: true,
  afterPartyFee: 1000,
  seats: null,
  stripe: false,
  expireFails: false,
};
const PENDING: InvitationSeed = {
  status: "pending",
  invalidated: false,
  companions: [],
  afterParty: null,
  method: null,
  checkedIn: false,
  session: "none",
};
/** 出席・懇親会参加・同伴者なし（請求 1,500 円） */
const ACCEPTED: InvitationSeed = {
  ...PENDING,
  status: "accepted",
  afterParty: "attending",
  method: "onsite",
};

const answer = (over: Partial<Answer> = {}): Answer => ({
  target: "own",
  attendance: "accepted",
  companions: [],
  afterParty: "attending",
  method: "onsite",
  otherEmail: false,
  ...over,
});
const decline = (over: Partial<Answer> = {}): Answer =>
  answer({ attendance: "declined", afterParty: null, method: null, ...over });
const paid = (
  amount: number,
  over: Partial<RespondHistory["rows"][number]> = {},
) => ({
  amount,
  voided: false,
  stripe: false,
  ...over,
});

const built =
  (
    event: Partial<EventSeed>,
    invitation: InvitationSeed,
    answers: ReadonlyArray<Answer>,
    rows: RespondHistory["rows"] = [],
  ) =>
  (_g: RespondHistory): RespondHistory => ({
    event: { ...EVENT, ...event },
    invitation,
    rows,
    answers,
  });

const CONSTRUCTED: Record<StateName, ConstructedHistory<RespondHistory>> = {
  [STATES.notFound]: {
    name: "存在しない token で回答する",
    enters: [STATES.notFound],
    build: built({}, PENDING, [answer({ target: "unknown" })]),
  },
  [STATES.invalidLocked]: {
    name: "無効化した出席の招待で辞退する",
    enters: [STATES.invalidLocked],
    build: built({}, { ...ACCEPTED, invalidated: true }, [decline()]),
  },
  [STATES.invalidBeatsStage]: {
    name: "準備中の会で、無効化した未回答の招待に回答する",
    enters: [STATES.invalidBeatsStage],
    build: built({ status: "draft" }, { ...PENDING, invalidated: true }, [
      answer(),
    ]),
  },
  [STATES.draft]: {
    name: "準備中の会で回答する",
    enters: [STATES.draft],
    build: built({ status: "draft" }, PENDING, [answer()]),
  },
  [STATES.finished]: {
    name: "終了した会で回答する",
    enters: [STATES.finished],
    build: built({ status: "finished" }, ACCEPTED, [decline()]),
  },
  [STATES.closed]: {
    name: "開催中の会で、出席を辞退に変える",
    enters: [STATES.closed],
    build: built(
      { status: "ongoing", attendanceFee: 0, afterPartyFee: 0 },
      ACCEPTED,
      [decline()],
    ),
  },
  [STATES.pendingOngoing]: {
    name: "開催中の会で、未回答の招待が出席する",
    enters: [STATES.pendingOngoing],
    build: built({ status: "ongoing" }, PENDING, [answer()]),
  },
  [STATES.input]: {
    name: "同伴者付き・懇親会参加で辞退する",
    enters: [STATES.input],
    build: built({}, PENDING, [
      decline({ companions: [true], afterParty: "attending" }),
    ]),
  },
  [STATES.tooManyCompanions]: {
    name: "同伴者 5 人で出席する",
    enters: [STATES.tooManyCompanions],
    build: built({}, PENDING, [
      answer({ companions: [true, true, true, true, true] }),
    ]),
  },
  [STATES.emailLocked]: {
    name: "回答済みの招待で、別のメールアドレスで回答し直す",
    enters: [STATES.emailLocked],
    build: built({}, ACCEPTED, [
      answer({ otherEmail: true, companions: [true] }),
    ]),
  },
  [STATES.afterPartyMissing]: {
    name: "懇親会が有効な会で、懇親会を答えずに出席する",
    enters: [STATES.afterPartyMissing],
    build: built({}, PENDING, [answer({ afterParty: null })]),
  },
  [STATES.methodMissing]: {
    name: "有料の会で、支払い方法を選ばずに出席する",
    enters: [STATES.methodMissing],
    build: built({}, PENDING, [answer({ method: null })]),
  },
  [STATES.prepaidOff]: {
    name: "Stripe 無効の会で、事前払いで出席する",
    enters: [STATES.prepaidOff],
    build: built({ seats: 1 }, PENDING, [
      answer({ method: "prepaid", companions: [true] }),
    ]),
  },
  [STATES.prepaidOn]: {
    name: "Stripe 有効の会で、事前払いで出席する",
    enters: [STATES.prepaidOn],
    build: built({ stripe: true }, PENDING, [answer({ method: "prepaid" })]),
  },
  [STATES.seatFull]: {
    name: "2 席の会で、同伴者 2 人と出席する",
    enters: [STATES.seatFull],
    build: built({ seats: 2 }, PENDING, [
      answer({ companions: [false, false] }),
    ]),
  },
  [STATES.floorBeatsSeat]: {
    name: "1 席の会で、受領 1,500 円の出席が懇親会をやめて同伴者を足す",
    enters: [STATES.floorBeatsSeat],
    build: built(
      { seats: 1 },
      ACCEPTED,
      [answer({ afterParty: "declined", companions: [false] })],
      [paid(1500)],
    ),
  },
  [STATES.floorReduce]: {
    name: "受領 1,500 円の出席が懇親会をやめる",
    enters: [STATES.floorReduce],
    build: built(
      {},
      ACCEPTED,
      [answer({ afterParty: "declined" })],
      [paid(1500)],
    ),
  },
  [STATES.floorDecline]: {
    name: "受領 1,500 円の出席が辞退する",
    enters: [STATES.floorDecline],
    build: built({}, ACCEPTED, [decline()], [paid(1500)]),
  },
  [STATES.floorAbovePaid]: {
    name: "受領 3,000 円の欠席の招待が、1,500 円の出席に戻す",
    enters: [STATES.floorAbovePaid],
    build: built(
      {},
      { ...PENDING, status: "declined" },
      [answer()],
      [paid(3000)],
    ),
  },
  [STATES.floorUnpaid]: {
    name: "受領の無い出席が同伴者を減らす",
    enters: [STATES.floorUnpaid],
    build: built({}, { ...ACCEPTED, companions: [false] }, [answer()]),
  },
  [STATES.floorCompanionAfterParty]: {
    name: "同伴者も懇親会に参加する出席が、同伴者だけ懇親会をやめる",
    enters: [STATES.floorCompanionAfterParty],
    build: built({}, { ...ACCEPTED, companions: [true] }, [
      answer({ companions: [false] }),
    ]),
  },
  [STATES.firstDecline]: {
    name: "有料の会で、未回答から辞退する",
    enters: [STATES.firstDecline],
    build: built({}, PENDING, [decline()]),
  },
  [STATES.raiseWithPaid]: {
    name: "受領 500 円の出席が懇親会に参加する",
    enters: [STATES.raiseWithPaid],
    build: built(
      {},
      { ...ACCEPTED, afterParty: "declined" },
      [answer()],
      [paid(500)],
    ),
  },
  [STATES.declineClears]: {
    name: "無料の会で、来場済み・同伴者付きの出席から辞退する",
    enters: [STATES.declineClears],
    build: built(
      { attendanceFee: 0, afterPartyFee: 0 },
      { ...ACCEPTED, companions: [true], checkedIn: true },
      [decline()],
    ),
  },
  [STATES.afterPartyDisabled]: {
    name: "懇親会が無効な会で、懇親会参加と同伴者の参加希望を送る",
    enters: [STATES.afterPartyDisabled],
    build: built({ afterPartyEnabled: false }, PENDING, [
      answer({ companions: [true] }),
    ]),
  },
  [STATES.companionsForcedOff]: {
    name: "懇親会不参加で、同伴者の参加希望を送る",
    enters: [STATES.companionsForcedOff],
    build: built({}, PENDING, [
      answer({ afterParty: "declined", companions: [true, false] }),
    ]),
  },
  [STATES.companionFlagOmitted]: {
    name: "懇親会に参加し、同伴者の懇親会の希望を送らずに出席する",
    enters: [STATES.companionFlagOmitted],
    build: built({}, PENDING, [answer({ companions: [null] })]),
  },
  [STATES.freeDropsMethod]: {
    name: "無料の会で、Stripe 無効なのに事前払いを送る",
    enters: [STATES.freeDropsMethod],
    build: built({ attendanceFee: 0, afterPartyFee: 0 }, PENDING, [
      answer({ method: "prepaid", companions: [true] }),
    ]),
  },
  [STATES.answeredTwice]: {
    name: "出席したあと同伴者を足す",
    enters: [STATES.answeredTwice],
    build: built({}, PENDING, [answer(), answer({ companions: [true] })]),
  },
  [STATES.unpaidExpired]: {
    name: "未払いのセッションがある出席が同伴者を足す",
    enters: [STATES.unpaidExpired],
    build: built({ stripe: true }, { ...ACCEPTED, session: "fresh" }, [
      answer({ companions: [false] }),
    ]),
  },
  [STATES.recordedKept]: {
    name: "受領に記録済みのセッションがある出席が同伴者を足す",
    enters: [STATES.recordedKept],
    build: built(
      { stripe: true },
      { ...ACCEPTED, session: "row0" },
      [answer({ companions: [false] })],
      [paid(1500, { stripe: true })],
    ),
  },
  [STATES.voidedRecordedKept]: {
    name: "取消した受領に記録済みのセッションがある出席が回答し直す",
    enters: [STATES.voidedRecordedKept],
    build: built(
      { stripe: true },
      { ...ACCEPTED, session: "row0" },
      [answer()],
      [paid(1500, { stripe: true, voided: true })],
    ),
  },
  [STATES.otherRecordedCleared]: {
    name: "別のセッションの受領がある出席で、未払いのセッションを消す",
    enters: [STATES.otherRecordedCleared],
    build: built(
      { stripe: true },
      { ...ACCEPTED, session: "fresh" },
      [answer({ companions: [true] })],
      [paid(1500, { stripe: true })],
    ),
  },
  [STATES.expireFails]: {
    name: "expire が失敗する会で、未払いのセッションがある出席が回答し直す",
    enters: [STATES.expireFails],
    build: built(
      { stripe: true, expireFails: true },
      { ...ACCEPTED, session: "fresh" },
      [answer()],
    ),
  },
  [STATES.stripeOffCleared]: {
    name: "Stripe 無効の会で、未払いのセッションがある出席が回答し直す",
    enters: [STATES.stripeOffCleared],
    build: built({}, { ...ACCEPTED, session: "fresh" }, [answer()]),
  },
};

function histories(states: ReadonlyArray<StateName>) {
  return {
    arbitrary: historyArb,
    states,
    measured: ALL_STATES.filter((state) => !states.includes(state)),
    runs: 40,
    fixedSeeds: [20261205],
    constructed: states.map((state) => CONSTRUCTED[state]),
  };
}

/** 最後に記録した checkpoint（prefix で始まるもの）の値を書き換えた trace を返す */
function corruptLast(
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

const DECISION =
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: respondToInvitation の判定とコメントを根拠に法則 R1〜R5 を採用";
const LIMITS =
  "招待 1 件の会だけを見る（座席の判定式は seats.oracle.db.test.ts の Z1）。直列の履歴だけ（同時に押されたときは見ない）。回答のあとのメールの中身と revalidatePath は見ない。入力の誤りが重なるとき、どのキーを返すかは決めていない（誤りのあるキーの空でない部分集合を許す）。料金は参加費 0/500 円、懇親会費 0/1,000 円、受領は 0〜2 行、回答は 3 回まで";

const shared = {
  resolve: resolveRespond,
  model: (plan: RespondPlan) => expectedRespond(plan),
  reached,
  driver,
};

// ============================================================
// 法則
// ============================================================

oracleProperty({
  ...shared,
  id: "respond-R1-refusal-order",
  law: {
    statement:
      "回答は表の上から最初に当たる理由で断る（0 招待が見つからない、1 無効化、2 準備中、3 期限切れ、4 回答済みで開催中、5 入力の誤り、6 回答済みでメールアドレスを変える、7 懇親会が未回答、8 請求の下限、9 支払い方法、10 満席）。断った回答は招待・同伴者・受領の行・セッション ID を変えず、expire を呼ばない",
    authority: `src/app/i/[token]/_actions.ts respondToInvitation の各判定と、そのコメント（「無効化チェック。招待状の表示（selectInvitationView）と同じく、イベントの段階より先に見る（K4）」「回答変更の制約チェック」「編集時の guestEmail 改ざん防止」）。${DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/app/i/[token]/_actions.ts#respondToInvitation"],
  histories: histories([
    STATES.notFound,
    STATES.invalidLocked,
    STATES.invalidBeatsStage,
    STATES.draft,
    STATES.finished,
    STATES.closed,
    STATES.pendingOngoing,
    STATES.input,
    STATES.tooManyCompanions,
    STATES.emailLocked,
    STATES.afterPartyMissing,
    STATES.methodMissing,
    STATES.prepaidOff,
    STATES.prepaidOn,
    STATES.seatFull,
    STATES.floorBeatsSeat,
  ]),
  check: (plan, observations, expected) =>
    eachAnswer(plan, expected, observations, "R1", (i, owed) => {
      if (owed.outcome === null) return undefined;
      const seen = outcomeAt(observations, i);
      const outcome = differs(
        `outcome#${i}`,
        "R1",
        seen,
        owedOutcome(owed.outcome, seen),
      );
      if (outcome) return outcome;
      if (seen?.kind !== "refused") return undefined;
      return (
        differs(
          `state#${i}`,
          "R1",
          stateAt(observations, i),
          stateAt(observations, i - 1),
        ) ??
        differs(`expire#${i}`, "R1", valueAt(observations, `expire#${i}`), [])
      );
    }),
  calibrations: [
    {
      name: "準備中の会なのに回答を受け付ける",
      law: "R1",
      history: { constructed: CONSTRUCTED[STATES.draft].name },
      corrupt: (trace) =>
        corruptLast(trace, "outcome#", () => ({ kind: "ok" })),
    },
    {
      name: "満席で断ったのに同伴者を書き換える",
      law: "R1",
      history: { constructed: CONSTRUCTED[STATES.seatFull].name },
      corrupt: (trace) =>
        corruptLast(trace, "state#", (v) => ({
          ...(v as Inv),
          companions: [{ name: "同伴1", afterParty: false }],
        })),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "respond-R2-billing-floor",
  law: {
    statement:
      "新しい請求額が、今の請求額と取消されていない受領の合計の大きい方を下回る回答は断る",
    authority: `src/lib/payment.ts calcChangeFloor の JSDoc（「現請求額と受領額の大きい方を下限にすることで、一部受領済み（差額あり）でも『今の請求額より安くなる変更』を防ぐ」）、respondToInvitation のコメント「減額方向の変更はセルフサービスで受け付けない」。${DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/app/i/[token]/_actions.ts#respondToInvitation"],
  histories: histories([
    STATES.floorReduce,
    STATES.floorDecline,
    STATES.floorAbovePaid,
    STATES.floorUnpaid,
    STATES.firstDecline,
    STATES.raiseWithPaid,
    STATES.floorCompanionAfterParty,
  ]),
  check: (plan, observations, expected) =>
    eachAnswer(plan, expected, observations, "R2", (i, owed) => {
      if (owed.outcome === null) return undefined;
      const seen = outcomeAt(observations, i);
      return differs(
        `outcome#${i}`,
        "R2",
        seen?.kind === "refused" && seen.error === MESSAGES.floor,
        owed.floorRefused,
      );
    }),
  calibrations: [
    {
      name: "受領のある出席の辞退を受け付ける",
      law: "R2",
      history: { constructed: CONSTRUCTED[STATES.floorDecline].name },
      corrupt: (trace) =>
        corruptLast(trace, "outcome#", () => ({ kind: "ok" })),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "respond-R3-saved-answer",
  law: {
    statement:
      "通った回答は送った内容と回答日時を保存する。ただし欠席は同伴者・懇親会・支払い方法を空にし来場記録を戻す。懇親会が無効な会では懇親会を空にする。本人が懇親会に参加しないなら同伴者も参加しない。請求 0 なら支払い方法を空にする",
    authority: `respondToInvitation のコメント（「欠席（declined）は懇親会・支払い方法を未回答扱いに戻す。懇親会が無効なイベントでは入力自体を受理しない」「本人が懇親会参加でない場合、同伴者だけの参加はできない（全件 false に強制）」「請求額 0 なら支払い方法は不要（指定されていても無視）」）。${DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/app/i/[token]/_actions.ts#respondToInvitation"],
  histories: histories([
    STATES.declineClears,
    STATES.afterPartyDisabled,
    STATES.companionsForcedOff,
    STATES.freeDropsMethod,
    STATES.companionFlagOmitted,
    STATES.answeredTwice,
  ]),
  check: (plan, observations, expected) =>
    eachAnswer(plan, expected, observations, "R3", (i, owed) => {
      if (owed.outcome?.kind !== "ok") return undefined;
      const seen = stateAt(observations, i);
      // セッション ID は R5 が見る
      return differs(`state#${i}`, "R3", seen && { ...seen, sessionId: null }, {
        ...owed.inv,
        sessionId: null,
      });
    }),
  calibrations: [
    {
      name: "辞退しても来場記録が残る",
      law: "R3",
      history: { constructed: CONSTRUCTED[STATES.declineClears].name },
      corrupt: (trace) =>
        corruptLast(trace, "state#", (v) => ({
          ...(v as Inv),
          checkedIn: true,
        })),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "respond-R4-receipts-untouched",
  law: {
    statement: "どの回答も（通っても断られても）payments の行を変えない",
    authority: `respondToInvitation のコメント「受領の記録（payments）には一切触れない（受領記録は不変）」。${DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/app/i/[token]/_actions.ts#respondToInvitation"],
  histories: histories([
    STATES.raiseWithPaid,
    STATES.floorDecline,
    STATES.voidedRecordedKept,
  ]),
  check: (plan, observations, expected) =>
    eachAnswer(plan, expected, observations, "R4", (i, owed) =>
      differs(`rows#${i}`, "R4", valueAt(observations, `rows#${i}`), owed.rows),
    ),
  calibrations: [
    {
      name: "懇親会の追加で受領額が書き換わる",
      law: "R4",
      history: { constructed: CONSTRUCTED[STATES.raiseWithPaid].name },
      corrupt: (trace) =>
        corruptLast(trace, "rows#", (v) =>
          (v as Row[]).map((r) => ({ ...r, amount: r.amount + 1000 })),
        ),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "respond-R5-unpaid-session",
  law: {
    statement:
      "通った回答で、招待のセッション ID がどの受領の行（取消済みも）にも無ければ ID を消し、Stripe が有効なら expire を 1 回呼ぶ。expire が失敗しても回答は通る。記録済みの ID は残し、expire しない",
    authority: `respondToInvitation のコメント（「未決済のまま残っている Checkout セッション（あれば失効させる対象）。決済済みのセッション ID は監査用の保存値なので触らない」「expire の失敗は回答処理を止めない」）、src/lib/stripe-payment.ts isCheckoutSessionRecorded の JSDoc（取消済みの行も記録済みとして数える）。${DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/app/i/[token]/_actions.ts#respondToInvitation"],
  histories: histories([
    STATES.unpaidExpired,
    STATES.recordedKept,
    STATES.voidedRecordedKept,
    STATES.otherRecordedCleared,
    STATES.expireFails,
    STATES.stripeOffCleared,
  ]),
  check: (plan, observations, expected) =>
    eachAnswer(plan, expected, observations, "R5", (i, owed) => {
      const session = differs(
        `state#${i}`,
        "R5",
        stateAt(observations, i)?.sessionId,
        owed.inv.sessionId,
      );
      if (session || i === 0) return session;
      const expire = differs(
        `expire#${i}`,
        "R5",
        valueAt(observations, `expire#${i}`),
        owed.expired,
      );
      if (expire) return expire;
      // expire が失敗しても回答は通る
      if (owed.expired.length === 0) return undefined;
      return differs(
        `outcome#${i}`,
        "R5",
        outcomeAt(observations, i)?.kind,
        "ok",
      );
    }),
  calibrations: [
    {
      name: "未払いのセッションを expire しない",
      law: "R5",
      history: { constructed: CONSTRUCTED[STATES.unpaidExpired].name },
      corrupt: (trace) => corruptLast(trace, "expire#", () => []),
    },
    {
      name: "expire が失敗したら回答を断る",
      law: "R5",
      history: { constructed: CONSTRUCTED[STATES.expireFails].name },
      corrupt: (trace) =>
        corruptLast(trace, "outcome#", () => ({
          kind: "refused",
          error: "expire failed",
          code: null,
          fields: null,
        })),
    },
  ],
});
