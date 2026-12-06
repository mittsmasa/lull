/*
 * この oracle は、受付の来場の記録が、記録・取り消し・一括記録・照会をどの順で重ねても
 * 人（招待の本人・同伴者）ごとの「来場の記録（最初の時刻）」として正しく残ることを
 * 保証する。test DB を通して本物の Server Action を呼び、結果と DB の来場状態を比べる。
 * 対象は受付の _actions.ts の lookupInvitationByToken・performCheckIn・undoCheckIn・
 * performBulkCheckIn と、返り値の集計 getCheckInSummary。
 *
 * ```ts
 * await performCheckIn(eventId, invId, "guest")   // → 未記録なら今の時刻で記録し { checkedInAt: 今, updated: true }
 *                                                 // → 記録済みなら変えずに { checkedInAt: 記録の時刻, updated: false }
 * await undoCheckIn(eventId, invId, "companion", compId) // → その人の記録を消す
 * await performBulkCheckIn(eventId, invId)        // → 本人と同伴者全員のうち未記録の人を同じ時刻で記録
 * await lookupInvitationByToken(eventId, token)   // → found / already_checked_in（本人の記録の時刻）。何も変えない
 * await performCheckIn(draftEventId, invId, "guest") // → { code: "not_started" }。何も変えない
 * ```
 *
 * 間違えやすいのは、記録の時刻が「最初に記録した時刻」だということ。記録済みの人を
 * もう一度記録しても（一括記録で本人がすでに来場済みでも）時刻は変わらず、返り値も
 * 記録の時刻を返す。一方、取り消してから記録し直すと新しい時刻になる。
 *
 * 動く部品は、人ごとの記録（時刻か無し）と、会の段階（開催前・開催中・終了）、招待の
 * 状態（出席・未回答・欠席）と無効化。
 *
 * 法則は 5 つ。
 * R1：開催中・終了の会でメンバーが行う記録・取り消し・一括記録のどの列でも、各操作の
 *     あとの DB の来場状態はモデルと一致する。記録は未記録の人だけをその時刻で記録し、
 *     取り消しは記録を消し、一括記録は本人と同伴者全員に同じ時刻で記録を行う。
 * R2：通った記録は checkedInAt（操作のあとのその人の記録の時刻）と updated（この呼び
 *     出しで記録したか）を返す。一括記録は今の時刻、本人の updated、同伴者全員の
 *     { id, updated }（順序は問わない）を返す。summary は操作のあとの「この会の出席で
 *     無効化していない招待」の本人数・同伴者数・来場済みの本人数・来場済みの同伴者数。
 * R3：断られた記録・取り消し・一括記録は、非メンバー → forbidden、開催前 →
 *     not_started、招待がこの会に無い → not_found、（記録・一括記録のみ）出席以外 →
 *     not_accepted、無効化 → invalidated、同伴者の指定なし → companion_required、
 *     その招待の同伴者でない → companion_not_found の順で最初に当たるコードを返し、
 *     DB の来場状態を変えない。取り消しは招待の状態を問わない。
 * R4：照会は、知らない token → invalid_qr、別の会 → other_event（氏名を返さない）、
 *     無効化 → invalidated、未回答 → pending、欠席 → declined（この 3 つは氏名と招待者を
 *     返す）。出席なら本人の記録で already_checked_in（記録の時刻）か found を返し、
 *     本人・同伴者の記録はモデルと一致する。招待者名はメンバーの今の表示名、外れて
 *     いれば発行時の名前 +「（削除済み）」。出席の照会は、メールアドレス・支払い方法・
 *     懇親会の回答（本人・同伴者）・同伴者の名前を回答のまま返し、懇親会の人数は請求と
 *     同じ数（懇親会が無効なら 0）、請求は今の料金と回答から出した内訳、受領は取り消して
 *     いない行を受領日時の古い順（同時刻は記録した順）に並べたものとその合計。照会は
 *     何も変えない。
 * R5：来場の記録を変えた記録・取り消し・一括記録は、会の画面（layout ごと）とその招待の
 *     ページを再検証する。断った操作と照会は再検証しない。
 * 法則が破れると、来場済みの人の時刻が書き換わる、断ったはずの記録が残る、受付の
 * 来場者数が DB とずれる、受付で見る受領額や懇親会の人数が実際と違う、ホームや招待
 * ページの来場表示が古いまま残る、といったことが起きる。どの法則も、本番が例外を投げた履歴を
 * 違反にする。
 *
 * 履歴は、段階と料金（懇親会の有効・無効を含む）を選んだ会に招待を 1〜3 件（状態・
 * 無効化・同伴者 0〜3 人・はじめの記録・メール・支払い方法・懇親会の回答・受領 0〜4 行）
 * 作り、記録・取り消し・一括記録・照会を 8 件まで並べたもの。対象には別の会の招待
 * （同伴者 1 人）と、よその招待の同伴者、同伴者の指定なしも入る。未回答・欠席や、出席で
 * 無効化した招待にも同伴者と記録を作る（アプリでは欠席への変更と無効化が消すので起きない
 * が、集計が出席で無効化していない招待だけを数えること、記録・一括記録が無効化を断ることを見分ける）。
 * 別の会はこの会より先に、開催前か開催中かを逆にして作り、メンバーでない人はその別の会の
 * メンバーにする（会やメンバーを別の会と取り違えると結果が変わる）。各操作の時刻は
 * はじめの記録より後で、操作ごとに進む（Date だけを偽の時計にする）。モデル
 * （checkin.oracle.model.ts）は法則の文から各操作の結果と記録を出す。Driver は履歴ごとに
 * test DB を空にし、factories で会と招待を作って action を呼び、操作のたびに全員の記録を
 * DB から読む。
 *
 * 受領は取り消した行と同時刻の行を混ぜ、懇親会を無効にした会にも参加の回答を残す。
 * 再検証は、test DB の setup が置き換えた revalidatePath の呼び出しを操作ごとに読む。
 *
 * 限界：直列の履歴だけを見る（同時の記録・二重押しの競合は見ない）。一括記録の
 * トランザクション（途中で失敗したら全部戻る）は観測しない。記録は来場フラグと時刻が
 * そろった形だけを作る（アプリの書き込みがいつもそうするため）。エラー文は見ない。
 * 記録を変えずに通った操作の再検証は問わない。
 */
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type {
  ConstructedHistory,
  Observation,
  Verdict,
} from "@tanstack/oracles";
import fc from "fast-check";
import { vi } from "vite-plus/test";
import {
  lookupInvitationByToken,
  performBulkCheckIn,
  performCheckIn,
  undoCheckIn,
} from "@/app/(main)/events/[eventId]/(fullscreen)/reception/_actions";
import { db } from "@/db";
import { companions, invitations } from "@/db/schema";
import type { ReceptionError } from "@/lib/reception";
import {
  addCompanion,
  addEventMember,
  addInvitation,
  createEvent,
  createUser,
} from "../db/factories";
import { loginAs } from "../db/helpers/auth";
import { resetDb } from "../db/reset";
import {
  type AfterPartyAnswer,
  type Arrival,
  type Arrivals,
  attendsParty,
  checkoutSessionOf,
  companionName,
  type CheckInAction,
  type CheckInExpectation,
  type CheckInHistory,
  type CheckInPlan,
  type CheckInStep,
  type ErrorCode,
  companionPerson,
  EVENT_ID,
  expectedCheckIn,
  type Fees,
  type Group,
  groupPerson,
  guestEmailOf,
  guestName,
  MEMBER_NAME,
  OTHER_COMPANIONS,
  type Outcome,
  type PaymentMethodAnswer,
  type PaymentSeed,
  paymentId,
  type Person,
  resolveCheckIn,
  snapshotName,
  tokenOf,
} from "./checkin.oracle.model";

