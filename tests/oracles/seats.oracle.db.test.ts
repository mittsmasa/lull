/*
 * この oracle は、公開中の会の座席の上限が、回答・代理変更・無効化・削除・座席数の
 * 変更をどの順で重ねても守られることを保証する。test DB を通して本物の Server Action
 * を呼び、各操作の結果（通った・満席で断られた）と、招待・同伴者・座席数・消費
 * （getConsumedSeats）を DB から読んで比べる。対象は getConsumedSeats と、座席を判定する
 * respondToInvitation・proxyChangeStatus・updateEvent、席を返す invalidateInvitation・
 * deleteInvitation。
 *
 * ```ts
 * await respondToInvitation(token, { ..., attendance: "accepted", companions })
 *   // → 通る: 座席数 − 消費 + その招待が今持つ席 ≥ 1 + 同伴者数
 *   // → { code: "seat_full" }: そうでないとき。招待は変わらない
 * await proxyChangeStatus(eventId, id, "accepted") // → 座席数 − 消費 ≥ 1 のときだけ通る
 * await updateEvent(eventId, null, form)           // → 新しい座席数 ≥ 消費 のときだけ通る
 * await getConsumedSeats(eventId, tx)                  // → 出席の本人と同伴者の数
 * ```
 *
 * 間違えやすいのは、出席中のゲストが同伴者を増やす回答。そのゲストの今の席は消費に
 * 入っているので、それを足し戻さないと、空いている席で足りるのに満席で断ってしまう。
 *
 * 動く部品は、会の座席数（1〜8 か無制限）と、招待ごとの状態（未回答・出席・欠席）・
 * 同伴者数・無効化・削除。
 *
 * 法則は 3 つ。
 * Z1：席が足りないときだけ断る。出席の回答は「座席数 − 消費 + その招待が今持つ席 ≥
 *     1 + 同伴者数」のとき通る。代理の欠席 → 出席は「座席数 − 消費 ≥ 1」、座席数の変更は
 *     「新しい座席数 ≥ 消費」のとき通る（断るときは今の消費をエラー文に出す）。欠席・
 *     無効化・削除は席で断られない。無制限なら席で断られない。消費は、出席の招待の本人と
 *     同伴者の数で、ほかの会の招待は数えない。
 * Z2：満席で断られた操作は何も変えない。招待の状態・同伴者・座席数は操作の前と同じ。
 * Z3：欠席と無効化は席を返す。欠席の招待と無効化した招待は同伴者を持たない。削除した
 *     招待は残らない。
 * Z1〜Z3 から、座席数が決まっている間は消費が座席数を超えない、が出る（法則として
 * 別には確かめない）。法則が破れると、席があるのに断られる、満席なのに受け付けて
 * 会場に入りきらない、断られたのに同伴者が消える、といったことが起きる。
 *
 * 履歴は、公開中の会（座席 1〜6 か無制限）にゲストの招待を 2〜4 件発行し、回答・
 * 代理変更・無効化・削除・座席数の変更を 8 件まで並べたもの。座席以外の理由で断られる
 * 操作（無効化した招待への回答、未回答の代理変更、無効化していない招待の削除）は
 * resolve で作らない。会費は 0 円で懇親会は無し（請求額で断られないようにする）。
 * ほかの会に出席の招待を 1 件置き、消費に混ざらないことも見る。モデル
 * （seats.oracle.model.ts）は法則の文から各操作の結果と状態を出す。Driver は履歴ごとに
 * test DB を空にし、factories で会と招待を作り、主催者でログインして action を呼ぶ。
 *
 * 限界：直列の履歴だけを見る。同時に押されたとき（TOCTOU）と、トランザクションの中の
 * getConsumedSeats が並行時にどう効くかは見ない。受領・来場の記録は扱わない。
 */
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type {
  ConstructedHistory,
  Observation,
  Verdict,
} from "@tanstack/oracles";
import { eq } from "drizzle-orm";
import fc from "fast-check";
import {
  deleteInvitation,
  invalidateInvitation,
  proxyChangeStatus,
} from "@/app/(main)/events/[eventId]/(app)/(tabbed)/invitations/_actions";
import { updateEvent } from "@/app/(main)/events/_actions";
import { respondToInvitation } from "@/app/i/[token]/_actions";
import { db } from "@/db";
import { companions, events, invitations } from "@/db/schema";
import { getConsumedSeats } from "@/lib/queries/invitations";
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
  expectedSeats,
  type Guest,
  resolveSeats,
  type SeatAction,
  type SeatExpectation,
  type SeatHistory,
  type SeatPlan,
} from "./seats.oracle.model";

