/*
 * この oracle は、受付の名簿に来場の記録・取り消し・照会の結果を反映する関数と、この端末で
 * 記録した来場の一覧が、どの順で操作しても reception.ts のコメントどおりに動くことを保証
 * する。見るのは、各操作のあとの名簿、変わらなかった招待が同じ参照のままか、
 * selectDeviceCheckIns の戻り値。対象は applyCheckIn、upsertRosterItem、
 * selectDeviceCheckIns。
 *
 * ```ts
 * applyCheckIn(roster, "a", [{ type: "guest" }], true, 120) // → a の本人だけ来場済み・120。b は同じ参照
 * applyCheckIn(roster, "a", [{ type: "guest" }], false, 999) // → a の本人を未来場・時刻 null（999 は無視）
 * upsertRosterItem(roster, c) // → 名簿に無い c は末尾に足し、ある a は同じ位置で置き換える
 * selectDeviceCheckIns([r1], roster)
 *   // → r1 で来場にした人のうち、今の来場が r1 によるものだけ。だれも残らなければ r1 ごと消す
 * ```
 *
 * 間違えやすいのは、取り消したあと記録し直した人。端末の記録 r1 で来場にした本人を
 * 取り消し、別の記録 r2 で記録し直すと、本人はまた来場済みになる。r1 に本人を残すと、
 * r1 のトーストの「取り消す」が r2 の新しい来場を消してしまう。来場済みかどうかだけでなく、
 * その来場がどの記録によるものかで決まる。
 *
 * 動く部品は 3 つ。名簿（招待ごとの本人と同伴者の来場と時刻）、この端末の「記録」
 * （記録したときに来場にした人の一覧）、人ごとの「今の来場を作った記録」。
 *
 * 法則は 3 つ。
 * C1：applyCheckIn は指定した招待の指定した人だけを、記録なら来場済みとその時刻に、
 *     取り消しなら未来場・時刻なしにする。ほかの人とほかの招待は変えず、ほかの招待は
 *     同じ参照のまま返す。名簿に無い招待や同伴者を指定しても何も変わらない。
 * C2：upsertRosterItem は、同じ id の招待があればその位置で置き換え、無ければ末尾に
 *     足す。ほかの招待は変えない。
 * C3：記録・取り消し・記録し直し・他の端末での記録・照会での置き換えをどう並べても、
 *     selectDeviceCheckIns が残す記録は、その記録で来場にした人のうち、今の来場がその
 *     記録によるものである人だけを持つ。だれも残らない記録は消し、記録の順は保つ。
 * 法則が破れると、受付の一覧の来場が画面とずれる、別の招待の同じ id の同伴者まで
 * 来場になる、トーストの「取り消す」がほかの端末や新しい記録の来場を消す、といった
 * ことが起きる。
 *
 * 履歴は、招待 a・b（名簿にある）と c（照会で初めて届く）の同伴者数と、操作 14 件まで。
 * 操作は、この端末での記録、他の端末での記録、取り消し、照会（名前が変わることがある）。
 * 同伴者の id は招待をまたいで同じ（x1・x2）で、名簿に無い x3 も指定される。記録の時刻は
 * 操作の順に増える。モデルは名簿を法則の文から組み、人ごとに今の来場を作った記録を
 * 持って C3 の期待値を出す（本番は時刻を突き合わせる）。Driver は受付の画面と同じく、
 * 記録の前に未来場だった人だけを記録に入れ、各操作のあとに名簿と
 * selectDeviceCheckIns の戻り値を観測する。
 *
 * 限界：記録の時刻は操作ごとに増えるものに限る。同じ時刻に同じ人を記録し直すと、
 * 本番は時刻で突き合わせるので古い記録と区別できない。id は crypto.randomUUID の形で、
 * 招待の中で同伴者 id は重ならない。
 */
