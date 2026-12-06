/*
 * checkin.oracle.db.test.ts のモデル。本番（src/）は import しない。
 * 人（招待の本人・同伴者）ごとに「来場の記録」（記録した時刻、無ければ null）を持ち、
 * 法則 R1〜R5 の文から、各操作の結果とそのあとの記録、再検証するページを出す。
 * 照会が返す請求は payment.oracle.model.ts の billing（請求の法則のモデル）を使う。
 */

import { billing } from "./payment.oracle.model";

export type EventStatus = "draft" | "published" | "ongoing" | "finished";
export type InvitationStatus = "accepted" | "pending" | "declined";

/** 来場の記録。記録した時刻か、未来場なら null */
export type Arrival = number | null;

/** 会の料金設定 */
export type Fees = {
  attendanceFee: number;
  afterPartyEnabled: boolean;
  afterPartyFee: number;
};

export type AfterPartyAnswer = "attending" | "declined" | null;
export type PaymentMethodAnswer = "prepaid" | "onsite" | null;
export type ReceiptMethod = "stripe" | "cash" | "electronic" | "manual";

/** 招待の受領 1 行（記録した順） */
export type PaymentSeed = {
  amount: number;
  method: ReceiptMethod;
  receivedAt: number;
  /** 主催者が取り消した行 */
  voided: boolean;
};

/** この会の招待 1 件。はじめの記録と、回答・受領を持つ */
export type Group = {
  status: InvitationStatus;
  invalidated: boolean;
  /** 招待した出演者がメンバーから外れている（発行時の名前で出す） */
  inviterGone: boolean;
  guest: Arrival;
  companions: ReadonlyArray<Arrival>;
  /** メールアドレスを回答している */
  email: boolean;
  paymentMethod: PaymentMethodAnswer;
  /** 本人の懇親会の回答 */
  afterParty: AfterPartyAnswer;
  /** 懇親会に参加する同伴者（ビット k が立っていれば k 番目の同伴者が参加） */
  companionParty: number;
  payments: ReadonlyArray<PaymentSeed>;
};

/** 操作の対象の招待。この会の招待の番号（招待の数で割った余り）か、別の会の招待 */
export type GroupRef = number | "other";

/** 生成する操作 */
export type CheckInAction =
  /**
   * 記録・取り消し。who は本人、同伴者の指定なし、同伴者（own なら自分の招待の
   * 同伴者、そうでなければよその同伴者。自分の招待に同伴者がいなければよその同伴者）
   */
  | {
      type: "checkIn" | "undo";
      group: GroupRef;
      who: "guest" | "missing" | { own: boolean; pick: number };
    }
  | { type: "bulk"; group: GroupRef }
  /** 照会。token は招待の番号、別の会の招待、知らない token */
  | { type: "lookup"; token: number | "other" | "unknown" };

export type CheckInHistory = {
  eventStatus: EventStatus;
  fees: Fees;
  /** 操作する人がこの会のメンバーか（そうでなければメンバーでないユーザー） */
  member: boolean;
  groups: ReadonlyArray<Group>;
  actions: ReadonlyArray<CheckInAction>;
};

/**
 * 人の呼び名（モデルだけのもの）。この会の招待 g の本人は "g0"、その k 番目の同伴者は
 * "g0.c1"。別の会の招待の本人は "x"、その同伴者は "x.c0"
 */
export type Person = string;

/** resolve が出す、対象の決まった操作 */
export type CheckInStep =
  | {
      type: "checkIn" | "undo";
      group: number | "other";
      target:
        | { kind: "guest" }
        | { kind: "missing" }
        /** 指定した同伴者（よその招待の同伴者も含む） */
        | { kind: "companion"; person: Person };
    }
  | { type: "bulk"; group: number | "other" }
  | { type: "lookup"; token: number | "other" | "unknown" };

export type CheckInPlan = {
  eventStatus: EventStatus;
  fees: Fees;
  member: boolean;
  groups: ReadonlyArray<Group>;
  /** 各操作の時刻（操作 i は times[i]） */
  times: ReadonlyArray<number>;
  steps: ReadonlyArray<CheckInStep>;
};

/** 別の会の招待の同伴者の数 */
export const OTHER_COMPANIONS = 1;
export const MEMBER_NAME = "出演者A";
export const guestName = (g: number) => `ゲスト${g}`;
export const snapshotName = (g: number) => `発行時の名前${g}`;
export const groupPerson = (g: number | "other"): Person =>
  g === "other" ? "x" : `g${g}`;
export const companionPerson = (g: number | "other", k: number): Person =>
  `${groupPerson(g)}.c${k}`;
const belongsTo = (person: Person, g: number | "other") =>
  person.startsWith(`${groupPerson(g)}.`);

