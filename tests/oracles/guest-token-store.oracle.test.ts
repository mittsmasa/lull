/*
 * この oracle は、端末に覚えた招待状の token（localStorage の "lull-guest-token"）を
 * forgetGuestToken が同じ token のときだけ消し、そのたびに購読者へ知らせ、getGuestToken が
 * 保存値を読み返すことを、guest-token-store.tsx のコメントどおりに保証する。見るのは、
 * forget のあとの保存値、各購読者が呼ばれた回数、getGuestToken の戻り値。対象は
 * forgetGuestToken・getGuestToken・subscribeGuestToken。
 *
 * ```ts
 * forgetGuestToken("A") // 保存値 "A" → null。購読者は 1 回ずつ呼ばれる
 * forgetGuestToken("A") // 保存値 "B" → "B" のまま。それでも購読者は 1 回ずつ呼ばれる
 * forgetGuestToken("A") // Storage が投げる → 例外を出さず、購読者は呼ばれる
 * getGuestToken() // → 保存値。window が無いか Storage が投げるなら null
 * ```
 *
 * 間違えやすいのは、消さなかったとき。古い token への応答で forget が来たとき、保存値は
 * 別の token に変わっているので消してはいけない。ただしトップはまだ古い token の結果を
 * 待っているので、知らせないと券が読み込み中のまま止まる。消すかどうかと、知らせるかどうかは
 * 別の判断で、知らせるのはいつも。
 *
 * 動く部品は 3 つ。「保存値」（localStorage の値）、「購読者」（subscribe して、まだ
 * 外していない listener）、「故障」（getItem・removeItem が投げる、window が無い）。
 *
 * 法則は 3 つ。
 * F1：forgetGuestToken(t) が保存値を消すのは、保存値を読めて、それが t と同じときだけ。
 *     ほかのときは保存値をそのまま残す。
 * F2：forgetGuestToken を呼ぶたびに、購読中の listener はちょうど 1 回ずつ呼ばれ、外した
 *     listener は呼ばれない。消さなかったときも、Storage が投げたときも同じ。
 * F3：forgetGuestToken は Storage が投げても例外を出さない。getGuestToken は保存値を返し、
 *     window が無いか getItem が投げるなら null を返す。
 * 法則が破れると、あとから開いた別の招待状がトップから消えるか、トップの券が読み込み中の
 * まま止まるか、Storage の使えない端末でトップが落ちる。
 *
 * 履歴は、初めの保存値と、手順の列。手順は保存（SaveGuestToken や別タブが書く値）、
 * forget、購読、k 番目の購読を外す、故障を変える、window を出し入れする。token は
 * 空文字・2 つの決まった値・任意の文字列から選び、同じ値がよく重なるようにする。モデルは
 * 保存値・購読者・故障を持ち、手順ごとに法則の文で次の状態と観測を出す。Driver は
 * globalThis の localStorage と window を偽物に差し替え、手順を順に実行し、終わりに
 * 購読を外して元に戻す。
 *
 * 限界：setItem は投げない（書く側は SaveGuestToken で、この oracle の対象ではない）。
 * 同じ関数を二度購読したときの数え方は決めていないので、購読者は毎回新しい関数にする。
 * listener が投げたときの扱いは試さない。
 */
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { ConstructedHistory, Observation } from "@tanstack/oracles";
import fc from "fast-check";
import {
  forgetGuestToken,
  getGuestToken,
  subscribeGuestToken,
} from "../../src/components/guest-token-store";

// ============================================================
// 履歴の文法
// ============================================================

/** 端末に token が残る場所。配布済みの端末がこの名前で持っているので変えられない */
const STORAGE_KEY = "lull-guest-token";

type Action =
  | { do: "save"; value: string }
  | { do: "forget"; token: string }
  | { do: "subscribe" }
  /** k 番目に購読した listener を外す。まだ無ければ何もしない */
  | { do: "unsubscribe"; k: number }
  | { do: "fault"; getThrows: boolean; removeThrows: boolean }
  | { do: "window"; present: boolean };
type StoreHistory = { initial: string | null; actions: Action[] };