// ============================================================
// 履歴の文法
// ============================================================

/** はじめの記録。無し、か 1〜999 の時刻（操作の時刻より前） */
const arrivalArb: fc.Arbitrary<Arrival> = fc.oneof(
  { arbitrary: fc.constant(null), weight: 2 },
  { arbitrary: fc.integer({ min: 1, max: 999 }), weight: 1 },
);
/**
 * 受領の行。受領日時は 3 通りにして同時刻の行も作る（同時刻は記録した順に並ぶ）。
 * 取り消した行も混ぜる
 */
const paymentArb: fc.Arbitrary<PaymentSeed> = fc.record({
  amount: fc.constantFrom(500, 1000, 3000),
  method: fc.constantFrom<PaymentSeed["method"]>(
    "stripe",
    "cash",
    "electronic",
    "manual",
  ),
  receivedAt: fc.constantFrom(100, 200, 300),
  voided: fc.oneof(
    { arbitrary: fc.constant(false), weight: 3 },
    { arbitrary: fc.constant(true), weight: 1 },
  ),
});
/** 会の料金。懇親会を無効にした会でも、懇親会の回答は残る（後から無効にした場合） */
const feesArb: fc.Arbitrary<Fees> = fc.record({
  attendanceFee: fc.constantFrom(0, 1000, 3000),
  afterPartyEnabled: fc.oneof(
    { arbitrary: fc.constant(true), weight: 3 },
    { arbitrary: fc.constant(false), weight: 1 },
  ),
  afterPartyFee: fc.constantFrom(0, 2000, 4500),
});
/**
 * 招待。未回答・欠席の招待にも同伴者と記録を作る。アプリでは欠席への変更と無効化が
 * 同伴者と記録を消すので起きない形だが、集計が出席で無効化していない招待だけを数えること、取り消しが
 * 招待の状態を問わないことを見分けるために作る
 */
const groupArb: fc.Arbitrary<Group> = fc.record({
  status: fc.oneof(
    { arbitrary: fc.constant<"accepted">("accepted"), weight: 4 },
    { arbitrary: fc.constant<"pending">("pending"), weight: 1 },
    { arbitrary: fc.constant<"declined">("declined"), weight: 1 },
  ),
  invalidated: fc.oneof(
    { arbitrary: fc.constant(false), weight: 5 },
    { arbitrary: fc.constant(true), weight: 1 },
  ),
  inviterGone: fc.oneof(
    { arbitrary: fc.constant(false), weight: 3 },
    { arbitrary: fc.constant(true), weight: 1 },
  ),
  guest: arrivalArb,
  companions: fc.array(arrivalArb, { maxLength: 3 }),
  email: fc.boolean(),
  paymentMethod: fc.constantFrom<PaymentMethodAnswer>(
    null,
    "prepaid",
    "onsite",
  ),
  afterParty: fc.oneof(
    { arbitrary: fc.constant<AfterPartyAnswer>("attending"), weight: 2 },
    { arbitrary: fc.constant<AfterPartyAnswer>("declined"), weight: 1 },
    { arbitrary: fc.constant<AfterPartyAnswer>(null), weight: 1 },
  ),
  companionParty: fc.nat({ max: 7 }),
  payments: fc.array(paymentArb, { maxLength: 4 }),
});
const groupRefArb = fc.oneof(
  { arbitrary: fc.nat({ max: 2 }), weight: 6 },
  { arbitrary: fc.constant<"other">("other"), weight: 1 },
);
const actionArb: fc.Arbitrary<CheckInAction> = fc.oneof(
  {
    arbitrary: fc.record({
      type: fc.constantFrom<"checkIn" | "undo">("checkIn", "undo"),
      group: groupRefArb,
      who: fc.oneof(
        { arbitrary: fc.constant<"guest">("guest"), weight: 3 },
        { arbitrary: fc.constant<"missing">("missing"), weight: 1 },
        {
          arbitrary: fc.record({
            own: fc.oneof(
              { arbitrary: fc.constant(true), weight: 4 },
              { arbitrary: fc.constant(false), weight: 1 },
            ),
            pick: fc.nat({ max: 3 }),
          }),
          weight: 4,
        },
      ),
    }),
    weight: 6,
  },
  {
    arbitrary: fc.record({
      type: fc.constant<"bulk">("bulk"),
      group: groupRefArb,
    }),
    weight: 2,
  },
  {
    arbitrary: fc.record({
      type: fc.constant<"lookup">("lookup"),
      token: fc.oneof(
        { arbitrary: fc.nat({ max: 2 }), weight: 4 },
        { arbitrary: fc.constant<"other">("other"), weight: 1 },
        { arbitrary: fc.constant<"unknown">("unknown"), weight: 1 },
      ),
    }),
    weight: 2,
  },
);
const historyArb: fc.Arbitrary<CheckInHistory> = fc.record({
  eventStatus: fc.oneof(
    { arbitrary: fc.constant<"ongoing">("ongoing"), weight: 4 },
    { arbitrary: fc.constant<"finished">("finished"), weight: 2 },
    { arbitrary: fc.constant<"draft">("draft"), weight: 1 },
    { arbitrary: fc.constant<"published">("published"), weight: 1 },
  ),
  fees: feesArb,
  member: fc.oneof(
    { arbitrary: fc.constant(true), weight: 8 },
    { arbitrary: fc.constant(false), weight: 1 },
  ),
  groups: fc.array(groupArb, { minLength: 1, maxLength: 3 }),
  actions: fc.array(actionArb, { minLength: 1, maxLength: 8 }),
});

