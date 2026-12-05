/*
 * seats.oracle.db.test.ts のモデル。本番（src/）は import しない。
 * 公開中の会の座席数と、ゲストの招待ごとの「状態・同伴者数・無効化・削除」を持ち、
 * 法則 Z1〜Z3 の文から、各操作が通るか（満席で断られるか）と、そのあとの状態を出す。
 */

export type GuestStatus = "pending" | "accepted" | "declined";

export type Guest = {
  status: GuestStatus;
  companions: number;
  invalidated: boolean;
  deleted: boolean;
};

/** 生成する操作。対象は pick 番目の候補（候補が無ければその操作は飛ばす） */
export type SeatAction =
  /** ゲストが回答する。accept なら出席で同伴者 companions 人、そうでなければ欠席 */
  | { type: "respond"; pick: number; accept: boolean; companions: number }
  /** 主催者が出欠を代理で切り替える（欠席 → 出席、出席 → 欠席） */
  | { type: "proxy"; pick: number }
  /** 招待を無効化する */
  | { type: "invalidate"; pick: number }
  /** 無効化した招待を削除する */
  | { type: "delete"; pick: number }
  /** 座席数を変える（null は無制限） */
  | { type: "setSeats"; seats: number | null };

export type SeatHistory = {
  /** 会の座席数（null は無制限） */
  seats: number | null;
  /** ゲストの招待の数 */
  guests: number;
  actions: ReadonlyArray<SeatAction>;
};

/** resolve が出す、対象を決めた操作 */
export type SeatStep =
  | { type: "respond"; guest: number; accept: boolean; companions: number }
  | { type: "proxy"; guest: number; to: "accepted" | "declined" }
  | { type: "invalidate"; guest: number }
  | { type: "delete"; guest: number }
  | { type: "setSeats"; seats: number | null };

export type SeatPlan = {
  seats: number | null;
  guests: number;
  steps: ReadonlyArray<SeatStep>;
};

export type Outcome = "ok" | "seat_full";

export type SeatExpectation = {
  /** この操作の結果（添字 0 の開始状態では null） */
  outcome: Outcome | null;
  /** 操作の前の消費（座席数の変更で断られたとき、エラー文に出る数） */
  consumedBefore: number;
  /** 操作のあとの消費 */
  consumed: number;
  seats: number | null;
  guests: Guest[];
};

/** Z1: 消費は、出席の招待の本人と同伴者の数（削除した招待は数えない） */
export function consumedOf(guests: ReadonlyArray<Guest>): number {
  return guests
    .filter((g) => !g.deleted && g.status === "accepted")
    .reduce((sum, g) => sum + 1 + g.companions, 0);
}

type World = { seats: number | null; guests: Guest[] };

/** 1 つの操作の結果と、そのあとの状態。断られたら状態は変えない（Z2） */
function step(world: World, s: SeatStep): { outcome: Outcome; world: World } {
  const consumed = consumedOf(world.guests);
  const update = (i: number, next: Partial<Guest>): World => ({
    ...world,
    guests: world.guests.map((g, j) => (j === i ? { ...g, ...next } : g)),
  });
  const refuse = { outcome: "seat_full" as const, world };
  switch (s.type) {
    case "respond": {
      if (!s.accept) {
        // Z3: 欠席は同伴者を持たない
        return {
          outcome: "ok",
          world: update(s.guest, { status: "declined", companions: 0 }),
        };
      }
      if (world.seats !== null) {
        // Z1: 座席数 − 消費 + その招待が今持つ席 ≥ 1 + 同伴者数 のときだけ通る
        const self = world.guests[s.guest];
        const own = self.status === "accepted" ? 1 + self.companions : 0;
        if (world.seats - consumed + own < 1 + s.companions) return refuse;
      }
      return {
        outcome: "ok",
        world: update(s.guest, {
          status: "accepted",
          companions: s.companions,
        }),
      };
    }
    case "proxy":
      if (s.to === "accepted") {
        // Z1: 代理の欠席 → 出席は、座席数 − 消費 ≥ 1 のときだけ通る
        if (world.seats !== null && world.seats - consumed < 1) return refuse;
        return {
          outcome: "ok",
          world: update(s.guest, { status: "accepted" }),
        };
      }
      return {
        outcome: "ok",
        world: update(s.guest, { status: "declined", companions: 0 }),
      };
    case "invalidate": {
      // Z3: 出席を無効化すると欠席になり、同伴者を持たない
      const accepted = world.guests[s.guest].status === "accepted";
      return {
        outcome: "ok",
        world: update(s.guest, {
          invalidated: true,
          ...(accepted ? { status: "declined", companions: 0 } : {}),
        }),
      };
    }
    case "delete":
      return { outcome: "ok", world: update(s.guest, { deleted: true }) };
    case "setSeats":
      // Z1: 新しい座席数 ≥ 消費 か、無制限のときだけ通る
      if (s.seats !== null && s.seats < consumed) return refuse;
      return { outcome: "ok", world: { ...world, seats: s.seats } };
  }
}