/**
 * どんな JS の文字列も出す。全コードポイントに、対になっていないサロゲートを少し混ぜる
 * （fc.string() の既定は ASCII だけで、日本語の名前を受け取り直せない）
 */
const anyString = fc.string({
  unit: fc.oneof(
    {
      arbitrary: fc.string({ unit: "binary", minLength: 1, maxLength: 1 }),
      weight: 9,
    },
    { arbitrary: fc.constantFrom("\ud800", "\udfff"), weight: 1 },
  ),
});
const tokenArb = fc.oneof(
  { arbitrary: fc.constantFrom("", "tok-a", "tok-b"), weight: 4 },
  { arbitrary: anyString, weight: 1 },
);
const actionArb: fc.Arbitrary<Action> = fc.oneof(
  {
    arbitrary: fc.record({ do: fc.constant("save" as const), value: tokenArb }),
    weight: 2,
  },
  {
    arbitrary: fc.record({
      do: fc.constant("forget" as const),
      token: tokenArb,
    }),
    weight: 4,
  },
  {
    arbitrary: fc.record({ do: fc.constant("subscribe" as const) }),
    weight: 2,
  },
  {
    arbitrary: fc.record({
      do: fc.constant("unsubscribe" as const),
      k: fc.nat({ max: 4 }),
    }),
    weight: 1,
  },
  {
    arbitrary: fc.record({
      do: fc.constant("fault" as const),
      getThrows: fc.boolean(),
      removeThrows: fc.boolean(),
    }),
    weight: 1,
  },
  {
    arbitrary: fc.record({
      do: fc.constant("window" as const),
      present: fc.boolean(),
    }),
    weight: 1,
  },
);
const historyArb: fc.Arbitrary<StoreHistory> = fc.record({
  initial: fc.option(tokenArb, { nil: null }),
  actions: fc.array(actionArb, { maxLength: 12 }),
});

// ============================================================
// モデル
// ============================================================

/** 手順ごとの観測。forget の手順だけが forget 欄を持つ */
type StepExpectation = {
  get: string | null;
  forget: { stored: string | null; notified: number[]; threw: false } | null;
};

function model(history: StoreHistory): StepExpectation[] {
  let stored = history.initial;
  let getThrows = false;
  let removeThrows = false;
  let windowPresent = true;
  /** 購読した順の listener が、いま購読中か */
  const active: boolean[] = [];
  return history.actions.map((action) => {
    let forget: StepExpectation["forget"] = null;
    switch (action.do) {
      case "save":
        stored = action.value;
        break;
      case "forget":
        // F1: 保存値を読めて、t と同じときだけ消す（removeItem が投げれば消えない）
        if (!getThrows && !removeThrows && stored === action.token)
          stored = null;
        // F2: 購読中の listener はちょうど 1 回、外した listener は 0 回
        // F3: 例外は出さない
        forget = {
          stored,
          notified: active.map((on) => (on ? 1 : 0)),
          threw: false,
        };
        break;
      case "subscribe":
        active.push(true);
        break;
      case "unsubscribe":
        if (action.k < active.length) active[action.k] = false;
        break;
      case "fault":
        getThrows = action.getThrows;
        removeThrows = action.removeThrows;
        break;
      case "window":
        windowPresent = action.present;
        break;
    }
    // F3: window が無いか getItem が投げるなら null、ほかは保存値
    return { get: windowPresent && !getThrows ? stored : null, forget };
  });
}

// ============================================================
// Driver
// ============================================================