import { isDeepStrictEqual } from "node:util";
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type {
  ConstructedHistory,
  Observation,
  Verdict,
} from "@tanstack/oracles";
import fc from "fast-check";
import type { ReceptionRosterItem } from "../../src/lib/queries/invitations";
import {
  applyCheckIn,
  type CheckInTarget,
  type DeviceCheckIn,
  selectDeviceCheckIns,
  upsertRosterItem,
} from "../../src/lib/reception";

// ============================================================
// 履歴の文法
// ============================================================

type Inv = "a" | "b" | "c";
type Target = { type: "guest" } | { type: "companion"; id: string };
type Action =
  | { type: "device" | "other" | "undo"; inv: Inv; targets: Target[] }
  | { type: "lookup"; inv: Inv; rename: boolean };
type CheckInHistory = {
  companions: { a: number; b: number; c: number };
  actions: Action[];
};

const INVS: ReadonlyArray<Inv> = ["a", "b", "c"];
const invArb = fc.oneof(
  { arbitrary: fc.constant<Inv>("a"), weight: 3 },
  { arbitrary: fc.constant<Inv>("b"), weight: 1 },
  { arbitrary: fc.constant<Inv>("c"), weight: 1 },
);
const targetArb: fc.Arbitrary<Target> = fc.oneof(
  { arbitrary: fc.record({ type: fc.constant<"guest">("guest") }), weight: 2 },
  {
    arbitrary: fc.record({
      type: fc.constant<"companion">("companion"),
      id: fc.constantFrom("x1", "x2"),
    }),
    weight: 3,
  },
  {
    arbitrary: fc.record({
      type: fc.constant<"companion">("companion"),
      id: fc.constant("x3"),
    }),
    weight: 1,
  },
);
const actionArb: fc.Arbitrary<Action> = fc.oneof(
  {
    arbitrary: fc.record({
      type: fc.constantFrom<"device" | "other" | "undo">(
        "device",
        "other",
        "undo",
      ),
      inv: invArb,
      targets: fc.array(targetArb, { minLength: 1, maxLength: 3 }),
    }),
    weight: 4,
  },
  {
    arbitrary: fc.record({
      type: fc.constant<"lookup">("lookup"),
      inv: invArb,
      rename: fc.boolean(),
    }),
    weight: 1,
  },
);
const historyArb: fc.Arbitrary<CheckInHistory> = fc.record({
  companions: fc.record({
    a: fc.integer({ min: 0, max: 2 }),
    b: fc.integer({ min: 0, max: 2 }),
    c: fc.integer({ min: 0, max: 2 }),
  }),
  actions: fc.array(actionArb, { maxLength: 14 }),
});

/** i 番目の操作の時刻（操作の順に増える） */
const timeOf = (i: number) => 100 + 10 * i;
const COMPANION_IDS = ["x1", "x2"];

/** 招待の初めの姿（来場なし）。モデルと driver が同じデータから始める */
function initialItem(history: CheckInHistory, inv: Inv): ReceptionRosterItem {
  return {
    id: inv,
    guestName: `${inv} 本人`,
    inviterDisplayName: "佐藤",
    status: "accepted",
    invalidated: false,
    checkedIn: false,
    checkedInAt: null,
    afterPartyAttendance: null,
    paymentMethod: null,
    paidAmount: 0,
    receipts: [],
    companions: COMPANION_IDS.slice(0, history.companions[inv]).map((id) => ({
      id,
      name: `${inv} ${id}`,
      checkedIn: false,
      checkedInAt: null,
      afterPartyAttending: false,
    })),
  };
}

// ============================================================
// モデル
// ============================================================

type PersonState = { at: number | null; by: string | null };
type ModelInvitation = {
  base: ReceptionRosterItem;
  guestName: string;
  /** 人のキー（guest か同伴者 id）ごとの来場。at が null なら未来場 */
  persons: Map<string, PersonState>;
};
type ModelRecord = {
  id: string;
  inv: Inv;
  at: number;
  persons: { key: string; target: Target; name: string }[];
};
type StepExpectation = {
  roster: ReceptionRosterItem[];
  /** applyCheckIn の操作で、指定していない招待（同じ参照のまま返すもの） */
  untouched: Inv[] | null;
  device: DeviceCheckIn[];
};