/** この会の id。再検証するページの path に入る */
export const EVENT_ID = "ev-main";
export const tokenOf = (token: number | "other" | "unknown") =>
  token === "unknown" ? "tok-unknown" : `tok-${groupPerson(token)}`;
export const guestEmailOf = (g: number) => `guest${g}@example.com`;
export const companionName = (person: Person) => `同伴者 ${person}`;
export const paymentId = (g: number, j: number) => `pay-${groupPerson(g)}-${j}`;
/** Stripe の受領だけが Checkout セッション ID を持つ */
export const checkoutSessionOf = (id: string, method: ReceiptMethod) =>
  method === "stripe" ? `cs-${id}` : null;
export const attendsParty = (grp: Group, k: number) =>
  ((grp.companionParty >> k) & 1) === 1;

/** 操作の時刻。はじめの記録（1〜999）より後で、操作ごとに 1000 進む */
export const stepTime = (i: number) => 1_000_000 + 1000 * (i + 1);

/** 生成した操作を、対象の決まった操作に直す */
export function resolveCheckIn(history: CheckInHistory): CheckInPlan {
  const n = history.groups.length;
  const group = (ref: GroupRef) => (ref === "other" ? "other" : ref % n);
  const companionsOf = (g: number | "other") =>
    g === "other" ? OTHER_COMPANIONS : history.groups[g].companions.length;
  const everyCompanion: Person[] = [
    ...history.groups.flatMap((grp, g) =>
      grp.companions.map((_, k) => companionPerson(g, k)),
    ),
    ...Array.from({ length: OTHER_COMPANIONS }, (_, k) =>
      companionPerson("other", k),
    ),
  ];
  const steps = history.actions.map((a): CheckInStep => {
    switch (a.type) {
      case "checkIn":
      case "undo": {
        const g = group(a.group);
        if (a.who === "guest" || a.who === "missing")
          return { type: a.type, group: g, target: { kind: a.who } };
        const own = companionsOf(g);
        if (a.who.own && own > 0)
          return {
            type: a.type,
            group: g,
            target: {
              kind: "companion",
              person: companionPerson(g, a.who.pick % own),
            },
          };
        // よその同伴者。別の会の招待に同伴者がいるので、候補は空にならない
        const foreign = everyCompanion.filter((p) => !belongsTo(p, g));
        return {
          type: a.type,
          group: g,
          target: {
            kind: "companion",
            person: foreign[a.who.pick % foreign.length],
          },
        };
      }
      case "bulk":
        return { type: "bulk", group: group(a.group) };
      case "lookup":
        return {
          type: "lookup",
          token: typeof a.token === "number" ? a.token % n : a.token,
        };
    }
  });
  return {
    eventStatus: history.eventStatus,
    fees: history.fees,
    member: history.member,
    groups: history.groups,
    times: steps.map((_, i) => stepTime(i)),
    steps,
  };
}

// ============================================================
// 期待値
// ============================================================

export type ErrorCode =
  | "forbidden"
  | "not_started"
  | "not_found"
  | "not_accepted"
  | "invalidated"
  | "companion_required"
  | "companion_not_found"
  | "invalid_qr"
  | "other_event"
  | "pending"
  | "declined";

export type Summary = {
  totalAccepted: number;
  totalCompanions: number;
  checkedInGuests: number;
  checkedInCompanions: number;
};

export type Who = { guestName: string | null; inviterDisplayName: string };

export type PersonArrival = { person: Person; checkedIn: boolean; at: Arrival };

export type Receipt = {
  id: string;
  amount: number;
  method: ReceiptMethod;
  receivedAt: number;
  checkoutSessionId: string | null;
};

/** 照会が返す支払い。請求は今の設定と回答から、受領は取り消していない行から */
export type LookupPayment = {
  billing: ReturnType<typeof billing>;
  paymentMethod: PaymentMethodAnswer;
  paidAmount: number;
  receipts: ReadonlyArray<Receipt>;
};

/** 操作の結果。driver も同じ形に直して記録する */
export type Outcome =
  | { ok: false; code: ErrorCode; who: Who | null }
  | {
      ok: true;
      type: "checkIn";
      at: number;
      updated: boolean;
      summary: Summary;
    }
  | { ok: true; type: "undo"; summary: Summary }
  | {
      ok: true;
      type: "bulk";
      at: number;
      guest: boolean;
      /** 同伴者ごとの updated（人の呼び名の順。返り値の順序は問わない） */
      companions: ReadonlyArray<{ person: Person; updated: boolean }>;
      summary: Summary;
    }
  | {
      ok: true;
      type: "lookup";
      code: "found" | "already_checked_in";
      /** already_checked_in の来場時刻（found では null） */
      at: number | null;
      guestName: string | null;
      inviterDisplayName: string;
      /** 照会が返す本人と同伴者の記録（人の呼び名の順） */
      people: ReadonlyArray<PersonArrival>;
      guestEmail: string | null;
      afterPartyAttendance: AfterPartyAnswer;
      /** 懇親会に参加する人数 */
      afterPartyCount: number;
      payment: LookupPayment;
      /** 同伴者の名前と懇親会の回答（人の呼び名の順） */
      companions: ReadonlyArray<{
        person: Person;
        name: string;
        afterPartyAttending: boolean;
      }>;
    };