function driver(
  history: StoreHistory,
  observe: (checkpoint: string, value: unknown) => void,
): void {
  const g = globalThis as Record<string, unknown>;
  const saved = {
    localStorage: Object.getOwnPropertyDescriptor(globalThis, "localStorage"),
    window: Object.getOwnPropertyDescriptor(globalThis, "window"),
  };
  const values = new Map<string, string>();
  if (history.initial !== null) values.set(STORAGE_KEY, history.initial);
  const fault = { getThrows: false, removeThrows: false };
  const storage = {
    getItem: (key: string) => {
      if (fault.getThrows) throw new DOMException("denied", "SecurityError");
      return values.get(key) ?? null;
    },
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      if (fault.removeThrows) throw new DOMException("denied", "SecurityError");
      values.delete(key);
    },
  };
  const counts: number[] = [];
  const unsubscribes: Array<() => void> = [];
  const setWindow = (present: boolean) => {
    if (present)
      Object.defineProperty(globalThis, "window", {
        value: globalThis,
        configurable: true,
        writable: true,
      });
    else delete g.window;
  };
  try {
    Object.defineProperty(globalThis, "localStorage", {
      value: storage,
      configurable: true,
      writable: true,
    });
    setWindow(true);
    history.actions.forEach((action, step) => {
      switch (action.do) {
        case "save":
          values.set(STORAGE_KEY, action.value);
          break;
        case "forget": {
          const before = [...counts];
          let threw: unknown = false;
          try {
            forgetGuestToken(action.token);
          } catch (error) {
            threw = String(error);
          }
          observe(`forget ${step}`, {
            stored: values.get(STORAGE_KEY) ?? null,
            notified: counts.map((n, i) => n - (before[i] ?? 0)),
            threw,
          });
          break;
        }
        case "subscribe": {
          const id = counts.length;
          counts.push(0);
          unsubscribes.push(
            subscribeGuestToken(() => {
              counts[id] += 1;
            }),
          );
          break;
        }
        case "unsubscribe":
          unsubscribes[action.k]?.();
          break;
        case "fault":
          fault.getThrows = action.getThrows;
          fault.removeThrows = action.removeThrows;
          break;
        case "window":
          setWindow(action.present);
          break;
      }
      let got: unknown;
      try {
        got = getGuestToken();
      } catch (error) {
        got = { threw: String(error) };
      }
      observe(`get ${step}`, got);
    });
  } finally {
    // 購読は module の Set に残るので、次の履歴へ持ち越さない
    for (const unsubscribe of unsubscribes) unsubscribe();
    for (const [name, descriptor] of Object.entries(saved)) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete g[name];
    }
  }
}

// ============================================================
// Check
// ============================================================

const valueAt = (
  observations: ReadonlyArray<Observation>,
  checkpoint: string,
) => observations.find((o) => o.checkpoint === checkpoint)?.value;

type ForgetObservation = { stored: unknown; notified: unknown; threw: unknown };

/** forget の手順ごとに、法則が見る欄だけを比べる */
function checkForgets(
  observations: ReadonlyArray<Observation>,
  expected: StepExpectation[],
  law: string,
  field: keyof ForgetObservation,
) {
  for (const [step, e] of expected.entries()) {
    if (!e.forget) continue;
    const seen = valueAt(observations, `forget ${step}`) as
      | ForgetObservation
      | undefined;
    const verdict = differs(
      `forget ${step}`,
      law,
      seen?.[field],
      e.forget[field],
    );
    if (verdict) return verdict;
  }
  return undefined;
}

const replacedAt = (
  trace: ReadonlyArray<Observation>,
  checkpoint: string,
  change: (value: unknown) => unknown,
) =>
  trace.map((o) =>
    o.checkpoint === checkpoint ? { ...o, value: change(o.value) } : o,
  );

/** 最初の forget の観測を差し替える（calibration 用） */
const firstForget = (
  trace: ReadonlyArray<Observation>,
  change: (value: ForgetObservation) => ForgetObservation,
) => {
  const at = trace.find((o) => o.checkpoint.startsWith("forget "));
  return at
    ? replacedAt(trace, at.checkpoint, (v) => change(v as ForgetObservation))
    : trace;
};

// ============================================================
// Reach
// ============================================================

const STATES = {
  removed: "同じ token を消す",
  kept: "別の token は残す",
  notifiedKept: "消さなかった forget を購読者に知らせる",
  unsubscribed: "外した購読者がいる forget",
  getThrows: "getItem が投げる",
  removeThrows: "removeItem が投げる",
  noWindow: "window が無い",
} as const;
type StateName = (typeof STATES)[keyof typeof STATES];
const ALL_STATES = Object.values(STATES) as StateName[];