const keyOf = (target: Target) =>
  target.type === "guest" ? "guest" : target.id;

function itemOf(model: ModelInvitation): ReceptionRosterItem {
  const guest = model.persons.get("guest") as PersonState;
  return {
    ...model.base,
    guestName: model.guestName,
    checkedIn: guest.at !== null,
    checkedInAt: guest.at,
    companions: model.base.companions.map((c) => {
      const state = model.persons.get(c.id) as PersonState;
      return { ...c, checkedIn: state.at !== null, checkedInAt: state.at };
    }),
  };
}

function model(history: CheckInHistory): StepExpectation[] {
  const invitations = new Map<Inv, ModelInvitation>(
    INVS.map((inv) => {
      const base = initialItem(history, inv);
      const persons = new Map<string, PersonState>([
        ["guest", { at: null, by: null }],
        ...base.companions.map((c): [string, PersonState] => [
          c.id,
          { at: null, by: null },
        ]),
      ]);
      return [inv, { base, guestName: base.guestName ?? "", persons }];
    }),
  );
  /** 名簿の招待の順（c は照会で末尾に入る） */
  const order: Inv[] = ["a", "b"];
  const records: ModelRecord[] = [];
  const steps: StepExpectation[] = [];

  const snapshot = (untouched: Inv[] | null): StepExpectation => ({
    roster: order.map((inv) => itemOf(invitations.get(inv) as ModelInvitation)),
    untouched,
    // C3: 今の来場がその記録によるものである人だけ。だれも残らない記録は消す
    device: records.flatMap((record) => {
      const invitation = invitations.get(record.inv) as ModelInvitation;
      const persons = record.persons.filter(
        (p) => invitation.persons.get(p.key)?.by === record.id,
      );
      return persons.length === 0
        ? []
        : [
            {
              id: record.id,
              invitationId: record.inv,
              at: record.at,
              persons: persons.map(({ target, name }) => ({ target, name })),
            },
          ];
    }),
  });

  steps.push(snapshot(null));
  history.actions.forEach((action, i) => {
    const invitation = invitations.get(action.inv) as ModelInvitation;
    const inRoster = order.includes(action.inv);
    if (action.type === "lookup") {
      // C2: 照会で得た招待は、あれば置き換え、無ければ末尾に足す
      if (action.rename) invitation.guestName = `${action.inv} 改名`;
      if (!inRoster) order.push(action.inv);
      steps.push(snapshot(null));
      return;
    }
    // C1: 名簿に無い招待・同伴者は何も変わらない
    const known = inRoster
      ? action.targets.filter((t) => invitation.persons.has(keyOf(t)))
      : [];
    const at = timeOf(i);
    if (action.type === "undo") {
      for (const t of known)
        invitation.persons.set(keyOf(t), { at: null, by: null });
    } else {
      // 受付の画面は、記録の前に未来場だった人だけを来場にする
      const fresh: { key: string; target: Target }[] = [];
      for (const t of known) {
        const key = keyOf(t);
        if (fresh.some((f) => f.key === key)) continue;
        if ((invitation.persons.get(key) as PersonState).at === null)
          fresh.push({ key, target: t });
      }
      const by = action.type === "device" ? `r${i}` : "other";
      for (const f of fresh) invitation.persons.set(f.key, { at, by });
      if (action.type === "device" && fresh.length > 0)
        records.push({
          id: by,
          inv: action.inv,
          at,
          persons: fresh.map(({ key, target }) => ({
            key,
            target,
            name:
              key === "guest" ? invitation.guestName : `${action.inv} ${key}`,
          })),
        });
    }
    steps.push(snapshot(order.filter((inv) => inv !== action.inv)));
  });
  return steps;
}

// ============================================================
// Driver（受付の画面の役）
// ============================================================