/** 人ごとの記録 */
export type Arrivals = Readonly<Record<Person, Arrival>>;

export type CheckInExpectation = {
  /** この操作の結果（添字 0 の開始状態では null） */
  outcome: Outcome | null;
  /** 操作のあとの記録 */
  arrivals: Arrivals;
  /**
   * R5: この操作で再検証するページ（並びは問わないので path の順）。記録を変えずに
   * 通った記録・取り消し・一括記録では問わないので null
   */
  revalidated: ReadonlyArray<string> | null;
};

function initialArrivals(plan: CheckInPlan): Arrivals {
  const arrivals: Record<Person, Arrival> = {};
  plan.groups.forEach((grp, g) => {
    arrivals[groupPerson(g)] = grp.guest;
    grp.companions.forEach((r, k) => {
      arrivals[companionPerson(g, k)] = r;
    });
  });
  arrivals[groupPerson("other")] = null;
  for (let k = 0; k < OTHER_COMPANIONS; k++)
    arrivals[companionPerson("other", k)] = null;
  return arrivals;
}

/**
 * R2: 集計は「この会の出席の招待」の本人・同伴者と、そのうち来場済みの数。
 * 出席のまま無効化した招待は数えない（queries.oracle.db.test.ts の R1 と同じ定義。メンテナの決定 2026-12-05）
 */
function summaryOf(plan: CheckInPlan, arrivals: Arrivals): Summary {
  const summary: Summary = {
    totalAccepted: 0,
    totalCompanions: 0,
    checkedInGuests: 0,
    checkedInCompanions: 0,
  };
  plan.groups.forEach((grp, g) => {
    if (grp.status !== "accepted" || grp.invalidated) return;
    summary.totalAccepted += 1;
    if (arrivals[groupPerson(g)] !== null) summary.checkedInGuests += 1;
    grp.companions.forEach((_, k) => {
      summary.totalCompanions += 1;
      if (arrivals[companionPerson(g, k)] !== null)
        summary.checkedInCompanions += 1;
    });
  });
  return summary;
}

/** R4: 照会のエラーで見せる氏名と招待者（メンバーが外れていれば発行時の名前 +「（削除済み）」） */
function whoOf(plan: CheckInPlan, g: number): Who {
  return {
    guestName: guestName(g),
    inviterDisplayName: plan.groups[g].inviterGone
      ? `${snapshotName(g)}（削除済み）`
      : MEMBER_NAME,
  };
}

/**
 * R4: 受領は取り消していない行を、受領日時の古い順（同時刻は記録した順）に並べ、
 * その合計を受領額にする
 */
function receiptsOf(
  g: number,
  grp: Group,
): Omit<LookupPayment, "billing" | "paymentMethod"> {
  const receipts: Receipt[] = [];
  grp.payments.forEach((p, j) => {
    if (p.voided) return;
    const id = paymentId(g, j);
    let slot = receipts.length;
    while (slot > 0 && receipts[slot - 1].receivedAt > p.receivedAt) slot--;
    receipts.splice(slot, 0, {
      id,
      amount: p.amount,
      method: p.method,
      receivedAt: p.receivedAt,
      checkoutSessionId: checkoutSessionOf(id, p.method),
    });
  });
  return {
    paidAmount: receipts.reduce((sum, r) => sum + r.amount, 0),
    receipts,
  };
}

/** R4: 出席の招待の照会が返す、回答・懇親会・支払い・同伴者 */
function lookupDetails(plan: CheckInPlan, g: number) {
  const grp = plan.groups[g];
  const partyCompanions = grp.companions.filter((_, k) =>
    attendsParty(grp, k),
  ).length;
  // 請求は今の設定と回答から出す。懇親会の人数も請求と同じ数
  // （懇親会が無効なら、回答が残っていても 0）
  const bill = billing(plan.fees, {
    status: "accepted",
    companionCount: grp.companions.length,
    afterPartyAttendance: grp.afterParty,
    afterPartyCompanionCount: partyCompanions,
  });
  return {
    guestEmail: grp.email ? guestEmailOf(g) : null,
    afterPartyAttendance: grp.afterParty,
    afterPartyCount: bill.afterPartyCount,
    payment: {
      billing: bill,
      paymentMethod: grp.paymentMethod,
      ...receiptsOf(g, grp),
    },
    companions: grp.companions.map((_, k) => {
      const person = companionPerson(g, k);
      return {
        person,
        name: companionName(person),
        afterPartyAttending: attendsParty(grp, k),
      };
    }),
  };
}