function reached(history: StoreHistory): Iterable<string> {
  const states = new Set<StateName>();
  let stored = history.initial;
  let getThrows = false;
  let removeThrows = false;
  const active: boolean[] = [];
  for (const action of history.actions) {
    switch (action.do) {
      case "save":
        stored = action.value;
        break;
      case "forget": {
        const match = stored === action.token;
        if (getThrows) states.add(STATES.getThrows);
        else if (match && removeThrows) states.add(STATES.removeThrows);
        else if (match) {
          states.add(STATES.removed);
          stored = null;
        } else if (stored !== null) {
          states.add(STATES.kept);
          if (active.includes(true)) states.add(STATES.notifiedKept);
        }
        if (active.includes(false)) states.add(STATES.unsubscribed);
        break;
      }
      case "subscribe":
        active.push(true);
        break;
      case "unsubscribe":
        if (action.k < active.length) active[action.k] = false;
        break;
      case "fault":
        getThrows = action.getThrows;
        removeThrows = action.removeThrows;
        break;
      case "window":
        if (!action.present) states.add(STATES.noWindow);
        break;
    }
  }
  return states;
}

const CONSTRUCTED: Record<StateName, ConstructedHistory<StoreHistory>> = {
  [STATES.removed]: {
    name: "開いた招待状を忘れる",
    enters: [STATES.removed],
    build: (): StoreHistory => ({
      initial: "tok-a",
      actions: [{ do: "subscribe" }, { do: "forget", token: "tok-a" }],
    }),
  },
  [STATES.kept]: {
    name: "古い token への forget は、あとで開いた token を残す",
    enters: [STATES.kept],
    build: (): StoreHistory => ({
      initial: "tok-a",
      actions: [
        { do: "save", value: "tok-b" },
        { do: "forget", token: "tok-a" },
      ],
    }),
  },
  [STATES.notifiedKept]: {
    name: "消さなかった forget でも購読者は読み直す",
    enters: [STATES.notifiedKept],
    build: (): StoreHistory => ({
      initial: "tok-a",
      actions: [
        { do: "subscribe" },
        { do: "save", value: "tok-b" },
        { do: "forget", token: "tok-a" },
      ],
    }),
  },
  [STATES.unsubscribed]: {
    name: "外した購読者には知らせない",
    enters: [STATES.unsubscribed],
    build: (): StoreHistory => ({
      initial: "tok-a",
      actions: [
        { do: "subscribe" },
        { do: "subscribe" },
        { do: "unsubscribe", k: 0 },
        { do: "forget", token: "tok-a" },
      ],
    }),
  },
  [STATES.getThrows]: {
    name: "読めない Storage では消さずに知らせる",
    enters: [STATES.getThrows],
    build: (): StoreHistory => ({
      initial: "tok-a",
      actions: [
        { do: "subscribe" },
        { do: "fault", getThrows: true, removeThrows: false },
        { do: "forget", token: "tok-a" },
      ],
    }),
  },
  [STATES.removeThrows]: {
    name: "消せない Storage でも投げずに知らせる",
    enters: [STATES.removeThrows],
    build: (): StoreHistory => ({
      initial: "tok-a",
      actions: [
        { do: "subscribe" },
        { do: "fault", getThrows: false, removeThrows: true },
        { do: "forget", token: "tok-a" },
      ],
    }),
  },
  [STATES.noWindow]: {
    name: "サーバーでは token を読まない",
    enters: [STATES.noWindow],
    build: (): StoreHistory => ({
      initial: "tok-a",
      actions: [{ do: "window", present: false }],
    }),
  },
};

function histories(states: ReadonlyArray<StateName>) {
  return {
    arbitrary: historyArb,
    states,
    measured: ALL_STATES.filter((state) => !states.includes(state)),
    runs: 100,
    fixedSeeds: [20261218],
    constructed: states.map((state) => CONSTRUCTED[state]),
  };
}

const AUTHORITY_DECISION =
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-18: 法則 F1〜F3 を採用";
const SOURCE = "src/components/guest-token-store.tsx";
const LIMITS =
  "setItem は投げない。同じ関数を二度購読したときの数え方は決めていないので、購読者は毎回新しい関数にする。listener が投げたときの扱いは試さない。手順は 12 まで";

const shared = { model, reached, driver };

// ============================================================
// 法則
// ============================================================