// ============================================================
// 履歴の文法
// ============================================================

const pickArb = fc.nat({ max: 3 });
const actionArb: fc.Arbitrary<SeatAction> = fc.oneof(
  {
    arbitrary: fc.record({
      type: fc.constant<"respond">("respond"),
      pick: pickArb,
      accept: fc.oneof(
        { arbitrary: fc.constant(true), weight: 3 },
        { arbitrary: fc.constant(false), weight: 1 },
      ),
      companions: fc.integer({ min: 0, max: 3 }),
    }),
    weight: 4,
  },
  {
    arbitrary: fc.record({
      type: fc.constant<"proxy">("proxy"),
      pick: pickArb,
    }),
    weight: 2,
  },
  {
    arbitrary: fc.record({
      type: fc.constant<"invalidate">("invalidate"),
      pick: pickArb,
    }),
    weight: 1,
  },
  {
    arbitrary: fc.record({
      type: fc.constant<"delete">("delete"),
      pick: pickArb,
    }),
    weight: 1,
  },
  {
    arbitrary: fc.record({
      type: fc.constant<"setSeats">("setSeats"),
      seats: fc.oneof(
        { arbitrary: fc.constant(null), weight: 1 },
        { arbitrary: fc.integer({ min: 1, max: 8 }), weight: 3 },
      ),
    }),
    weight: 2,
  },
);
const historyArb: fc.Arbitrary<SeatHistory> = fc.record({
  seats: fc.oneof(
    { arbitrary: fc.constant(null), weight: 1 },
    { arbitrary: fc.integer({ min: 1, max: 6 }), weight: 3 },
  ),
  guests: fc.integer({ min: 2, max: 4 }),
  actions: fc.array(actionArb, { maxLength: 8 }),
});

// ============================================================
// Driver
// ============================================================

type ObservedOutcome = {
  kind: "ok" | "seat_full" | "other";
  message: string | null;
};
type ObservedGuest = {
  exists: boolean;
  status: string | null;
  companions: number;
  invalidated: boolean;
};
type ObservedState = { seats: number | null; guests: ObservedGuest[] };

const SEAT_FULL_PROXY = "満席のため出席に変更できません";

/** 会の座席数と、招待ごとの状態・同伴者数・無効化を DB から直に読む */
async function readState(
  eventId: string,
  ids: ReadonlyArray<string>,
): Promise<ObservedState> {
  const event = await db.query.events.findFirst({
    where: eq(events.id, eventId),
    columns: { totalSeats: true },
  });
  const guests: ObservedGuest[] = [];
  for (const id of ids) {
    const row = await db.query.invitations.findFirst({
      where: eq(invitations.id, id),
    });
    const rows = await db
      .select({ id: companions.id })
      .from(companions)
      .where(eq(companions.invitationId, id));
    guests.push({
      exists: row !== undefined,
      status: row?.status ?? null,
      companions: rows.length,
      invalidated: row?.invalidatedAt != null,
    });
  }
  return { seats: event?.totalSeats ?? null, guests };
}