// ============================================================
// Driver
// ============================================================

/** DB の id と、モデルの人の呼び名の対応。招待は inv-<本人>、同伴者は comp-<同伴者> */
const invitationId = (g: number | "other") => `inv-${groupPerson(g)}`;
const companionId = (person: Person) => `comp-${person}`;
const personOf = (id: string) => id.replace(/^(inv|comp)-/, "");

/**
 * revalidatePath の呼び出しの記録。test DB の setup が「path (type)」の形で
 * globalThis に積む（vi.mock のインスタンスはテストファイルごとに分かれるため）
 */
const revalidated = globalThis as { __revalidated?: string[] };
/** この操作で呼ばれた revalidatePath を path の順に並べる */
const revalidatedPaths = () => [...(revalidated.__revalidated ?? [])].sort();

type ObservedArrival = { checkedIn: boolean; at: Arrival };
type ObservedState = Record<Person, ObservedArrival>;

/** 全員の来場フラグと時刻を DB から直に読む */
async function readState(): Promise<ObservedState> {
  const state: ObservedState = {};
  const invs = await db
    .select({
      id: invitations.id,
      checkedIn: invitations.checkedIn,
      at: invitations.checkedInAt,
    })
    .from(invitations);
  const comps = await db
    .select({
      id: companions.id,
      checkedIn: companions.checkedIn,
      at: companions.checkedInAt,
    })
    .from(companions);
  for (const r of [...invs, ...comps])
    state[personOf(r.id)] = { checkedIn: r.checkedIn, at: r.at };
  return state;
}

const byPerson = <T extends { person: Person }>(xs: T[]) =>
  xs.sort((a, b) => (a.person < b.person ? -1 : 1));

/** 断られた結果。エラー文（見出しの文言）は見ず、コードと照会の氏名・招待者だけを比べる */
const refused = (res: ReceptionError): Outcome => ({
  ok: false,
  code: res.code as ErrorCode,
  who: res.who ?? null,
});

/** action の返り値を、モデルの Outcome の形に直す（エラー文は見ない） */
async function run(eventId: string, s: CheckInStep): Promise<Outcome> {
  if (s.type === "lookup") {
    const res = await lookupInvitationByToken(eventId, tokenOf(s.token));
    if (!res.ok) return refused(res);
    const inv = res.invitation;
    return {
      ok: true,
      type: "lookup",
      code: res.code,
      at: res.code === "already_checked_in" ? res.checkedInAt : null,
      guestName: inv.guestName,
      inviterDisplayName: inv.inviterDisplayName,
      people: byPerson([
        {
          person: personOf(inv.id),
          checkedIn: inv.checkedIn,
          at: inv.checkedInAt,
        },
        ...inv.companions.map((c) => ({
          person: personOf(c.id),
          checkedIn: c.checkedIn,
          at: c.checkedInAt,
        })),
      ]),
      guestEmail: inv.guestEmail,
      afterPartyAttendance: inv.afterPartyAttendance,
      afterPartyCount: inv.afterPartyCount,
      payment: inv.payment,
      companions: byPerson(
        inv.companions.map((c) => ({
          person: personOf(c.id),
          name: c.name,
          afterPartyAttending: c.afterPartyAttending,
        })),
      ),
    };
  }
  const inv = invitationId(s.group);
  if (s.type === "bulk") {
    const res = await performBulkCheckIn(eventId, inv);
    if (!res.ok) return refused(res);
    return {
      ok: true,
      type: "bulk",
      at: res.checkedInAt,
      guest: res.guest.updated,
      companions: byPerson(
        res.companions.map((c) => ({
          person: personOf(c.id),
          updated: c.updated,
        })),
      ),
      summary: res.summary,
    };
  }
  const [targetType, targetId] =
    s.target.kind === "guest"
      ? (["guest", undefined] as const)
      : s.target.kind === "missing"
        ? (["companion", undefined] as const)
        : (["companion", companionId(s.target.person)] as const);
  if (s.type === "undo") {
    const res = await undoCheckIn(eventId, inv, targetType, targetId);
    if (!res.ok) return refused(res);
    return { ok: true, type: "undo", summary: res.summary };
  }
  const res = await performCheckIn(eventId, inv, targetType, targetId);
  if (!res.ok) return refused(res);
  return {
    ok: true,
    type: "checkIn",
    at: res.checkedInAt,
    updated: res.updated,
    summary: res.summary,
  };
}

