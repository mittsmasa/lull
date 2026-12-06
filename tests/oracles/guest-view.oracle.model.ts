/*
 * ゲストの招待状画面の oracle（invitation-view・guest-payment・guest-party・
 * invitation-summary）が共有するモデル。法則の文から期待値を出す。本番コードは
 * import しない（本番と同じ誤りを写さないため）。
 */

export type ModelEventStatus = "draft" | "published" | "ongoing" | "finished";
export type ModelInvitationStatus = "pending" | "accepted" | "declined";

export type ScreenKind =
  | "before"
  | "full"
  | "accepted"
  | "declined"
  | "dayof"
  | "memory"
  | "preparing"
  | "expired"
  | "invalid"
  | "restricted";

export type ScreenInput = {
  eventStatus: ModelEventStatus;
  invitationStatus: ModelInvitationStatus;
  isInvalidated: boolean;
  remainingSeats: number | null;
};

/** V1：残席が決まっていて 0 以下なら満席（null は無制限） */
export function expectedSeatFull(remainingSeats: number | null): boolean {
  return remainingSeats !== null && remainingSeats <= 0;
}

/**
 * V1：画面は 無効化 → 下書き → 終了 → 回答 の順に一つに決まる。
 * 満席は「公開中・開催中 × 未回答」にだけ効く
 */
export function expectedScreen(input: ScreenInput): ScreenKind {
  const accepted = input.invitationStatus === "accepted";
  if (input.isInvalidated) return accepted ? "restricted" : "invalid";
  switch (input.eventStatus) {
    case "draft":
      return "preparing";
    case "finished":
      return accepted ? "memory" : "expired";
    case "published":
    case "ongoing": {
      if (input.invitationStatus === "pending")
        return expectedSeatFull(input.remainingSeats) ? "full" : "before";
      if (input.invitationStatus === "declined") return "declined";
      return input.eventStatus === "published" ? "accepted" : "dayof";
    }
  }
}

/**
 * V2：回答シートを開けるのは、無効化なしで公開中・開催中のとき。
 * 未回答はどちらでも開け、回答済みは公開中だけ開ける
 */
export function expectedCanAnswer(input: ScreenInput): boolean {
  if (input.isInvalidated) return false;
  const open =
    input.eventStatus === "published" || input.eventStatus === "ongoing";
  if (!open) return false;
  return (
    input.invitationStatus === "pending" || input.eventStatus === "published"
  );
}

// ============================================================
// お支払い（P1〜P4）
// ============================================================

/** Stripe が作れる最小の額（円）。Stripe の制約で決まる */
export const MODEL_STRIPE_MIN = 50;
/** 決済から戻ったあと、受領の反映を待って再取得する回数の上限 */
export const MODEL_POLL_MAX = 20;

export type ModelReceipt = {
  id: string;
  amount: number;
  method: "stripe" | "cash" | "electronic";
  receivedAt: number;
  checkoutSessionId: string | null;
};

export type ModelPaymentState =
  | { kind: "none" }
  | {
      kind: "due";
      due: number;
      billingTotal: number;
      paidAmount: number;
      receipts: ModelReceipt[];
      online: boolean;
    }
  | {
      kind: "paid" | "refund";
      billingTotal: number;
      paidAmount: number;
      receipts: ModelReceipt[];
    };

/** P1・P2：請求と受領を比べて状態を決め、due ならカードで払えるかを付ける */
export function expectedPaymentState(input: {
  billingTotal: number;
  paidAmount: number;
  receipts: ModelReceipt[];
  stripeEnabled: boolean;
}): ModelPaymentState {
  const { billingTotal, paidAmount, receipts } = input;
  if (billingTotal === 0 && paidAmount === 0) return { kind: "none" };
  if (paidAmount > billingTotal)
    return { kind: "refund", billingTotal, paidAmount, receipts };
  if (paidAmount === billingTotal)
    return { kind: "paid", billingTotal, paidAmount, receipts };
  const due = billingTotal - paidAmount;
  return {
    kind: "due",
    due,
    billingTotal,
    paidAmount,
    receipts,
    online: input.stripeEnabled && due >= MODEL_STRIPE_MIN,
  };
}