function driver(
  history: CheckInHistory,
  observe: (checkpoint: string, value: unknown) => void,
): void {
  const server = new Map<Inv, ReceptionRosterItem>(
    INVS.map((inv) => [inv, initialItem(history, inv)]),
  );
  let roster: ReceptionRosterItem[] = [
    server.get("a") as ReceptionRosterItem,
    server.get("b") as ReceptionRosterItem,
  ];
  const records: DeviceCheckIn[] = [];
  const record = (i: number, before: ReceptionRosterItem[] | null) => {
    observe(`roster#${i}`, roster);
    if (before)
      observe(
        `same#${i}`,
        roster.filter((item, k) => item === before[k]).map((item) => item.id),
      );
    observe(`device#${i}`, selectDeviceCheckIns(records, roster));
  };
  try {
    record(0, null);
    history.actions.forEach((action, i) => {
      if (action.type === "lookup") {
        const current = roster.find((item) => item.id === action.inv);
        const next: ReceptionRosterItem = {
          ...(current ?? (server.get(action.inv) as ReceptionRosterItem)),
          ...(action.rename ? { guestName: `${action.inv} 改名` } : {}),
        };
        roster = upsertRosterItem(roster, next);
        record(i + 1, null);
        return;
      }
      const before = roster;
      const at = timeOf(i);
      if (action.type === "undo") {
        roster = applyCheckIn(roster, action.inv, action.targets, false, null);
      } else {
        // 受付の画面は、来場済みの人を記録し直さない。名簿に無い人はそのまま渡す
        const item = roster.find((x) => x.id === action.inv);
        const fresh: CheckInTarget[] = [];
        const names: string[] = [];
        const unknown: CheckInTarget[] = [];
        for (const t of action.targets) {
          const state = !item
            ? undefined
            : t.type === "guest"
              ? item
              : item.companions.find((c) => c.id === t.id);
          if (!item || !state) {
            unknown.push(t);
            continue;
          }
          if (state.checkedIn) continue;
          if (fresh.some((f) => keyOf(f) === keyOf(t))) continue;
          fresh.push(t);
          names.push(
            t.type === "guest"
              ? (item.guestName ?? "")
              : (state as { name: string }).name,
          );
        }
        roster = applyCheckIn(
          roster,
          action.inv,
          [...fresh, ...unknown],
          true,
          at,
        );
        if (action.type === "device" && fresh.length > 0)
          records.push({
            id: `r${i}`,
            invitationId: action.inv,
            at,
            persons: fresh.map((target, k) => ({ target, name: names[k] })),
          });
      }
      record(i + 1, before);
    });
  } catch (error) {
    observe("error", error instanceof Error ? error.message : String(error));
  }
}

// ============================================================
// Check
// ============================================================

const valueAt = (
  observations: ReadonlyArray<Observation>,
  checkpoint: string,
) => observations.find((o) => o.checkpoint === checkpoint)?.value;

function eachStep(
  history: CheckInHistory,
  expected: ReadonlyArray<StepExpectation>,
  observations: ReadonlyArray<Observation>,
  law: string,
  compare: (i: number, action: Action | undefined) => Verdict | undefined,
): Verdict {
  const error = valueAt(observations, "error");
  if (error !== undefined)
    return violation(
      "error",
      `本番が例外を投げた: ${JSON.stringify(error)}`,
      law,
    );
  for (let i = 0; i < expected.length; i++) {
    const verdict = compare(i, i > 0 ? history.actions[i - 1] : undefined);
    if (verdict) return verdict;
  }
  return pass;
}

// ============================================================
// Reach
// ============================================================

const STATES = {
  sameCompanionId: "別の招待の同じ id の同伴者は変わらない",
  unknownTarget: "名簿に無い同伴者や招待を指定する",
  undoIgnoresAt: "来場済みの人を取り消す",
  lookupAppend: "照会で名簿に無い招待を末尾に足す",
  lookupReplace: "照会で名簿にある招待の名前が変わる",
  redo: "記録・取り消し・別の記録で記録し直し",
  otherDevice: "この端末の記録の人を、取り消したあと他の端末が記録する",
  partialRecord: "記録の一部の人だけが残る",
  recordGone: "記録のだれも残らない",
} as const;
type StateName = (typeof STATES)[keyof typeof STATES];
const ALL_STATES = Object.values(STATES) as StateName[];