oracleProperty({
  ...shared,
  id: "guest-token-store-F1-same-token",
  law: {
    statement:
      "forgetGuestToken(t) が保存値を消すのは、保存値を読めて、それが t と同じときだけ。ほかのときは保存値をそのまま残す",
    authority: `${SOURCE} forgetGuestToken の JSDoc「保存中の値が token と同じときだけ消す（古い token への応答で、あとから保存した別の token を消さないため）」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/components/guest-token-store.tsx#forgetGuestToken"],
  histories: histories([
    STATES.removed,
    STATES.kept,
    STATES.getThrows,
    STATES.removeThrows,
  ]),
  check: (_history, observations, expected) =>
    checkForgets(observations, expected, "F1", "stored") ?? pass,
  calibrations: [
    {
      name: "古い token への forget で、あとから開いた token を消す",
      law: "F1",
      history: { constructed: CONSTRUCTED[STATES.kept].name },
      corrupt: (trace) => firstForget(trace, (v) => ({ ...v, stored: null })),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "guest-token-store-F2-notify",
  law: {
    statement:
      "forgetGuestToken を呼ぶたびに、購読中の listener はちょうど 1 回ずつ呼ばれ、外した listener は呼ばれない。消さなかったときも、Storage が投げたときも同じ",
    authority: `${SOURCE} forgetGuestToken の JSDoc「消さなかったときも購読者には知らせ、いま保存されている token を読み直させる」、subscribeGuestToken の JSDoc「useSyncExternalStore 用。forgetGuestToken で変わったことを知らせる」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/components/guest-token-store.tsx#forgetGuestToken",
    "src/components/guest-token-store.tsx#subscribeGuestToken",
  ],
  histories: histories([
    STATES.notifiedKept,
    STATES.unsubscribed,
    STATES.getThrows,
    STATES.removeThrows,
  ]),
  check: (_history, observations, expected) =>
    checkForgets(observations, expected, "F2", "notified") ?? pass,
  calibrations: [
    {
      name: "消さなかった forget を知らせない",
      law: "F2",
      history: { constructed: CONSTRUCTED[STATES.notifiedKept].name },
      corrupt: (trace) => firstForget(trace, (v) => ({ ...v, notified: [0] })),
    },
    {
      name: "外した購読者にも知らせる",
      law: "F2",
      history: { constructed: CONSTRUCTED[STATES.unsubscribed].name },
      corrupt: (trace) =>
        firstForget(trace, (v) => ({ ...v, notified: [1, 1] })),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "guest-token-store-F3-no-throw",
  law: {
    statement:
      "forgetGuestToken は Storage が投げても例外を出さない。getGuestToken は保存値を返し、window が無いか getItem が投げるなら null を返す",
    authority: `${SOURCE} forgetGuestToken の「消せない環境でも、購読者には知らせる」、getGuestToken の try/catch と window の確認、SaveGuestToken の「保存できない環境ではトップの導線が出ないだけで済む」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/components/guest-token-store.tsx#forgetGuestToken",
    "src/components/guest-token-store.tsx#getGuestToken",
  ],
  histories: histories([
    STATES.removed,
    STATES.getThrows,
    STATES.removeThrows,
    STATES.noWindow,
  ]),
  check: (_history, observations, expected) => {
    for (const [step, e] of expected.entries()) {
      const verdict = differs(
        `get ${step}`,
        "F3",
        valueAt(observations, `get ${step}`),
        e.get,
      );
      if (verdict) return verdict;
    }
    return checkForgets(observations, expected, "F3", "threw") ?? pass;
  },
  calibrations: [
    {
      name: "消せない Storage で forget が投げる",
      law: "F3",
      history: { constructed: CONSTRUCTED[STATES.removeThrows].name },
      corrupt: (trace) =>
        firstForget(trace, (v) => ({ ...v, threw: "SecurityError: denied" })),
    },
    {
      name: "サーバーでも保存値を読む",
      law: "F3",
      history: { constructed: CONSTRUCTED[STATES.noWindow].name },
      corrupt: (trace) => replacedAt(trace, "get 0", () => "tok-a"),
    },
  ],
});