/**
 * P3：session_id が null でも空でもなく、それを持つ受領のうち古い順で最初のものの
 * 額が 0 より大きければ、その額
 */
export function expectedReceivedAmount(
  receipts: ReadonlyArray<ModelReceipt>,
  sessionId: string | null,
): number | undefined {
  if (sessionId === null || sessionId === "") return undefined;
  for (const receipt of receipts) {
    if (receipt.checkoutSessionId !== sessionId) continue;
    return receipt.amount > 0 ? receipt.amount : undefined;
  }
  return undefined;
}

export type ModelCheckout =
  | { status: "ready" }
  | { status: "starting" }
  | { status: "failed"; message: string };

export type ModelPhase =
  | { kind: "idle"; cancelled: boolean; checkout: ModelCheckout }
  | { kind: "confirming" }
  | { kind: "unconfirmed" }
  | { kind: "completed" };

/**
 * P4：success のあとは状態と再取得回数だけで決まる。それ以外は idle で、
 * 開いている途中 → エラー文あり（空でない）→ ready の順に checkout を決める
 */
export function expectedPhase(input: {
  stateKind: ModelPaymentState["kind"];
  paymentQuery: "success" | "cancelled" | null;
  pollCount: number;
  starting: boolean;
  error: string | null;
}): ModelPhase {
  if (input.paymentQuery === "success") {
    if (input.stateKind !== "due") return { kind: "completed" };
    return input.pollCount >= MODEL_POLL_MAX
      ? { kind: "unconfirmed" }
      : { kind: "confirming" };
  }
  let checkout: ModelCheckout = { status: "ready" };
  if (input.starting) checkout = { status: "starting" };
  else if (input.error !== null && input.error !== "")
    checkout = { status: "failed", message: input.error };
  return {
    kind: "idle",
    cancelled: input.paymentQuery === "cancelled",
    checkout,
  };
}

// ============================================================
// 本人と同伴者（G1・G2）
// ============================================================

export type ModelCompanion = {
  id: string;
  name: string;
  afterPartyAttending: boolean;
  checkedIn: boolean;
  checkedInAt: number | null;
};

export type ModelParty = {
  guestName: string | null;
  afterPartyAttendance: "attending" | "declined" | null;
  checkedIn: boolean;
  checkedInAt: number | null;
  companions: ModelCompanion[];
};

export type ModelMember = {
  key: string;
  name: string;
  isSelf: boolean;
  checkedIn: boolean;
  checkedInAt: number | null;
  afterParty: boolean;
};

/** G2：名前が null のときだけ「ご本人」 */
export function expectedSelfName(party: ModelParty): string {
  return party.guestName === null ? "ご本人" : party.guestName;
}

/** G1：本人を先頭に、同伴者を渡された順に。受付時刻は受付済みの人だけ */
export function expectedMembers(party: ModelParty): ModelMember[] {
  const self: ModelMember = {
    key: "self",
    name: expectedSelfName(party),
    isSelf: true,
    checkedIn: party.checkedIn,
    checkedInAt: party.checkedIn ? party.checkedInAt : null,
    afterParty: party.afterPartyAttendance === "attending",
  };
  const others = party.companions.map((c): ModelMember => ({
    key: c.id,
    name: c.name,
    isSelf: false,
    checkedIn: c.checkedIn,
    checkedInAt: c.checkedIn ? c.checkedInAt : null,
    afterParty: c.afterPartyAttending,
  }));
  return [self, ...others];
}

/** G2：半券の Guest 欄、入場人数、回答の並び */
export function expectedPartyTexts(party: ModelParty): {
  label: string;
  admit: number;
  summary: string;
} {
  const n = party.companions.length;
  const name = expectedSelfName(party);
  const mark = (text: string, attending: boolean) =>
    attending ? `${text}（懇親会）` : text;
  const people = [
    mark(name, party.afterPartyAttendance === "attending"),
    ...party.companions.map((c) => mark(c.name, c.afterPartyAttending)),
  ];
  return {
    label: n === 0 ? name : `${name} ほか ${n} 名`,
    admit: n + 1,
    summary: people.join("・"),
  };
}