async function driver(
  plan: CheckInPlan,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> {
  // 記録の時刻は Date.now() から取るので、Date だけを偽の時計にして操作ごとに進める
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    await resetDb();
    // 別の会を先に、この会と開催前か開催中かを逆にして作る。会を id で引かない・
    // 別の会のメンバーを通す、といった取り違えが、結果の違いになって見える
    const other = await createEvent({
      id: "ev-other",
      status:
        plan.eventStatus === "ongoing" || plan.eventStatus === "finished"
          ? "published"
          : "ongoing",
    });
    // メンバーでない人は、別の会のメンバー
    const stranger = await createUser();
    await addEventMember({ eventId: other.id, userId: stranger.id });
    const user = await createUser();
    const event = await createEvent({
      id: EVENT_ID,
      status: plan.eventStatus,
      ...plan.fees,
    });
    const memberId = await addEventMember({
      eventId: event.id,
      userId: user.id,
      role: "performer",
      displayName: MEMBER_NAME,
    });
    for (const [g, grp] of plan.groups.entries()) {
      await addInvitation({
        id: invitationId(g),
        eventId: event.id,
        memberId: grp.inviterGone ? null : memberId,
        token: tokenOf(g),
        guestName: guestName(g),
        inviterDisplayName: snapshotName(g),
        status: grp.status,
        invalidatedAt: grp.invalidated ? 1 : null,
        checkedIn: grp.guest !== null,
        checkedInAt: grp.guest,
        guestEmail: grp.email ? guestEmailOf(g) : null,
        paymentMethod: grp.paymentMethod,
        afterPartyAttendance: grp.afterParty,
        // 記録した順に入れる（同時刻の受領はこの順に並ぶ）
        payments: grp.payments.map((p, j) => {
          const id = paymentId(g, j);
          return {
            id,
            amount: p.amount,
            method: p.method,
            receivedAt: p.receivedAt,
            checkoutSessionId: checkoutSessionOf(id, p.method),
            voidedAt: p.voided ? 1 : null,
          };
        }),
      });
      for (const [k, at] of grp.companions.entries()) {
        const person = companionPerson(g, k);
        await addCompanion({
          id: companionId(person),
          invitationId: invitationId(g),
          name: companionName(person),
          afterPartyAttending: attendsParty(grp, k),
          checkedIn: at !== null,
          checkedInAt: at,
        });
      }
    }
    // 別の会の出席の招待（同伴者つき）。この会の操作では変わらないこと
    await addInvitation({
      id: invitationId("other"),
      eventId: other.id,
      token: tokenOf("other"),
      status: "accepted",
    });
    for (let k = 0; k < OTHER_COMPANIONS; k++)
      await addCompanion({
        id: companionId(companionPerson("other", k)),
        invitationId: invitationId("other"),
      });
    loginAs(plan.member ? user : stranger);

    observe("state#0", await readState());
    for (const [i, s] of plan.steps.entries()) {
      vi.setSystemTime(plan.times[i]);
      revalidated.__revalidated = [];
      observe(`outcome#${i + 1}`, await run(event.id, s));
      observe(`state#${i + 1}`, await readState());
      observe(`revalidated#${i + 1}`, revalidatedPaths());
    }
  } catch (error) {
    observe(
      "error",
      error instanceof Error ? error.message : JSON.stringify(error),
    );
  } finally {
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

/** モデルの記録を、DB から読む形（来場フラグ + 時刻）に直す */
const asState = (arrivals: Arrivals): ObservedState =>
  Object.fromEntries(
    Object.entries(arrivals).map(([p, at]) => [
      p,
      { checkedIn: at !== null, at },
    ]),
  );

/** 本番が例外を投げた履歴は、どの法則でも違反にする */
function eachStep(
  expected: ReadonlyArray<CheckInExpectation>,
  observations: ReadonlyArray<Observation>,
  law: string,
  compare: (i: number) => Verdict | undefined,
): Verdict {
  const error = valueAt(observations, "error");
  if (error !== undefined)
    return violation(
      "error",
      `本番が例外を投げた: ${JSON.stringify(error)}`,
      law,
    );
  for (let i = 0; i < expected.length; i++) {
    const verdict = compare(i);
    if (verdict) return verdict;
  }
  return pass;
}

/** 操作 i の結果をモデルと比べ、記録が操作の前と同じかを見る（R3・R4） */
function refusedOrRead(
  observations: ReadonlyArray<Observation>,
  i: number,
  owed: Outcome | null,
  law: string,
): Verdict | undefined {
  return (
    differs(`outcome#${i}`, law, valueAt(observations, `outcome#${i}`), owed) ??
    differs(
      `state#${i}`,
      law,
      valueAt(observations, `state#${i}`),
      valueAt(observations, `state#${i - 1}`),
    )
  );
}

// ============================================================
// Reach
// ============================================================

const STATES = {
  recordNew: "未記録の本人を記録する",
  recordAgain: "記録済みの人をもう一度記録する",
  recordCompanion: "未記録の同伴者を記録する",
  rerecord: "取り消した人を記録し直す",
  bulkPartial: "記録済みと未記録の混ざった招待を一括記録する",
  bulkAlone: "同伴者のいない招待を一括記録する",
  undo: "記録を取り消す",
  finished: "終了した会で記録する",
  summaryOthers: "未回答の招待がある会で記録する",
  forbidden: "メンバーでない人が操作して断られる",
  notStarted: "開催前の会で操作して断られる",
  notFound: "別の会の招待を操作して断られる",
  notAccepted: "出席以外の招待を記録して断られる",
  invalidated: "出席で無効化した招待を記録して断られる",
  companionRequired: "同伴者を指定せずに操作して断られる",
  companionNotFound: "記録済みのよその同伴者を指定して断られる",
  lookupFound: "未来場の出席の招待を照会する",
  lookupAlready: "来場済みの本人の招待を照会する",
  lookupUnknown: "知らない token を照会する",
  lookupOther: "別の会の token を照会する",
  lookupInvalidated: "無効化した招待を照会する",
  lookupPending: "未回答の招待を照会する",
  lookupDeclined: "欠席の招待を照会する",
  lookupInviterGone: "招待者がメンバーから外れた招待を照会する",
  lookupPayment: "取り消しと同時刻の受領がある、懇親会に参加する招待を照会する",
  lookupPartyOff: "懇親会を無効にした会で、参加の回答が残る招待を照会する",
} as const;
type StateName = (typeof STATES)[keyof typeof STATES];
const ALL_STATES = Object.values(STATES) as StateName[];

/** 計画とモデルの期待値から、入った状態を数える */
function reached(
  plan: CheckInPlan,
  _trace: ReadonlyArray<Observation>,
  expected: ReadonlyArray<CheckInExpectation>,
): Iterable<string> {
  const states = new Set<StateName>();
  const undone = new Set<Person>();
  plan.steps.forEach((s, i) => {
    const before = expected[i].arrivals;
    const outcome = expected[i + 1].outcome;
    if (!outcome) return;
    if (!outcome.ok) {
      const byCode: Partial<Record<string, StateName>> = {
        forbidden: STATES.forbidden,
        not_started: STATES.notStarted,
        not_found: STATES.notFound,
        not_accepted: STATES.notAccepted,
        companion_required: STATES.companionRequired,
        invalid_qr: STATES.lookupUnknown,
        other_event: STATES.lookupOther,
        pending: STATES.lookupPending,
        declined: STATES.lookupDeclined,
      };
      const named = byCode[outcome.code];
      if (named) states.add(named);
      if (outcome.code === "invalidated")
        states.add(
          s.type === "lookup" ? STATES.lookupInvalidated : STATES.invalidated,
        );
      if (
        outcome.code === "companion_not_found" &&
        s.type !== "lookup" &&
        s.type !== "bulk" &&
        s.target.kind === "companion" &&
        before[s.target.person] !== null
      )
        states.add(STATES.companionNotFound);
      return;
    }
    if (plan.eventStatus === "finished" && outcome.type === "checkIn")
      states.add(STATES.finished);
    if (
      outcome.type !== "lookup" &&
      plan.groups.some((g) => g.status !== "accepted")
    )
      states.add(STATES.summaryOthers);
    switch (outcome.type) {
      case "checkIn": {
        if (s.type !== "checkIn") break;
        const person =
          s.target.kind === "companion"
            ? s.target.person
            : groupPerson(s.group);
        if (!outcome.updated) states.add(STATES.recordAgain);
        else if (undone.has(person)) states.add(STATES.rerecord);
        else if (s.target.kind === "companion")
          states.add(STATES.recordCompanion);
        else states.add(STATES.recordNew);
        break;
      }
      case "undo":
        if (s.type === "undo") {
          const person =
            s.target.kind === "companion"
              ? s.target.person
              : groupPerson(s.group);
          if (before[person] !== null) {
            states.add(STATES.undo);
            undone.add(person);
          }
        }
        break;
      case "bulk": {
        const flags = [
          outcome.guest,
          ...outcome.companions.map((c) => c.updated),
        ];
        if (outcome.companions.length === 0) states.add(STATES.bulkAlone);
        else if (flags.includes(true) && flags.includes(false))
          states.add(STATES.bulkPartial);
        break;
      }
      case "lookup":
        states.add(
          outcome.code === "found" ? STATES.lookupFound : STATES.lookupAlready,
        );
        if (outcome.inviterDisplayName.endsWith("（削除済み）"))
          states.add(STATES.lookupInviterGone);
        if (s.type === "lookup" && typeof s.token === "number") {
          const grp = plan.groups[s.token];
          const times = grp.payments.map((p) => p.receivedAt);
          if (
            outcome.afterPartyCount > 0 &&
            grp.payments.some((p) => p.voided) &&
            new Set(times).size < times.length
          )
            states.add(STATES.lookupPayment);
        }
        if (
          !plan.fees.afterPartyEnabled &&
          outcome.afterPartyAttendance === "attending"
        )
          states.add(STATES.lookupPartyOff);
        break;
    }
  });
  return states;
}

// ============================================================
// 状態に入る構成済み履歴
// ============================================================

const group = (over: Partial<Group> = {}): Group => ({
  status: "accepted",
  invalidated: false,
  inviterGone: false,
  guest: null,
  companions: [],
  email: false,
  paymentMethod: null,
  afterParty: null,
  companionParty: 0,
  payments: [],
  ...over,
});
const checkIn = (
  g: number | "other",
  who: "guest" | "missing" | { own: boolean; pick: number } = "guest",
): CheckInAction => ({ type: "checkIn", group: g, who });
const undo = (
  g: number | "other",
  who: "guest" | "missing" | { own: boolean; pick: number } = "guest",
): CheckInAction => ({ type: "undo", group: g, who });
const bulk = (g: number | "other"): CheckInAction => ({
  type: "bulk",
  group: g,
});
const lookup = (token: number | "other" | "unknown"): CheckInAction => ({
  type: "lookup",
  token,
});
const companion = (pick: number, own = true) => ({ own, pick });

const built =
  (
    groups: ReadonlyArray<Group>,
    actions: ReadonlyArray<CheckInAction>,
    over: Partial<Pick<CheckInHistory, "eventStatus" | "member" | "fees">> = {},
  ) =>
  (_g: CheckInHistory): CheckInHistory => ({
    eventStatus: "ongoing",
    fees: { attendanceFee: 1000, afterPartyEnabled: true, afterPartyFee: 2000 },
    member: true,
    groups,
    actions,
    ...over,
  });

const CONSTRUCTED: Record<StateName, ConstructedHistory<CheckInHistory>> = {
  [STATES.recordNew]: {
    name: "未記録の招待が隣にある会で、未記録の本人を記録して照会する",
    enters: [STATES.recordNew],
    build: built(
      [group({ companions: [null] }), group({ companions: [null] })],
      [checkIn(0), lookup(0)],
    ),
  },
  [STATES.recordAgain]: {
    name: "記録済みの本人と同伴者をもう一度記録する",
    enters: [STATES.recordAgain],
    build: built(
      [group({ guest: 500, companions: [700] })],
      [checkIn(0), checkIn(0, companion(0))],
    ),
  },
  [STATES.recordCompanion]: {
    name: "同伴者 2 人のうち 1 人を記録する",
    enters: [STATES.recordCompanion],
    build: built(
      [group({ companions: [null, null] })],
      [checkIn(0, companion(1))],
    ),
  },
  [STATES.rerecord]: {
    name: "隣の招待の本人も記録済みの会で、本人を取り消して記録し直す",
    enters: [STATES.rerecord],
    build: built(
      [group({ guest: 500 }), group({ guest: 600 })],
      [undo(0), checkIn(0)],
    ),
  },
  [STATES.bulkPartial]: {
    name: "未記録の招待が隣にある会で、本人と同伴者 1 人が記録済みの招待を一括記録する",
    enters: [STATES.bulkPartial],
    build: built(
      [
        group({ guest: 500, companions: [600, null, null] }),
        group({ companions: [null] }),
      ],
      [bulk(0)],
    ),
  },
  [STATES.bulkAlone]: {
    name: "同伴者のいない招待を一括記録する",
    enters: [STATES.bulkAlone],
    build: built([group()], [bulk(0)]),
  },
  [STATES.undo]: {
    name: "記録済みの同伴者を取り消す",
    enters: [STATES.undo],
    build: built([group({ companions: [800, 900] })], [undo(0, companion(0))]),
  },
  [STATES.finished]: {
    name: "終了した会で本人を記録する",
    enters: [STATES.finished],
    build: built([group({ companions: [null] })], [checkIn(0)], {
      eventStatus: "finished",
    }),
  },
  [STATES.summaryOthers]: {
    name: "未回答と欠席の招待がある会で一括記録する",
    enters: [STATES.summaryOthers],
    build: built(
      [
        group({ companions: [null] }),
        group({ status: "pending", guest: 300, companions: [400] }),
        group({ status: "declined", companions: [null] }),
      ],
      [bulk(0)],
    ),
  },
  [STATES.forbidden]: {
    name: "メンバーでない人が記録・取り消し・一括記録・照会をする",
    enters: [STATES.forbidden],
    build: built(
      [group({ guest: 500 })],
      [checkIn(0), undo(0), bulk(0), lookup(0)],
      {
        member: false,
      },
    ),
  },
  [STATES.notStarted]: {
    name: "公開中の会で記録・取り消し・一括記録・照会をする",
    enters: [STATES.notStarted],
    build: built(
      [group({ guest: 500 })],
      [checkIn(0), undo(0), bulk(0), lookup(0)],
      {
        eventStatus: "published",
      },
    ),
  },
  [STATES.notFound]: {
    name: "別の会の招待を記録・取り消し・一括記録する",
    enters: [STATES.notFound],
    build: built([group()], [checkIn("other"), undo("other"), bulk("other")]),
  },
  [STATES.notAccepted]: {
    name: "未回答と欠席の招待を記録・一括記録する",
    enters: [STATES.notAccepted],
    build: built(
      [group({ status: "pending" }), group({ status: "declined" })],
      [checkIn(0), bulk(1)],
    ),
  },
  [STATES.invalidated]: {
    name: "出席で無効化した招待を記録・一括記録する",
    enters: [STATES.invalidated],
    build: built(
      [group({ invalidated: true, companions: [null] })],
      [checkIn(0), checkIn(0, companion(0)), bulk(0)],
    ),
  },
  [STATES.companionRequired]: {
    name: "同伴者を指定せずに記録・取り消しをする",
    enters: [STATES.companionRequired],
    build: built(
      [group({ companions: [500] })],
      [checkIn(0, "missing"), undo(0, "missing")],
    ),
  },
  [STATES.companionNotFound]: {
    name: "同伴者のいる招待から、よその招待の記録済みの同伴者を記録・取り消しする",
    enters: [STATES.companionNotFound],
    build: built(
      [group({ companions: [null] }), group({ companions: [500] })],
      [undo(0, companion(0, false)), checkIn(0, companion(0, false))],
    ),
  },
  [STATES.lookupFound]: {
    name: "同伴者 1 人が記録済みで本人が未来場の招待を照会する",
    enters: [STATES.lookupFound],
    build: built([group({ companions: [400, null] })], [lookup(0)]),
  },
  [STATES.lookupAlready]: {
    name: "来場済みの本人の招待を照会する",
    enters: [STATES.lookupAlready],
    build: built([group({ guest: 300, companions: [null] })], [lookup(0)]),
  },
  [STATES.lookupUnknown]: {
    name: "知らない token を照会する",
    enters: [STATES.lookupUnknown],
    build: built([group()], [lookup("unknown")]),
  },
  [STATES.lookupOther]: {
    name: "別の会の token を照会する",
    enters: [STATES.lookupOther],
    build: built([group()], [lookup("other")]),
  },
  [STATES.lookupInvalidated]: {
    name: "未回答で無効化した招待を照会する",
    enters: [STATES.lookupInvalidated],
    build: built(
      [group({ status: "pending", invalidated: true })],
      [lookup(0)],
    ),
  },
  [STATES.lookupPending]: {
    name: "未回答の招待を照会する",
    enters: [STATES.lookupPending],
    build: built([group({ status: "pending" })], [lookup(0)]),
  },
  [STATES.lookupDeclined]: {
    name: "招待者が外れた欠席の招待を照会する",
    enters: [STATES.lookupDeclined],
    build: built(
      [group({ status: "declined", inviterGone: true })],
      [lookup(0)],
    ),
  },
  [STATES.lookupInviterGone]: {
    name: "招待者が外れた出席の招待を照会する",
    enters: [STATES.lookupInviterGone],
    build: built([group({ inviterGone: true })], [lookup(0)]),
  },
  [STATES.lookupPayment]: {
    name: "同伴者 3 人のうち 2 人と懇親会に参加し、取り消しと同時刻の受領がある招待を照会する",
    enters: [STATES.lookupPayment],
    build: built(
      [
        group({
          companions: [null, null, null],
          email: true,
          paymentMethod: "onsite",
          afterParty: "attending",
          companionParty: 0b101,
          payments: [
            { amount: 3000, method: "cash", receivedAt: 300, voided: false },
            { amount: 1000, method: "stripe", receivedAt: 100, voided: true },
            {
              amount: 500,
              method: "electronic",
              receivedAt: 300,
              voided: false,
            },
            { amount: 1000, method: "stripe", receivedAt: 200, voided: false },
          ],
        }),
      ],
      [lookup(0)],
    ),
  },
  [STATES.lookupPartyOff]: {
    name: "懇親会を無効にした会で、同伴者と懇親会に参加すると回答した招待を照会する",
    enters: [STATES.lookupPartyOff],
    build: built(
      [
        group({
          companions: [null, null],
          afterParty: "attending",
          companionParty: 0b01,
        }),
      ],
      [lookup(0)],
      {
        fees: {
          attendanceFee: 1000,
          afterPartyEnabled: false,
          afterPartyFee: 2000,
        },
      },
    ),
  },
};

function histories(states: ReadonlyArray<StateName>) {
  return {
    arbitrary: historyArb,
    states,
    measured: ALL_STATES.filter((state) => !states.includes(state)),
    runs: 25,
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

const AUTHORITY_DECISION =
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: 法則 R1〜R4 を採用。取り消しは招待の状態を問わず通る。終了した会でも記録・取り消しができる（requirements.md 3.6 の「ongoing のみ」より、canCheckIn の JSDoc とコミット c64e1e1 を優先する）。2026-12-06: 照会の法則を、返す回答・懇親会・請求・受領・同伴者まで広げ、再検証を R5 として加える（案 A「広げる」）";
const LIMITS =
  "直列の履歴だけを見る（同時の記録・二重押しは見ない）。一括記録のトランザクションの巻き戻しは観測しない。招待は 1〜3 件、同伴者は 0〜3 人、受領は招待ごとに 4 行まで、操作は 8 件まで。記録は来場フラグと時刻がそろった形だけ。エラー文は見ない。記録を変えずに通った操作（記録済みの人の記録・未記録の人の取り消し・全員記録済みの一括記録）の再検証は問わない";

const shared = {
  resolve: resolveCheckIn,
  model: (plan: CheckInPlan) => expectedCheckIn(plan),
  reached,
  driver,
};

// ============================================================
// 法則
// ============================================================

oracleProperty({
  ...shared,
  id: "checkin-R1-arrivals",
  law: {
    statement:
      "開催中・終了の会でメンバーが行う記録・取り消し・一括記録のどの列でも、各操作のあとの DB の来場状態（人ごとの来場フラグと時刻）はモデルと一致する。記録は未記録の人だけをその時刻で記録し、取り消しは記録を消し、一括記録は本人と同伴者全員に同じ時刻で記録を行う",
    authority: `requirements.md 3.6「本人・各同伴者の個別来場記録」「チェックインの取り消し」「二重チェックイン防止」、performBulkCheckIn の JSDoc「招待単位で本人 + 全同伴者の未チェックインをまとめて更新」、canCheckIn の JSDoc。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/app/(main)/events/[eventId]/(fullscreen)/reception/_actions.ts#performCheckIn",
    "src/app/(main)/events/[eventId]/(fullscreen)/reception/_actions.ts#undoCheckIn",
    "src/app/(main)/events/[eventId]/(fullscreen)/reception/_actions.ts#performBulkCheckIn",
  ],
  histories: histories([
    STATES.recordNew,
    STATES.recordAgain,
    STATES.recordCompanion,
    STATES.rerecord,
    STATES.bulkPartial,
    STATES.undo,
    STATES.finished,
  ]),
  check: (_plan, observations, expected) =>
    eachStep(expected, observations, "R1", (i) =>
      differs(
        `state#${i}`,
        "R1",
        valueAt(observations, `state#${i}`),
        asState(expected[i].arrivals),
      ),
    ),
  calibrations: [
    {
      name: "記録済みの本人をもう一度記録して時刻を書き換える",
      law: "R1",
      history: { constructed: CONSTRUCTED[STATES.recordAgain].name },
      corrupt: (trace) =>
        corruptLast(trace, "state#", (v) => ({
          ...(v as ObservedState),
          g0: { checkedIn: true, at: 1_001_000 },
        })),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "checkin-R2-results",
  law: {
    statement:
      "通った記録は checkedInAt（操作のあとのその人の記録の時刻）と updated（この呼び出しで記録したか）を返す。一括記録は今の時刻、本人の updated、同伴者全員の { id, updated }（順序は問わない）を返す。記録・取り消し・一括記録の summary は、操作のあとの「この会の出席で無効化していない招待」の本人数・同伴者数・来場済みの本人数・来場済みの同伴者数",
    authority: `CheckInResult の JSDoc「来場の時刻。すでに来場済みだったときは記録済みの時刻」「この呼び出しで来場にしたか」、BulkCheckInResult、requirements.md 3.6「リアルタイムの来場者数カウント」。出席の数え方は queries.oracle.db.test.ts の決定「出席のまま無効化された招待はどの集計でも出席に数えない」（masahiro mitsuhashi、2026-12-05）に従う。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/app/(main)/events/[eventId]/(fullscreen)/reception/_actions.ts#performCheckIn",
    "src/app/(main)/events/[eventId]/(fullscreen)/reception/_actions.ts#undoCheckIn",
    "src/app/(main)/events/[eventId]/(fullscreen)/reception/_actions.ts#performBulkCheckIn",
    "src/lib/queries/invitations.ts#getCheckInSummary",
  ],
  histories: histories([
    STATES.recordNew,
    STATES.recordAgain,
    STATES.recordCompanion,
    STATES.bulkPartial,
    STATES.bulkAlone,
    STATES.undo,
    STATES.summaryOthers,
  ]),
  check: (plan, observations, expected) =>
    eachStep(expected, observations, "R2", (i) => {
      const owed = expected[i].outcome;
      if (!owed?.ok || plan.steps[i - 1].type === "lookup") return undefined;
      return differs(
        `outcome#${i}`,
        "R2",
        valueAt(observations, `outcome#${i}`),
        owed,
      );
    }),
  calibrations: [
    {
      name: "記録済みの人をもう一度記録して updated: true を返す",
      law: "R2",
      history: { constructed: CONSTRUCTED[STATES.recordAgain].name },
      corrupt: (trace) =>
        corruptLast(trace, "outcome#", (v) => ({
          ...(v as object),
          updated: true,
        })),
    },
    {
      name: "集計に未回答の招待を数える",
      law: "R2",
      history: { constructed: CONSTRUCTED[STATES.summaryOthers].name },
      corrupt: (trace) =>
        corruptLast(trace, "outcome#", (v) => {
          const o = v as { summary: { totalAccepted: number } };
          return { ...o, summary: { ...o.summary, totalAccepted: 2 } };
        }),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "checkin-R3-refusals",
  law: {
    statement:
      "断られた記録・取り消し・一括記録は、非メンバー → forbidden、開催前 → not_started、招待がこの会に無い → not_found、（記録・一括記録のみ）出席以外 → not_accepted、無効化 → invalidated、同伴者の指定なし → companion_required、その招待の同伴者でない → companion_not_found の順で最初に当たるコードを返し、DB の来場状態を変えない。取り消しは招待の状態を問わない",
    authority: `requirements.md 3.6「チェックイン対象: accepted ステータスのゲストのみ」、受付の action のコメント（権限チェック・イベントステータスチェック・招待の存在とステータスと有効性の検証・同伴者はその招待のものに限る）、ReceptionErrorCode。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/app/(main)/events/[eventId]/(fullscreen)/reception/_actions.ts#performCheckIn",
    "src/app/(main)/events/[eventId]/(fullscreen)/reception/_actions.ts#undoCheckIn",
    "src/app/(main)/events/[eventId]/(fullscreen)/reception/_actions.ts#performBulkCheckIn",
  ],
  histories: histories([
    STATES.forbidden,
    STATES.notStarted,
    STATES.notFound,
    STATES.notAccepted,
    STATES.invalidated,
    STATES.companionRequired,
    STATES.companionNotFound,
  ]),
  check: (plan, observations, expected) =>
    eachStep(expected, observations, "R3", (i) => {
      const owed = expected[i].outcome;
      if (!owed || owed.ok || plan.steps[i - 1].type === "lookup")
        return undefined;
      return refusedOrRead(observations, i, owed, "R3");
    }),
  calibrations: [
    {
      name: "よその招待の同伴者の記録を消してから断る",
      law: "R3",
      history: { constructed: CONSTRUCTED[STATES.companionNotFound].name },
      corrupt: (trace) =>
        corruptLast(trace, "state#", (v) => ({
          ...(v as ObservedState),
          "g1.c0": { checkedIn: false, at: null },
        })),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "checkin-R4-lookup",
  law: {
    statement:
      "照会は、非メンバー → forbidden、開催前 → not_started、知らない token → invalid_qr、別の会 → other_event（氏名を返さない）、無効化 → invalidated、未回答 → pending、欠席 → declined（この 3 つは氏名と招待者を返す）。出席なら本人の記録で already_checked_in（記録の時刻）か found を返し、本人・同伴者の記録はモデルと一致する。招待者名はメンバーの今の表示名、外れていれば発行時の名前 +「（削除済み）」。出席の照会は、メールアドレス・支払い方法・本人の懇親会の回答・同伴者の名前と懇親会の回答を回答のまま返し、懇親会の人数は請求と同じ数（懇親会が無効なら 0）、請求は今の料金と回答から出した内訳、受領は取り消していない行を受領日時の古い順（同時刻は記録した順）に並べたものとその合計を返す。照会は何も変えない",
    authority: `requirements.md 3.6「二重チェックイン防止: 既にチェックイン済みの QR を読み取った場合は…（エラーではなく情報表示）」「別イベントの QR コード」、LookupResult と ReceptionError の JSDoc（照会のエラーは相手の氏名と招待者を who で返す。別の会の招待では返さない）、LookupPayment の JSDoc「現在の設定・回答から算出した請求内訳」、countAfterPartyHeads の JSDoc（懇親会の人数は請求・集計で同じ数。懇親会が無効なら回答が残っていても 0）、toPaymentRecord の JSDoc（取消済みを除く。受領の合計・一覧はすべてこの関数を通す）。請求の内訳は payment.oracle.test.ts の L1〜L3 と同じモデル。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/app/(main)/events/[eventId]/(fullscreen)/reception/_actions.ts#lookupInvitationByToken",
    "src/lib/queries/invitations.ts#resolveInviterDisplayName",
  ],
  histories: histories([
    STATES.lookupPayment,
    STATES.lookupPartyOff,
    STATES.lookupFound,
    STATES.lookupAlready,
    STATES.lookupUnknown,
    STATES.lookupOther,
    STATES.lookupInvalidated,
    STATES.lookupPending,
    STATES.lookupDeclined,
    STATES.lookupInviterGone,
    STATES.forbidden,
    STATES.notStarted,
  ]),
  check: (plan, observations, expected) =>
    eachStep(expected, observations, "R4", (i) => {
      if (i === 0 || plan.steps[i - 1].type !== "lookup") return undefined;
      return refusedOrRead(observations, i, expected[i].outcome, "R4");
    }),
  calibrations: [
    {
      name: "来場済みの本人の招待を found と返す",
      law: "R4",
      history: { constructed: CONSTRUCTED[STATES.lookupAlready].name },
      corrupt: (trace) =>
        corruptLast(trace, "outcome#", (v) => ({
          ...(v as object),
          code: "found",
        })),
    },
    {
      name: "別の会の招待の照会で氏名を返す",
      law: "R4",
      history: { constructed: CONSTRUCTED[STATES.lookupOther].name },
      corrupt: (trace) =>
        corruptLast(trace, "outcome#", (v) => ({
          ...(v as object),
          who: { guestName: "他人", inviterDisplayName: "主催者" },
        })),
    },
    {
      name: "懇親会を無効にした会で、回答どおりに懇親会の人数を数える",
      law: "R4",
      history: { constructed: CONSTRUCTED[STATES.lookupPartyOff].name },
      corrupt: (trace) =>
        corruptLast(trace, "outcome#", (v) => ({
          ...(v as object),
          afterPartyCount: 2,
        })),
    },
    {
      name: "取り消した受領も受領額に入れる",
      law: "R4",
      history: { constructed: CONSTRUCTED[STATES.lookupPayment].name },
      corrupt: (trace) =>
        corruptLast(trace, "outcome#", (v) => {
          const o = v as { payment: { paidAmount: number } };
          return {
            ...o,
            payment: { ...o.payment, paidAmount: o.payment.paidAmount + 1000 },
          };
        }),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "checkin-R5-revalidate",
  law: {
    statement:
      "来場の記録を変えた記録・取り消し・一括記録は、会の画面（/events/<会> を layout ごと）とその招待のページ（/i/<token>）を再検証する。断った操作と照会は再検証しない",
    authority: `受付の action が来場の記録のあとに呼ぶ revalidatePath（会のホーム・ゲスト一覧の来場数と、ゲストの招待ページの来場表示を新しくする）。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/app/(main)/events/[eventId]/(fullscreen)/reception/_actions.ts#performCheckIn",
    "src/app/(main)/events/[eventId]/(fullscreen)/reception/_actions.ts#undoCheckIn",
    "src/app/(main)/events/[eventId]/(fullscreen)/reception/_actions.ts#performBulkCheckIn",
  ],
  histories: histories([
    STATES.recordNew,
    STATES.recordCompanion,
    STATES.rerecord,
    STATES.bulkPartial,
    STATES.undo,
    STATES.forbidden,
    STATES.notFound,
    STATES.lookupFound,
  ]),
  check: (_plan, observations, expected) =>
    eachStep(expected, observations, "R5", (i) => {
      const owed = expected[i].revalidated;
      if (i === 0 || owed === null) return undefined;
      return differs(
        `revalidated#${i}`,
        "R5",
        valueAt(observations, `revalidated#${i}`),
        owed,
      );
    }),
  calibrations: [
    {
      name: "本人を記録したのに招待のページを再検証しない",
      law: "R5",
      history: { constructed: CONSTRUCTED[STATES.recordNew].name },
      // 操作 1 が本人の記録、操作 2 は照会
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === "revalidated#1"
            ? { ...o, value: [`/events/${EVENT_ID} (layout)`] }
            : o,
        ),
    },
  ],
});