function reached(
  history: CheckInHistory,
  _trace: ReadonlyArray<Observation>,
  expected: ReadonlyArray<StepExpectation>,
): Iterable<string> {
  const states = new Set<StateName>();
  const recorded = new Map<string, number>();
  history.actions.forEach((action, i) => {
    const before = expected[i];
    if (action.type === "lookup") {
      const present = before.roster.some((item) => item.id === action.inv);
      if (!present) states.add(STATES.lookupAppend);
      else if (action.rename) states.add(STATES.lookupReplace);
      return;
    }
    const item = before.roster.find((x) => x.id === action.inv);
    const knownIds = new Set(item?.companions.map((c) => c.id) ?? []);
    if (
      !item ||
      action.targets.some((t) => t.type === "companion" && !knownIds.has(t.id))
    )
      states.add(STATES.unknownTarget);
    if (
      item &&
      action.targets.some(
        (t) =>
          t.type === "companion" &&
          knownIds.has(t.id) &&
          before.roster.some(
            (other) =>
              other.id !== item.id &&
              other.companions.some((c) => c.id === t.id),
          ),
      )
    )
      states.add(STATES.sameCompanionId);
    if (action.type === "undo" && item) {
      for (const t of action.targets) {
        const state =
          t.type === "guest"
            ? item
            : item.companions.find((c) => c.id === t.id);
        if (state?.checkedIn) {
          states.add(STATES.undoIgnoresAt);
          recorded.set(`${item.id}:${keyOf(t)}`, -1);
        }
      }
    }
    if (action.type !== "undo" && item)
      for (const t of action.targets) {
        const key = `${item.id}:${keyOf(t)}`;
        const state =
          t.type === "guest"
            ? item
            : item.companions.find((c) => c.id === t.id);
        if (state && !state.checkedIn) {
          if (recorded.get(key) === -1)
            states.add(
              action.type === "device" ? STATES.redo : STATES.otherDevice,
            );
          recorded.set(key, i);
        }
      }
  });
  const last = expected[expected.length - 1];
  for (const record of last.device) {
    const full = expected.find((s) => s.device.some((d) => d.id === record.id));
    const first = full?.device.find((d) => d.id === record.id);
    if (first && record.persons.length < first.persons.length)
      states.add(STATES.partialRecord);
  }
  const everMade = new Set(expected.flatMap((s) => s.device.map((d) => d.id)));
  for (const id of everMade)
    if (!last.device.some((d) => d.id === id)) states.add(STATES.recordGone);
  return states;
}

// ============================================================
// 状態に入る構成済み履歴
// ============================================================

const guest: Target = { type: "guest" };
const x1: Target = { type: "companion", id: "x1" };
const x2: Target = { type: "companion", id: "x2" };
const two = { a: 2, b: 2, c: 1 };
const built = (actions: Action[]) => (): CheckInHistory => ({
  companions: two,
  actions,
});