/** 1 つの操作の結果と、そのあとの記録。断るときと照会は記録を変えない（R3・R4） */
function step(
  plan: CheckInPlan,
  arrivals: Arrivals,
  s: CheckInStep,
  now: number,
): { outcome: Outcome; arrivals: Arrivals } {
  const refuse = (code: ErrorCode, who: Who | null = null) => ({
    outcome: { ok: false as const, code, who },
    arrivals,
  });
  // R3・R4: メンバーでなければ forbidden、開催前（開催中・終了でない）なら not_started
  if (!plan.member) return refuse("forbidden");
  if (plan.eventStatus !== "ongoing" && plan.eventStatus !== "finished")
    return refuse("not_started");

  if (s.type === "lookup") {
    if (s.token === "unknown") return refuse("invalid_qr");
    if (s.token === "other") return refuse("other_event");
    const g = s.token;
    const grp = plan.groups[g];
    const who = whoOf(plan, g);
    if (grp.invalidated) return refuse("invalidated", who);
    if (grp.status !== "accepted") return refuse(grp.status, who);
    const people = [
      groupPerson(g),
      ...grp.companions.map((_, k) => companionPerson(g, k)),
    ];
    const guest = arrivals[groupPerson(g)];
    return {
      outcome: {
        ok: true,
        type: "lookup",
        code: guest === null ? "found" : "already_checked_in",
        at: guest,
        ...who,
        people: people.map((person) => ({
          person,
          checkedIn: arrivals[person] !== null,
          at: arrivals[person],
        })),
        ...lookupDetails(plan, g),
      },
      arrivals,
    };
  }

  // R3: 招待がこの会に無い
  if (s.group === "other") return refuse("not_found");
  const g = s.group;
  const grp = plan.groups[g];
  // R3: 記録・一括は出席で無効化していない招待だけ。取り消しは招待の状態を問わない
  if (s.type !== "undo") {
    if (grp.status !== "accepted") return refuse("not_accepted");
    if (grp.invalidated) return refuse("invalidated");
  }
  const next: Record<Person, Arrival> = { ...arrivals };
  // R1: 記録は未記録の人だけを今の時刻で記録する
  const record = (person: Person) => {
    const updated = next[person] === null;
    if (updated) next[person] = now;
    return updated;
  };

  if (s.type === "bulk") {
    // R1: 一括は本人と同伴者全員に、同じ時刻で記録を行う
    const guest = record(groupPerson(g));
    const companions = grp.companions.map((_, k) => {
      const person = companionPerson(g, k);
      return { person, updated: record(person) };
    });
    return {
      outcome: {
        ok: true,
        type: "bulk",
        at: now,
        guest,
        companions,
        summary: summaryOf(plan, next),
      },
      arrivals: next,
    };
  }

  let person: Person;
  if (s.target.kind === "guest") person = groupPerson(g);
  else if (s.target.kind === "missing") return refuse("companion_required");
  else if (!belongsTo(s.target.person, g)) return refuse("companion_not_found");
  else person = s.target.person;

  if (s.type === "undo") {
    // R1: 取り消しは記録を消す
    next[person] = null;
    return {
      outcome: { ok: true, type: "undo", summary: summaryOf(plan, next) },
      arrivals: next,
    };
  }
  const updated = record(person);
  return {
    outcome: {
      ok: true,
      type: "checkIn",
      // R2: 操作のあとのその人の記録（記録済みならその時刻、そうでなければ今の時刻）
      at: next[person] as number,
      updated,
      summary: summaryOf(plan, next),
    },
    arrivals: next,
  };
}

/**
 * R5: 来場の記録を変えた操作は、会の画面（layout ごと）とその招待のページを再検証する。
 * 断った操作と照会は再検証しない
 */
function revalidatedBy(
  s: CheckInStep,
  outcome: Outcome,
  before: Arrivals,
  after: Arrivals,
): ReadonlyArray<string> | null {
  if (!outcome.ok || s.type === "lookup") return [];
  const changed = Object.keys(after).some((p) => after[p] !== before[p]);
  if (!changed) return null;
  return [`/events/${EVENT_ID} (layout)`, `/i/${tokenOf(s.group)}`];
}

export function expectedCheckIn(plan: CheckInPlan): CheckInExpectation[] {
  let arrivals = initialArrivals(plan);
  const out: CheckInExpectation[] = [
    { outcome: null, arrivals, revalidated: [] },
  ];
  plan.steps.forEach((s, i) => {
    const r = step(plan, arrivals, s, plan.times[i]);
    out.push({
      ...r,
      revalidated: revalidatedBy(s, r.outcome, arrivals, r.arrivals),
    });
    arrivals = r.arrivals;
  });
  return out;
}