async function driver(
  plan: SeatPlan,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> {
  try {
    await resetDb();
    const organizer = await createUser();
    const event = await createEvent({
      status: "published",
      totalSeats: plan.seats,
      attendanceFee: 0,
      afterPartyEnabled: false,
    });
    const memberId = await addEventMember({
      eventId: event.id,
      userId: organizer.id,
      role: "organizer",
    });
    const guests = [];
    for (let i = 0; i < plan.guests; i++) {
      guests.push(
        await addInvitation({ eventId: event.id, memberId, status: "pending" }),
      );
    }
    // ほかの会の出席（本人 + 同伴者 2 人）。この会の消費に混ざらないこと
    const other = await createEvent({ status: "published", totalSeats: 10 });
    const otherInvitation = await addInvitation({
      eventId: other.id,
      status: "accepted",
    });
    await addCompanion({ invitationId: otherInvitation.id });
    await addCompanion({ invitationId: otherInvitation.id });
    loginAs(organizer);

    const ids = guests.map((g) => g.id);
    const record = async (i: number) => {
      observe(`state#${i}`, await readState(event.id, ids));
      observe(
        `consumed#${i}`,
        await db.transaction((tx) => getConsumedSeats(event.id, tx)),
      );
    };
    await record(0);

    for (const [index, s] of plan.steps.entries()) {
      let outcome: ObservedOutcome;
      switch (s.type) {
        case "respond": {
          const res = await respondToInvitation(guests[s.guest].token, {
            guestName: `ゲスト${s.guest}`,
            guestEmail: `guest${s.guest}@example.com`,
            attendance: s.accept ? "accepted" : "declined",
            companions: Array.from({ length: s.companions }, (_, k) => ({
              name: `同伴${k + 1}`,
            })),
          });
          outcome =
            res === undefined
              ? { kind: "ok", message: null }
              : res.code === "seat_full"
                ? { kind: "seat_full", message: res.error ?? null }
                : { kind: "other", message: JSON.stringify(res) };
          break;
        }
        case "proxy": {
          const res = await proxyChangeStatus(event.id, ids[s.guest], s.to);
          outcome =
            res === undefined
              ? { kind: "ok", message: null }
              : res.error === SEAT_FULL_PROXY
                ? { kind: "seat_full", message: res.error }
                : { kind: "other", message: res.error };
          break;
        }
        case "invalidate":
        case "delete": {
          const act =
            s.type === "invalidate" ? invalidateInvitation : deleteInvitation;
          const res = await act(event.id, ids[s.guest]);
          outcome =
            res === undefined
              ? { kind: "ok", message: null }
              : { kind: "other", message: res.error };
          break;
        }
        case "setSeats": {
          const form = new FormData();
          form.set("totalSeats", s.seats === null ? "" : String(s.seats));
          const res = await updateEvent(event.id, null, form);
          outcome =
            res && "event" in res
              ? { kind: "ok", message: null }
              : res?.fieldErrors?.totalSeats
                ? { kind: "seat_full", message: res.fieldErrors.totalSeats }
                : { kind: "other", message: JSON.stringify(res) };
          break;
        }
      }
      observe(`outcome#${index + 1}`, outcome);
      await record(index + 1);
    }
  } catch (error) {
    observe(
      "error",
      error instanceof Error ? error.message : JSON.stringify(error),
    );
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

/** 本番が例外を投げた履歴は、どの法則でも違反にする */
function eachStep(
  expected: ReadonlyArray<SeatExpectation>,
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
  for (let i = 0; i < expected.length; i++) {
    const verdict = compare(i);
    if (verdict) return verdict;
  }
  return pass;
}

const outcomeAt = (observations: ReadonlyArray<Observation>, i: number) =>
  valueAt(observations, `outcome#${i}`) as ObservedOutcome | undefined;
const stateAt = (observations: ReadonlyArray<Observation>, i: number) =>
  valueAt(observations, `state#${i}`) as ObservedState | undefined;

// ============================================================
// Reach
// ============================================================

const STATES = {
  respondRefused: "満席で出席の回答を断られる",
  respondExact: "残りの席ちょうどで出席の回答が通る",
  respondOwnSeats: "出席中のゲストが、自分の今の席を足して同伴者を増やす",
  respondUnlimited: "無制限の会で、消費のある状態から出席の回答が通る",
  proxyAcceptOk: "代理で欠席 → 出席が通る",
  proxyAcceptRefused: "満席で代理の欠席 → 出席を断られる",
  proxyAcceptUnlimited:
    "無制限の会で、消費のある状態から代理の欠席 → 出席が通る",
  proxyDecline: "代理で出席 → 欠席にして席を返す",
  invalidateAccepted: "出席の招待を無効化して席を返す",
  invalidatePending: "未回答の招待を無効化する",
  deleteInvalidated: "無効化した招待を削除する",
  declineAfterAccept: "同伴者のいる出席から欠席に回答し直す",
  seatsExact: "座席数を消費ちょうどまで下げる",
  seatsRefused: "座席数を消費より下げようとして断られる",
  seatsUnlimited: "座席数を無制限に変える",
} as const;
type StateName = (typeof STATES)[keyof typeof STATES];
const ALL_STATES = Object.values(STATES) as StateName[];

/** 計画とモデルの期待値から、入った状態を数える */
function reached(
  plan: SeatPlan,
  _trace: ReadonlyArray<Observation>,
  expected: ReadonlyArray<SeatExpectation>,
): Iterable<string> {
  const states = new Set<StateName>();
  plan.steps.forEach((s, i) => {
    const before = expected[i];
    const after = expected[i + 1];
    const ok = after.outcome === "ok";
    switch (s.type) {
      case "respond": {
        const self: Guest = before.guests[s.guest];
        if (!s.accept) {
          if (self.status === "accepted" && self.companions > 0)
            states.add(STATES.declineAfterAccept);
          break;
        }
        if (!ok) {
          states.add(STATES.respondRefused);
          break;
        }
        if (before.seats === null) {
          if (before.consumed > 0) states.add(STATES.respondUnlimited);
          break;
        }
        const own = self.status === "accepted" ? 1 + self.companions : 0;
        const free = before.seats - before.consumed;
        if (free + own === 1 + s.companions) states.add(STATES.respondExact);
        if (own > 0 && free < 1 + s.companions)
          states.add(STATES.respondOwnSeats);
        break;
      }
      case "proxy":
        if (s.to === "declined") states.add(STATES.proxyDecline);
        else {
          states.add(ok ? STATES.proxyAcceptOk : STATES.proxyAcceptRefused);
          if (before.seats === null && before.consumed > 0)
            states.add(STATES.proxyAcceptUnlimited);
        }
        break;
      case "invalidate":
        if (before.guests[s.guest].status === "accepted")
          states.add(STATES.invalidateAccepted);
        if (before.guests[s.guest].status === "pending")
          states.add(STATES.invalidatePending);
        break;
      case "delete":
        states.add(STATES.deleteInvalidated);
        break;
      case "setSeats":
        if (s.seats === null) states.add(STATES.seatsUnlimited);
        else if (!ok) states.add(STATES.seatsRefused);
        else if (s.seats === before.consumed) states.add(STATES.seatsExact);
        break;
    }
  });
  return states;
}

// ============================================================
// 状態に入る構成済み履歴
// ============================================================

const accept = (pick: number, companions = 0): SeatAction => ({
  type: "respond",
  pick,
  accept: true,
  companions,
});
const decline = (pick: number): SeatAction => ({
  type: "respond",
  pick,
  accept: false,
  companions: 0,
});
const proxy = (pick: number): SeatAction => ({ type: "proxy", pick });
const invalidate = (pick: number): SeatAction => ({ type: "invalidate", pick });
const remove = (pick: number): SeatAction => ({ type: "delete", pick });
const setSeats = (seats: number | null): SeatAction => ({
  type: "setSeats",
  seats,
});

const built =
  (seats: number | null, actions: ReadonlyArray<SeatAction>) =>
  (_g: SeatHistory): SeatHistory => ({ seats, guests: 2, actions });

const CONSTRUCTED: Record<StateName, ConstructedHistory<SeatHistory>> = {
  [STATES.respondRefused]: {
    name: "1 席の会で、2 人目が出席を回答する",
    enters: [STATES.respondRefused],
    build: built(1, [accept(0), accept(1)]),
  },
  [STATES.respondExact]: {
    name: "3 席の会で、同伴者 2 人と出席を回答する",
    enters: [STATES.respondExact],
    build: built(3, [accept(0, 2)]),
  },
  [STATES.respondOwnSeats]: {
    name: "3 席の会で、同伴者 1 人の出席から 2 人に増やす",
    enters: [STATES.respondOwnSeats],
    build: built(3, [accept(0, 1), accept(0, 2)]),
  },
  [STATES.respondUnlimited]: {
    name: "無制限の会で、2 組が同伴者 3 人と出席を回答する",
    enters: [STATES.respondUnlimited],
    build: built(null, [accept(0, 3), accept(1, 3)]),
  },
  [STATES.proxyAcceptOk]: {
    name: "2 席の会で、欠席を代理で出席にする",
    enters: [STATES.proxyAcceptOk],
    build: built(2, [decline(0), proxy(0)]),
  },
  [STATES.proxyAcceptRefused]: {
    name: "1 席の会で、もう 1 組が出席のときに欠席を代理で出席にする",
    enters: [STATES.proxyAcceptRefused],
    build: built(1, [decline(0), accept(1), proxy(0)]),
  },
  [STATES.proxyAcceptUnlimited]: {
    name: "無制限の会で、もう 1 組が同伴者 3 人と出席のときに欠席を代理で出席にする",
    enters: [STATES.proxyAcceptUnlimited],
    build: built(null, [accept(1, 3), decline(0), proxy(0)]),
  },
  [STATES.proxyDecline]: {
    name: "2 席の会で、出席を代理で欠席にしてから、もう 1 組が出席する",
    enters: [STATES.proxyDecline],
    build: built(2, [accept(0, 1), proxy(0), accept(1, 1)]),
  },
  [STATES.invalidateAccepted]: {
    name: "2 席の会で、出席を無効化してから、もう 1 組が出席する",
    enters: [STATES.invalidateAccepted],
    build: built(2, [accept(0, 1), invalidate(0), accept(0, 1)]),
  },
  [STATES.invalidatePending]: {
    name: "2 席の会で、未回答の招待を無効化する",
    enters: [STATES.invalidatePending],
    build: built(2, [invalidate(0)]),
  },
  [STATES.deleteInvalidated]: {
    name: "出席を無効化して削除する",
    enters: [STATES.deleteInvalidated],
    build: built(3, [accept(0, 1), invalidate(0), remove(0)]),
  },
  [STATES.declineAfterAccept]: {
    name: "同伴者 2 人の出席から欠席に回答し直す",
    enters: [STATES.declineAfterAccept],
    build: built(4, [accept(0, 2), decline(0)]),
  },
  [STATES.seatsExact]: {
    name: "6 席の会で 3 人出席し、座席数を 3 に下げる",
    enters: [STATES.seatsExact],
    build: built(6, [accept(0, 2), setSeats(3)]),
  },
  [STATES.seatsRefused]: {
    name: "6 席の会で 3 人出席し、座席数を 2 に下げようとする",
    enters: [STATES.seatsRefused],
    build: built(6, [accept(0, 2), setSeats(2)]),
  },
  [STATES.seatsUnlimited]: {
    name: "2 席の会を無制限にして、同伴者 3 人と出席する",
    enters: [STATES.seatsUnlimited],
    build: built(2, [setSeats(null), accept(0, 3)]),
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
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: 各 action の座席の判定とコメントを根拠に法則 Z1〜Z3 を採用";
const LIMITS =
  "直列の履歴だけを見る（同時に押されたときは見ない）。公開中の会だけ、ゲストは 2〜4 組、操作は 8 件まで。会費 0 円で懇親会は無し。受領・来場の記録は扱わない";

const shared = {
  resolve: resolveSeats,
  model: (plan: SeatPlan) => expectedSeats(plan),
  reached,
  driver,
};

// ============================================================
// 法則
// ============================================================

oracleProperty({
  ...shared,
  id: "seats-Z1-refuse-only-when-full",
  law: {
    statement:
      "席が足りないときだけ断る。出席の回答は「座席数 − 消費 + その招待が今持つ席 ≥ 1 + 同伴者数」、代理の欠席 → 出席は「座席数 − 消費 ≥ 1」、座席数の変更は「新しい座席数 ≥ 消費」のとき通り、座席数の変更を断るときは今の消費をエラー文に出す。欠席・無効化・削除と、無制限の会では席で断られない。消費は出席の招待の本人と同伴者の数で、ほかの会の招待は数えない",
    authority: `src/app/i/[token]/_actions.ts respondToInvitation の座席枠チェック（selfSeats を足し戻す残席計算）、invitations/_actions.ts proxyChangeStatus の「declined → accepted: 空き枠チェック」、events/_actions.ts updateEvent の座席数の下限チェック、src/lib/queries/invitations.ts getConsumedSeats。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/lib/queries/invitations.ts#getConsumedSeats",
    "src/app/i/[token]/_actions.ts#respondToInvitation",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/invitations/_actions.ts#proxyChangeStatus",
    "src/app/(main)/events/_actions.ts#updateEvent",
  ],
  histories: histories([
    STATES.respondRefused,
    STATES.respondExact,
    STATES.respondOwnSeats,
    STATES.respondUnlimited,
    STATES.proxyAcceptOk,
    STATES.proxyAcceptRefused,
    STATES.proxyAcceptUnlimited,
    STATES.seatsExact,
    STATES.seatsRefused,
    STATES.seatsUnlimited,
  ]),
  check: (_plan, observations, expected) =>
    eachStep(expected, observations, "Z1", (i) => {
      const owed = expected[i];
      const consumed = differs(
        `consumed#${i}`,
        "Z1",
        valueAt(observations, `consumed#${i}`),
        owed.consumed,
      );
      if (consumed) return consumed;
      // 座席数の変更が通ったら、その値（空欄なら null）が保存されている
      const seats = differs(
        `state#${i}`,
        "Z1",
        stateAt(observations, i)?.seats,
        owed.seats,
      );
      if (seats || i === 0) return seats;
      const outcome = outcomeAt(observations, i);
      const kind = differs(`outcome#${i}`, "Z1", outcome?.kind, owed.outcome);
      if (kind) return kind;
      const step = _plan.steps[i - 1];
      if (
        step.type === "setSeats" &&
        owed.outcome === "seat_full" &&
        !outcome?.message?.includes(`いまの出席は ${owed.consumedBefore} 名`)
      ) {
        return violation(
          `outcome#${i}`,
          `座席数の変更を断ったエラー文に、今の消費 ${owed.consumedBefore} 名が無い: ${outcome?.message}`,
          "Z1",
        );
      }
      return undefined;
    }),
  calibrations: [
    {
      name: "満席なのに 2 人目の出席を受け付ける",
      law: "Z1",
      history: { constructed: CONSTRUCTED[STATES.respondRefused].name },
      corrupt: (trace) =>
        corruptLast(trace, "outcome#", () => ({ kind: "ok", message: null })),
    },
    {
      name: "座席数を空欄にしたのに、前の座席数が残る",
      law: "Z1",
      history: { constructed: CONSTRUCTED[STATES.seatsUnlimited].name },
      corrupt: (trace) =>
        corruptLast(trace, "state#", (v) => ({
          ...(v as ObservedState),
          seats: 2,
        })),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "seats-Z2-refused-changes-nothing",
  law: {
    statement:
      "満席で断られた操作は何も変えない。招待の状態・同伴者・座席数は操作の前と同じ",
    authority: `respondToInvitation と proxyChangeStatus は座席の判定と更新を同じトランザクションで行い、満席なら更新の前に返す。updateEvent は座席数の判定で返してから更新する。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/app/i/[token]/_actions.ts#respondToInvitation",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/invitations/_actions.ts#proxyChangeStatus",
    "src/app/(main)/events/_actions.ts#updateEvent",
  ],
  histories: histories([
    STATES.respondRefused,
    STATES.proxyAcceptRefused,
    STATES.seatsRefused,
  ]),
  check: (_plan, observations, expected) =>
    eachStep(expected, observations, "Z2", (i) => {
      if (i === 0 || outcomeAt(observations, i)?.kind !== "seat_full")
        return undefined;
      return differs(
        `state#${i}`,
        "Z2",
        stateAt(observations, i),
        stateAt(observations, i - 1),
      );
    }),
  calibrations: [
    {
      name: "座席数の変更を断ったのに、座席数を書き換える",
      law: "Z2",
      history: { constructed: CONSTRUCTED[STATES.seatsRefused].name },
      corrupt: (trace) =>
        corruptLast(trace, "state#", (v) => ({
          ...(v as ObservedState),
          seats: 2,
        })),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "seats-Z3-release",
  law: {
    statement:
      "欠席と無効化は席を返す。欠席の招待と無効化した招待は同伴者を持たない。削除した招待は残らない",
    authority: `proxyChangeStatus のコメント「accepted → declined: 同伴者削除」、invalidateInvitation のコメント「accepted の場合: 同伴者削除 + ステータスを declined に変更してシート解放」、respondToInvitation（欠席では同伴者を登録しない）、deleteInvitation の JSDoc「同伴者は CASCADE で自動削除、座席も解放される」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/app/i/[token]/_actions.ts#respondToInvitation",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/invitations/_actions.ts#proxyChangeStatus",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/invitations/_actions.ts#invalidateInvitation",
    "src/app/(main)/events/[eventId]/(app)/(tabbed)/invitations/_actions.ts#deleteInvitation",
  ],
  histories: histories([
    STATES.proxyDecline,
    STATES.invalidateAccepted,
    STATES.invalidatePending,
    STATES.deleteInvalidated,
    STATES.declineAfterAccept,
  ]),
  check: (_plan, observations, expected) =>
    eachStep(expected, observations, "Z3", (i) => {
      const state = stateAt(observations, i);
      for (const [g, owed] of expected[i].guests.entries()) {
        const seen = state?.guests[g];
        const exists = differs(`state#${i}`, "Z3", seen?.exists, !owed.deleted);
        if (exists) return exists;
        if (!seen?.exists) continue;
        if (
          (seen.status === "declined" || seen.invalidated) &&
          seen.companions !== 0
        ) {
          return violation(
            `state#${i}`,
            `欠席か無効化した招待 ${g} に同伴者が ${seen.companions} 人残っている`,
            "Z3",
          );
        }
        // 席を返したかは、欠席・無効化をモデルどおりに反映したかで見る
        const status = differs(
          `state#${i}`,
          "Z3",
          { status: seen.status, invalidated: seen.invalidated },
          { status: owed.status, invalidated: owed.invalidated },
        );
        if (status) return status;
      }
      return undefined;
    }),
  calibrations: [
    {
      name: "欠席に回答し直しても同伴者が残る",
      law: "Z3",
      history: { constructed: CONSTRUCTED[STATES.declineAfterAccept].name },
      corrupt: (trace) =>
        corruptLast(trace, "state#", (v) => {
          const state = v as ObservedState;
          return {
            ...state,
            guests: state.guests.map((g, i) =>
              i === 0 ? { ...g, companions: 2 } : g,
            ),
          };
        }),
    },
  ],
});