const CONSTRUCTED: Record<StateName, ConstructedHistory<CheckInHistory>> = {
  [STATES.sameCompanionId]: {
    name: "a の x1 を記録しても b の x1 は変わらない",
    enters: [STATES.sameCompanionId],
    build: built([{ type: "device", inv: "a", targets: [x1] }]),
  },
  [STATES.unknownTarget]: {
    name: "名簿に無い x3 と c を指定する",
    enters: [STATES.unknownTarget],
    build: built([
      { type: "device", inv: "a", targets: [{ type: "companion", id: "x3" }] },
      { type: "other", inv: "c", targets: [guest] },
    ]),
  },
  [STATES.undoIgnoresAt]: {
    name: "記録した本人と x2 を取り消す",
    enters: [STATES.undoIgnoresAt],
    build: built([
      { type: "device", inv: "a", targets: [guest, x2] },
      { type: "undo", inv: "a", targets: [guest, x2] },
    ]),
  },
  [STATES.lookupAppend]: {
    name: "照会で c を名簿に足して記録する",
    enters: [STATES.lookupAppend],
    build: built([
      { type: "lookup", inv: "c", rename: false },
      { type: "device", inv: "c", targets: [guest, x1] },
    ]),
  },
  [STATES.lookupReplace]: {
    name: "記録したあと照会で a の名前が変わる",
    enters: [STATES.lookupReplace],
    build: built([
      { type: "device", inv: "a", targets: [guest] },
      { type: "lookup", inv: "a", rename: true },
    ]),
  },
  [STATES.redo]: {
    name: "r0 の本人を取り消して r2 で記録し直す",
    enters: [STATES.redo, STATES.partialRecord],
    build: built([
      { type: "device", inv: "a", targets: [guest, x1] },
      { type: "undo", inv: "a", targets: [guest] },
      { type: "device", inv: "a", targets: [guest] },
    ]),
  },
  [STATES.otherDevice]: {
    name: "r0 の x1 を取り消して他の端末が記録する",
    enters: [STATES.otherDevice],
    build: built([
      { type: "device", inv: "a", targets: [x1, x2] },
      { type: "undo", inv: "a", targets: [x1] },
      { type: "other", inv: "a", targets: [x1] },
    ]),
  },
  [STATES.partialRecord]: {
    name: "r0 の x2 だけを取り消す",
    enters: [STATES.partialRecord],
    build: built([
      { type: "device", inv: "a", targets: [guest, x2] },
      { type: "undo", inv: "a", targets: [x2] },
    ]),
  },
  [STATES.recordGone]: {
    name: "r0 の全員を取り消す",
    enters: [STATES.recordGone],
    build: built([
      { type: "device", inv: "b", targets: [guest] },
      { type: "device", inv: "a", targets: [x1] },
      { type: "undo", inv: "b", targets: [guest] },
    ]),
  },
};

function histories(states: ReadonlyArray<StateName>) {
  return {
    arbitrary: historyArb,
    states,
    measured: ALL_STATES.filter((state) => !states.includes(state)),
    runs: 100,
    fixedSeeds: [20261205],
    constructed: states.map((state) => CONSTRUCTED[state]),
  };
}

/** 最後に記録した checkpoint（prefix で始まるもの）の値を書き換えた trace */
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
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: reception.ts のコメントを根拠に法則 C1〜C3 を採用";
const LIMITS =
  "記録の時刻は操作ごとに増えるものに限る（同じ時刻の記録し直しは区別できない）。id は crypto.randomUUID の形で、招待の中で同伴者 id は重ならない。招待 3 つ、同伴者 2 人、操作 14 件まで";

const shared = { model, reached, driver };

// ============================================================
// 法則
// ============================================================