/** 生成した操作を、その時点の状態で対象の決まった操作に直す。候補が無い操作は落とす */
export function resolveSeats(history: SeatHistory): SeatPlan {
  let world: World = {
    seats: history.seats,
    guests: Array.from({ length: history.guests }, () => ({
      status: "pending" as const,
      companions: 0,
      invalidated: false,
      deleted: false,
    })),
  };
  const steps: SeatStep[] = [];
  const pickFrom = (pick: number, ok: (g: Guest) => boolean) => {
    const candidates = world.guests.flatMap((g, i) => (ok(g) ? [i] : []));
    return candidates.length === 0
      ? null
      : candidates[pick % candidates.length];
  };
  const live = (g: Guest) => !g.deleted && !g.invalidated;
  for (const action of history.actions) {
    let s: SeatStep | null = null;
    switch (action.type) {
      case "respond": {
        const guest = pickFrom(action.pick, live);
        if (guest !== null)
          s = {
            type: "respond",
            guest,
            accept: action.accept,
            companions: action.accept ? action.companions : 0,
          };
        break;
      }
      case "proxy": {
        // 未回答の招待は代理で変えられない
        const guest = pickFrom(
          action.pick,
          (g) => live(g) && g.status !== "pending",
        );
        if (guest !== null)
          s = {
            type: "proxy",
            guest,
            to:
              world.guests[guest].status === "accepted"
                ? "declined"
                : "accepted",
          };
        break;
      }
      case "invalidate": {
        const guest = pickFrom(action.pick, live);
        if (guest !== null) s = { type: "invalidate", guest };
        break;
      }
      case "delete": {
        const guest = pickFrom(action.pick, (g) => !g.deleted && g.invalidated);
        if (guest !== null) s = { type: "delete", guest };
        break;
      }
      case "setSeats":
        s = { type: "setSeats", seats: action.seats };
        break;
    }
    if (s === null) continue;
    steps.push(s);
    world = step(world, s).world;
  }
  return { seats: history.seats, guests: history.guests, steps };
}

/** 開始状態と、各操作のあとの期待値を並べる（添字 0 が開始状態） */
export function expectedSeats(plan: SeatPlan): SeatExpectation[] {
  let world: World = {
    seats: plan.seats,
    guests: Array.from({ length: plan.guests }, () => ({
      status: "pending" as const,
      companions: 0,
      invalidated: false,
      deleted: false,
    })),
  };
  const expectations: SeatExpectation[] = [
    {
      outcome: null,
      consumedBefore: 0,
      consumed: 0,
      seats: world.seats,
      guests: world.guests,
    },
  ];
  for (const s of plan.steps) {
    const consumedBefore = consumedOf(world.guests);
    const result = step(world, s);
    world = result.world;
    expectations.push({
      outcome: result.outcome,
      consumedBefore,
      consumed: consumedOf(world.guests),
      seats: world.seats,
      guests: world.guests,
    });
  }
  return expectations;
}