oracleProperty({
  ...shared,
  id: "reception-checkin-C1-apply",
  law: {
    statement:
      "applyCheckIn は指定した招待の指定した人だけを、記録なら来場済みとその時刻に、取り消しなら未来場・時刻なしにし、ほかの人とほかの招待は変えず、ほかの招待は同じ参照のまま返す",
    authority: `src/lib/reception.ts applyCheckIn の JSDoc「来場の記録・取り消しの結果を一覧へ反映する。at は記録した時刻（取り消しは無視）」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/reception.ts#applyCheckIn"],
  histories: histories([
    STATES.sameCompanionId,
    STATES.unknownTarget,
    STATES.undoIgnoresAt,
  ]),
  check: (history, observations, expected) =>
    eachStep(history, expected, observations, "C1", (i, action) => {
      if (!action || action.type === "lookup") return undefined;
      const untouched = expected[i].untouched ?? [];
      const same = (valueAt(observations, `same#${i}`) as string[]) ?? [];
      return (
        differs(
          `same#${i}`,
          "C1",
          untouched.every((id) => same.includes(id)),
          true,
        ) ??
        differs(
          `roster#${i}`,
          "C1",
          valueAt(observations, `roster#${i}`),
          expected[i].roster,
        )
      );
    }),
  calibrations: [
    {
      name: "a の x1 を記録すると b の x1 も来場にする",
      law: "C1",
      history: { constructed: CONSTRUCTED[STATES.sameCompanionId].name },
      corrupt: (trace) =>
        corruptLast(trace, "roster#", (v) =>
          (v as ReceptionRosterItem[]).map((item) => ({
            ...item,
            companions: item.companions.map((c) =>
              c.id === "x1" ? { ...c, checkedIn: true, checkedInAt: 100 } : c,
            ),
          })),
        ),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "reception-checkin-C2-upsert",
  law: {
    statement:
      "upsertRosterItem は、同じ id の招待があればその位置で置き換え、無ければ末尾に足し、ほかの招待は変えない",
    authority: `src/lib/reception.ts upsertRosterItem の JSDoc「照会で得た招待を一覧に入れる（ページを開いた後に回答した人も記録できるように）」と単体テスト「一覧に無い招待は末尾に足し、ある招待は置き換える」（src/lib/reception.test.ts @ ca7ffd9。この PR で削除）。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/reception.ts#upsertRosterItem"],
  histories: histories([STATES.lookupAppend, STATES.lookupReplace]),
  check: (history, observations, expected) =>
    eachStep(history, expected, observations, "C2", (i, action) =>
      action?.type === "lookup"
        ? differs(
            `roster#${i}`,
            "C2",
            valueAt(observations, `roster#${i}`),
            expected[i].roster,
          )
        : undefined,
    ),
  calibrations: [
    {
      name: "照会した c を先頭に足す",
      law: "C2",
      history: { constructed: CONSTRUCTED[STATES.lookupAppend].name },
      corrupt: (trace) => {
        const first = trace.find((o) => o.checkpoint === "roster#1");
        if (!first) return undefined;
        const roster = first.value as ReceptionRosterItem[];
        const moved = [roster[roster.length - 1], ...roster.slice(0, -1)];
        return trace.map((o) => (o === first ? { ...o, value: moved } : o));
      },
    },
  ],
});

oracleProperty({
  ...shared,
  id: "reception-checkin-C3-device",
  law: {
    statement:
      "記録・取り消し・記録し直し・他の端末での記録・照会での置き換えをどう並べても、selectDeviceCheckIns が残す記録は、その記録で来場にした人のうち今の来場がその記録によるものである人だけを持ち、だれも残らない記録は消し、記録の順は保つ",
    authority: `src/lib/reception.ts selectDeviceCheckIns の JSDoc「一覧で今も「その時刻に来場済み」の人だけを残し、誰も残らない記録は外す。どこで取り消しても（グループ表示・後追い・トースト）、取り消したあと別の時刻で記録し直しても、古い記録から新しい来場を消さない」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/reception.ts#selectDeviceCheckIns"],
  histories: histories([
    STATES.redo,
    STATES.otherDevice,
    STATES.partialRecord,
    STATES.recordGone,
  ]),
  check: (history, observations, expected) =>
    eachStep(history, expected, observations, "C3", (i) => {
      const observed = valueAt(observations, `device#${i}`);
      return isDeepStrictEqual(observed, expected[i].device)
        ? undefined
        : differs(`device#${i}`, "C3", observed, expected[i].device);
    }),
  calibrations: [
    {
      name: "記録し直した本人を古い記録に残す",
      law: "C3",
      history: { constructed: CONSTRUCTED[STATES.redo].name },
      corrupt: (trace) =>
        corruptLast(trace, "device#", (v) => {
          const records = v as DeviceCheckIn[];
          return records.map((r) =>
            r.id === "r0"
              ? {
                  ...r,
                  persons: [
                    { target: { type: "guest" }, name: "a 本人" },
                    ...r.persons,
                  ],
                }
              : r,
          );
        }),
    },
  ],
});
