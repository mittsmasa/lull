/*
 * この oracle は、取り消せる削除（createDeferredDeleter）が、トーストの出来事と送信の
 * 決着をどの順で受けても、deferred-delete.ts のコメントどおりに送り、行を隠すことを
 * 保証する。見るのは、送った id、state() と onChange に渡した値、出したトーストの
 * 文言、閉じたトースト。対象は createDeferredDeleter。
 *
 * ```ts
 * const deleter = createDeferredDeleter({ send, notify, dismiss, onChange })
 * deleter.schedule("x", "演目を削除しました") // → トーストを出し、x を隠す。まだ送らない
 * // トーストが閉じる → send("x") を 1 回。「取り消す」を押す → 送らず、隠すのもやめる
 * deleter.flush() // → 取り消し待ちをすぐ送り、そのトーストを dismiss で閉じる
 * deleter.state() // → { hiddenIds: 取り消し待ち・送信中・送信済み, settling }
 * ```
 *
 * 送る順と閉じる順は、flush の中では問わない（送った id と閉じたトーストは、並びを
 * 揃えてから比べる）。
 *
 * 間違えやすいのは、flush で閉じたトーストの「閉じた」通知があとから届く場面。sonner は
 * dismiss の次の描画で onDismiss を呼ぶので、flush で送った削除に「閉じた」がもう一度届く。
 * そこで送り直すと、同じ削除を 2 回送る。
 *
 * 動く部品は、行（x・y・z）ごとの状態（何もない・取り消し待ち・送信中・送信済み）と、
 * 行ごとに 1 つまでの開いているトースト。トーストは sonner の約束に合わせ、開いている
 * 間だけ「取り消す」か「閉じた」を 1 回起こす。
 *
 * 法則は 5 つ。
 * D1：予約した削除は、取り消されれば送らない。トーストが閉じたときか flush のときに
 *     1 回だけ送る。送信が失敗したあとに予約し直せば、その予約でまた 1 回送る。
 * D2：state().hiddenIds と onChange に最後に渡した hiddenIds は、取り消し待ち・送信中・
 *     送信に成功した id の集合と一致する（失敗した id は隠さない）。
 * D3：settling は、取り消し待ちか送信中の削除があるときに限り true（state() と onChange）。
 * D4：flush は、それまで取り消し待ちだった削除のトーストを閉じる（dismiss を呼ぶ）。
 * D5：予約すると、渡した文言のトーストを 1 つ出す。取り消し待ち・送信中・送信済みの id を
 *     もう一度予約しても、トーストを出さない。
 * 法則が破れると、取り消したはずの演目が消える、同じ削除が 2 回飛ぶ、失敗した行が
 * 一覧から消えたままになる、並べ替えが止まったままになる、といったことが起きる。
 *
 * 履歴は、予約・取り消す・閉じる・flush・描画（遅れた「閉じた」を届ける）・送信の決着
 * （成功・false・reject）を 14 件まで並べたもの。予約の一部は、トーストが出た直後
 * （notify の中）に閉じる。モデル（deferred-delete.oracle.model.ts）は法則の文から
 * 各操作のあとの期待値を出す。Driver は偽の notify・dismiss と、手で決着させる send で
 * 本番を動かし、決着のあとはマイクロタスクを流してから観測する。
 *
 * 限界：flush で閉じたトーストの「閉じた」は、同じ id の次の予約より前に届くとする
 * （Driver は、予約の直前にその id の遅れた通知を届ける）。sonner では描画 1 回分の
 * 間に送信の失敗と予約し直しが要るので、まず起きない。行は 3 つ、操作は 14 件まで。
 */
import { setImmediate } from "node:timers/promises";
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type {
  ConstructedHistory,
  Observation,
  Verdict,
} from "@tanstack/oracles";
import fc from "fast-check";
import {
  createDeferredDeleter,
  type DeferredDeleteNotify,
  type DeferredDeleteState,
} from "../../src/lib/deferred-delete";
import {
  type DeleteAction,
  type DeleteHistory,
  deleteMessage,
  expectedDeletes,
  type RowId,
  type StepExpectation,
} from "./deferred-delete.oracle.model";

// ============================================================
// 履歴の文法
// ============================================================

const idArb = fc.constantFrom<RowId>("x", "y", "z");
const actionArb: fc.Arbitrary<DeleteAction> = fc.oneof(
  {
    arbitrary: fc.record({
      type: fc.constant<"schedule">("schedule"),
      id: idArb,
      instantClose: fc.oneof(
        { arbitrary: fc.constant(false), weight: 4 },
        { arbitrary: fc.constant(true), weight: 1 },
      ),
    }),
    weight: 4,
  },
  {
    arbitrary: fc.record({ type: fc.constant<"undo">("undo"), id: idArb }),
    weight: 2,
  },
  {
    arbitrary: fc.record({ type: fc.constant<"close">("close"), id: idArb }),
    weight: 2,
  },
  { arbitrary: fc.record({ type: fc.constant<"flush">("flush") }), weight: 1 },
  { arbitrary: fc.record({ type: fc.constant<"tick">("tick") }), weight: 1 },
  {
    arbitrary: fc.record({
      type: fc.constant<"settle">("settle"),
      id: idArb,
      outcome: fc.constantFrom<"ok" | "fail" | "reject">(
        "ok",
        "fail",
        "reject",
      ),
    }),
    weight: 3,
  },
);
const historyArb: fc.Arbitrary<DeleteHistory> = fc.record({
  actions: fc.array(actionArb, { maxLength: 14 }),
});

// ============================================================
// Driver
// ============================================================

type FakeToast = {
  number: number;
  id: RowId;
  message: string;
  open: boolean;
  /** flush で閉じ、「閉じた」通知がまだ届いていない */
  late: boolean;
  onUndo: () => void;
  onClose: () => void;
};

/** sonner の代わり。開いているトーストだけが「取り消す」か「閉じた」を 1 回起こす */
function fakeToasts(observeDismiss: (n: number) => void) {
  const toasts: FakeToast[] = [];
  let instantClose = false;
  let scheduling: RowId | null = null;
  const notify: DeferredDeleteNotify = ({ message, onUndo, onClose }) => {
    const toast: FakeToast = {
      number: toasts.length + 1,
      id: scheduling ?? "x",
      message,
      open: true,
      late: false,
      onUndo,
      onClose,
    };
    toasts.push(toast);
    if (instantClose) {
      toast.open = false;
      onClose();
    }
    return toast.number;
  };
  const dismiss = (toastId: string | number) => {
    observeDismiss(Number(toastId));
    const toast = toasts.find((t) => t.number === Number(toastId));
    if (!toast?.open) return;
    toast.open = false;
    toast.late = true;
  };
  const openFor = (id: RowId) => toasts.find((t) => t.id === id && t.open);
  /** 遅れた「閉じた」を届ける。id を渡せばその行の分だけ */
  const deliverLate = (id?: RowId) => {
    for (const toast of toasts) {
      if (!toast.late || (id !== undefined && toast.id !== id)) continue;
      toast.late = false;
      toast.onClose();
    }
  };
  return {
    notify,
    dismiss,
    openFor,
    deliverLate,
    messages: () => toasts.map((t) => t.message),
    /** 次の notify を、どの行の予約か・すぐ閉じるかを決めて呼ばせる */
    withSchedule: (id: RowId, close: boolean, run: () => void) => {
      scheduling = id;
      instantClose = close;
      try {
        run();
      } finally {
        scheduling = null;
        instantClose = false;
      }
    },
  };
}

/** 決着を手で決める send。同じ id の送信は同時に 1 つまで */
function controlledSend(observeSend: (id: RowId) => void) {
  const waiting = new Map<
    RowId,
    { resolve: (ok: boolean) => void; reject: (e: Error) => void }
  >();
  const send = (id: string) =>
    new Promise<boolean>((resolve, reject) => {
      observeSend(id as RowId);
      waiting.set(id as RowId, { resolve, reject });
    });
  const settle = (id: RowId, outcome: "ok" | "fail" | "reject") => {
    const entry = waiting.get(id);
    if (!entry) return;
    waiting.delete(id);
    if (outcome === "reject") entry.reject(new Error("network"));
    else entry.resolve(outcome === "ok");
  };
  return { send, settle };
}

const sortIds = (ids: ReadonlyArray<string>) => [...ids].sort();
const viewState = (s: DeferredDeleteState) => ({
  hidden: sortIds(s.hiddenIds),
  settling: s.settling,
});

async function driver(
  history: DeleteHistory,
  observe: (checkpoint: string, value: unknown) => void,
): Promise<void> {
  const sends: RowId[] = [];
  const dismissed: number[] = [];
  let lastChange: DeferredDeleteState | null = null;
  const toasts = fakeToasts((n) => dismissed.push(n));
  const { send, settle } = controlledSend((id) => sends.push(id));
  const record = (i: number) => {
    observe(`state#${i}`, viewState(deleter.state()));
    observe(`change#${i}`, lastChange && viewState(lastChange));
    observe(`sends#${i}`, [...sends]);
    observe(`toasts#${i}`, toasts.messages());
    observe(`dismissed#${i}`, [...dismissed]);
  };
  const deleter = createDeferredDeleter({
    send,
    notify: toasts.notify,
    dismiss: toasts.dismiss,
    onChange: (state) => {
      lastChange = state;
    },
  });
  try {
    record(0);
    for (const [index, action] of history.actions.entries()) {
      switch (action.type) {
        case "schedule":
          // 限界: 遅れた「閉じた」は、同じ id の次の予約より前に届く
          toasts.deliverLate(action.id);
          toasts.withSchedule(action.id, action.instantClose, () =>
            deleter.schedule(action.id, deleteMessage(action.id)),
          );
          break;
        case "undo": {
          const toast = toasts.openFor(action.id);
          if (toast) {
            toast.open = false;
            toast.onUndo();
          }
          break;
        }
        case "close": {
          const toast = toasts.openFor(action.id);
          if (toast) {
            toast.open = false;
            toast.onClose();
          }
          break;
        }
        case "flush":
          deleter.flush();
          break;
        case "tick":
          toasts.deliverLate();
          break;
        case "settle":
          settle(action.id, action.outcome);
          break;
      }
      // send の then を流しきってから観測する
      await setImmediate();
      record(index + 1);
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
  expected: ReadonlyArray<StepExpectation>,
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

type StateView = { hidden: string[]; settling: boolean };
const stateAt = (observations: ReadonlyArray<Observation>, i: number) =>
  valueAt(observations, `state#${i}`) as StateView | undefined;
const changeAt = (observations: ReadonlyArray<Observation>, i: number) =>
  valueAt(observations, `change#${i}`) as StateView | null | undefined;

// ============================================================
// Reach
// ============================================================

const STATES = {
  undone: "取り消した",
  closedSend: "トーストが閉じて送った",
  instantClose: "トーストが出た直後に閉じた",
  flushMany: "flush で 2 件以上をまとめて送る",
  flushEmpty: "取り消し待ちが無いときの flush",
  lateClose: "flush で閉じたトーストの「閉じた」が遅れて届く",
  sendOk: "送信に成功した",
  sendFail: "送信が false を返した",
  sendReject: "送信が reject した",
  rescheduleAfterFail: "送信が失敗した行を予約し直す",
  rescheduleAfterUndo: "取り消した行を予約し直す",
  duplicatePending: "取り消し待ちの行を予約し直す",
  duplicateInFlight: "送信中の行を予約し直す",
  duplicateSent: "送信済みの行を予約し直す",
} as const;
type StateName = (typeof STATES)[keyof typeof STATES];
const ALL_STATES = Object.values(STATES) as StateName[];

/** 履歴とモデルの期待値から、入った状態を数える */
function reached(
  history: DeleteHistory,
  _trace: ReadonlyArray<Observation>,
  expected: ReadonlyArray<StepExpectation>,
): Iterable<string> {
  const states = new Set<StateName>();
  /** flush で閉じ、「閉じた」がまだ届いていないトーストの行 */
  const late = new Set<RowId>();
  /** 最後の決着が失敗だった行と、最後に取り消した行 */
  const failed = new Set<RowId>();
  const undone = new Set<RowId>();
  history.actions.forEach((action, i) => {
    const before = expected[i].rows;
    const after = expected[i + 1].rows;
    switch (action.type) {
      case "schedule": {
        if (late.has(action.id)) {
          states.add(STATES.lateClose);
          late.delete(action.id);
        }
        const kind = before[action.id];
        if (kind === "pending") states.add(STATES.duplicatePending);
        if (kind === "inFlight") states.add(STATES.duplicateInFlight);
        if (kind === "sent") states.add(STATES.duplicateSent);
        if (kind === "none") {
          if (failed.has(action.id)) states.add(STATES.rescheduleAfterFail);
          if (undone.has(action.id)) states.add(STATES.rescheduleAfterUndo);
          if (action.instantClose) states.add(STATES.instantClose);
          failed.delete(action.id);
          undone.delete(action.id);
        }
        break;
      }
      case "undo":
        if (before[action.id] === "pending") {
          states.add(STATES.undone);
          undone.add(action.id);
        }
        break;
      case "close":
        if (before[action.id] === "pending") states.add(STATES.closedSend);
        break;
      case "flush": {
        const pending = (["x", "y", "z"] as const).filter(
          (id) => before[id] === "pending",
        );
        if (pending.length === 0) states.add(STATES.flushEmpty);
        if (pending.length >= 2) states.add(STATES.flushMany);
        for (const id of pending) late.add(id);
        break;
      }
      case "tick":
        if (late.size > 0) states.add(STATES.lateClose);
        late.clear();
        break;
      case "settle":
        if (before[action.id] !== "inFlight") break;
        if (action.outcome === "ok") states.add(STATES.sendOk);
        if (action.outcome === "fail") states.add(STATES.sendFail);
        if (action.outcome === "reject") states.add(STATES.sendReject);
        if (after[action.id] === "none") failed.add(action.id);
        break;
    }
  });
  return states;
}

// ============================================================
// 状態に入る構成済み履歴
// ============================================================

const schedule = (id: RowId, instantClose = false): DeleteAction => ({
  type: "schedule",
  id,
  instantClose,
});
const close = (id: RowId): DeleteAction => ({ type: "close", id });
const undo = (id: RowId): DeleteAction => ({ type: "undo", id });
const settle = (
  id: RowId,
  outcome: "ok" | "fail" | "reject",
): DeleteAction => ({ type: "settle", id, outcome });
const flush: DeleteAction = { type: "flush" };
const tick: DeleteAction = { type: "tick" };

const built =
  (actions: ReadonlyArray<DeleteAction>) =>
  (_g: DeleteHistory): DeleteHistory => ({ actions });

const CONSTRUCTED: Record<StateName, ConstructedHistory<DeleteHistory>> = {
  [STATES.undone]: {
    name: "x を予約して取り消し、時間がたつ",
    enters: [STATES.undone],
    build: built([schedule("x"), undo("x"), close("x"), tick]),
  },
  [STATES.closedSend]: {
    name: "x を予約してトーストが閉じる",
    enters: [STATES.closedSend],
    build: built([schedule("x"), close("x")]),
  },
  [STATES.instantClose]: {
    name: "x を予約し、トーストが出た直後に閉じる",
    enters: [STATES.instantClose],
    build: built([schedule("x", true), close("x")]),
  },
  [STATES.flushMany]: {
    name: "x と y を予約して flush",
    enters: [STATES.flushMany],
    build: built([schedule("x"), schedule("y"), flush]),
  },
  [STATES.flushEmpty]: {
    name: "x を送ってから flush",
    enters: [STATES.flushEmpty],
    build: built([schedule("x"), close("x"), flush]),
  },
  [STATES.lateClose]: {
    name: "x を予約して flush し、遅れた「閉じた」が届く",
    enters: [STATES.lateClose],
    build: built([schedule("x"), flush, tick, close("x")]),
  },
  [STATES.sendOk]: {
    name: "x を送って成功する",
    enters: [STATES.sendOk],
    build: built([schedule("x"), close("x"), settle("x", "ok")]),
  },
  [STATES.sendFail]: {
    name: "x を送って false が返る",
    enters: [STATES.sendFail],
    build: built([schedule("x"), close("x"), settle("x", "fail")]),
  },
  [STATES.sendReject]: {
    name: "x を送って reject する",
    enters: [STATES.sendReject],
    build: built([schedule("x"), close("x"), settle("x", "reject")]),
  },
  [STATES.rescheduleAfterFail]: {
    name: "x を flush で送って失敗し、予約し直して閉じる",
    enters: [STATES.rescheduleAfterFail],
    build: built([
      schedule("x"),
      flush,
      settle("x", "fail"),
      schedule("x"),
      close("x"),
    ]),
  },
  [STATES.rescheduleAfterUndo]: {
    name: "x を取り消してから予約し直し、閉じる",
    enters: [STATES.rescheduleAfterUndo],
    build: built([schedule("x"), undo("x"), schedule("x"), close("x")]),
  },
  [STATES.duplicatePending]: {
    name: "x の取り消し待ちに x を予約し直す",
    enters: [STATES.duplicatePending],
    build: built([schedule("x"), schedule("x"), close("x")]),
  },
  [STATES.duplicateInFlight]: {
    name: "x の送信中に x を予約し直す",
    enters: [STATES.duplicateInFlight],
    build: built([schedule("x"), close("x"), schedule("x"), close("x")]),
  },
  [STATES.duplicateSent]: {
    name: "x の送信が成功したあとに x を予約し直す",
    enters: [STATES.duplicateSent],
    build: built([
      schedule("x"),
      close("x"),
      settle("x", "ok"),
      schedule("x"),
      close("x"),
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
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: deferred-delete.ts のコメントを根拠に法則 D1〜D5 を採用。flush で閉じたトーストの遅れた「閉じた」は、同じ id の次の予約より前に届くものとして扱う（本番は変えない）";
const LIMITS =
  "flush で閉じたトーストの「閉じた」は、同じ id の次の予約より前に届くとする。行は 3 つ、操作は 14 件まで。トーストの文言は見ない";

const shared = {
  model: (history: DeleteHistory) => expectedDeletes(history),
  reached,
  driver,
};

// ============================================================
// 法則
// ============================================================

oracleProperty({
  ...shared,
  owns: ["src/lib/deferred-delete.ts#createDeferredDeleter"],
  id: "deferred-delete-D1-send-once",
  law: {
    statement:
      "予約した削除は、取り消されれば送らない。トーストが閉じたときか flush のときに 1 回だけ送る。送信が失敗したあとに予約し直せば、その予約でまた 1 回送る",
    authority: `src/lib/deferred-delete.ts 冒頭の JSDoc「削除をすぐには送らず、トーストが閉じたときに送る」「「取り消す」を押したら送らない」「画面を離れる（flush）ときは、残っているものをすぐ送る」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  histories: histories([
    STATES.undone,
    STATES.closedSend,
    STATES.instantClose,
    STATES.lateClose,
    STATES.rescheduleAfterFail,
    STATES.rescheduleAfterUndo,
  ]),
  check: (_history, observations, expected) =>
    eachStep(expected, observations, "D1", (i) =>
      differs(
        `sends#${i}`,
        "D1",
        sortIds((valueAt(observations, `sends#${i}`) as string[]) ?? []),
        sortIds(expected[i].sends),
      ),
    ),
  calibrations: [
    {
      name: "flush で送った削除を、遅れた「閉じた」でもう一度送る",
      law: "D1",
      history: { constructed: CONSTRUCTED[STATES.lateClose].name },
      corrupt: (trace) =>
        corruptLast(trace, "sends#", (v) => [...(v as RowId[]), "x"]),
    },
  ],
});

oracleProperty({
  ...shared,
  owns: ["src/lib/deferred-delete.ts#createDeferredDeleter"],
  id: "deferred-delete-D2-hidden",
  law: {
    statement:
      "state().hiddenIds と onChange に最後に渡した hiddenIds は、取り消し待ち・送信中・送信に成功した id の集合と一致する。失敗した id は隠さない",
    authority: `src/lib/deferred-delete.ts 冒頭の JSDoc「送った id は、送信が失敗するまで隠し続ける…失敗したら隠すのをやめる」、DeferredDeleteState.hiddenIds の型コメント「一覧から隠す id（取り消し待ち・送信中・送信済み）」、DeferredDeleteOptions.send の「reject も失敗として扱い、行を戻す」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  histories: histories([
    STATES.sendOk,
    STATES.sendFail,
    STATES.sendReject,
    STATES.undone,
  ]),
  check: (_history, observations, expected) =>
    eachStep(expected, observations, "D2", (i) => {
      const owed = expected[i];
      return (
        differs(
          `state#${i}`,
          "D2",
          stateAt(observations, i)?.hidden,
          owed.hidden,
        ) ??
        differs(
          `change#${i}`,
          "D2",
          changeAt(observations, i)?.hidden ?? null,
          owed.lastChange?.hidden ?? null,
        )
      );
    }),
  calibrations: [
    {
      name: "送信が reject した行を隠したままにする",
      law: "D2",
      history: { constructed: CONSTRUCTED[STATES.sendReject].name },
      corrupt: (trace) =>
        corruptLast(trace, "state#", (v) => ({
          ...(v as StateView),
          hidden: ["x"],
        })),
    },
  ],
});

oracleProperty({
  ...shared,
  owns: ["src/lib/deferred-delete.ts#createDeferredDeleter"],
  id: "deferred-delete-D3-settling",
  law: {
    statement:
      "settling は、取り消し待ちか送信中の削除があるときに限り true。state() と onChange に最後に渡した値の両方で",
    authority: `src/lib/deferred-delete.ts DeferredDeleteState.settling の型コメント「取り消し待ちか送信中の削除があるか」と、onChange の「隠す id か settling が変わったとき」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  histories: histories([
    STATES.sendOk,
    STATES.sendFail,
    STATES.flushMany,
    STATES.undone,
  ]),
  check: (_history, observations, expected) =>
    eachStep(expected, observations, "D3", (i) => {
      const owed = expected[i];
      return (
        differs(
          `state#${i}`,
          "D3",
          stateAt(observations, i)?.settling,
          owed.settling,
        ) ??
        differs(
          `change#${i}`,
          "D3",
          changeAt(observations, i)?.settling ?? null,
          owed.lastChange?.settling ?? null,
        )
      );
    }),
  calibrations: [
    {
      name: "送信に成功したあとも settling を true のままにする",
      law: "D3",
      history: { constructed: CONSTRUCTED[STATES.sendOk].name },
      corrupt: (trace) =>
        corruptLast(trace, "change#", (v) => ({
          ...(v as StateView),
          settling: true,
        })),
    },
  ],
});

oracleProperty({
  ...shared,
  owns: ["src/lib/deferred-delete.ts#createDeferredDeleter"],
  id: "deferred-delete-D4-flush-dismiss",
  law: {
    statement:
      "flush は、それまで取り消し待ちだった削除のトーストを閉じる（dismiss を呼ぶ）。それ以外のトーストは閉じない",
    authority: `src/lib/deferred-delete.ts DeferredDeleter.flush「取り消し待ちのものをすぐ送る」と DeferredDeleteOptions.dismiss「トーストを閉じる（flush で送ったあと）」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  histories: histories([STATES.flushMany, STATES.flushEmpty]),
  check: (_history, observations, expected) =>
    eachStep(expected, observations, "D4", (i) =>
      differs(
        `dismissed#${i}`,
        "D4",
        [...((valueAt(observations, `dismissed#${i}`) as number[]) ?? [])].sort(
          (a, b) => a - b,
        ),
        [...expected[i].dismissed].sort((a, b) => a - b),
      ),
    ),
  calibrations: [
    {
      name: "flush で 1 つ目のトーストしか閉じない",
      law: "D4",
      history: { constructed: CONSTRUCTED[STATES.flushMany].name },
      corrupt: (trace) =>
        corruptLast(trace, "dismissed#", (v) => (v as number[]).slice(0, 1)),
    },
  ],
});

oracleProperty({
  ...shared,
  owns: ["src/lib/deferred-delete.ts#createDeferredDeleter"],
  id: "deferred-delete-D5-no-duplicate",
  law: {
    statement:
      "予約すると、渡した文言のトーストを 1 つ出す。取り消し待ち・送信中・送信済みの id をもう一度予約しても、トーストを出さない",
    authority: `src/lib/deferred-delete.ts の DeferredDeleteNotify（message をトーストに出す）と schedule（取り消し待ち・送信中・送信済みの id は何もしない）。重ねて予約しない点は JSDoc に無いので Decision として採る。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  histories: histories([
    STATES.duplicatePending,
    STATES.duplicateInFlight,
    STATES.duplicateSent,
  ]),
  check: (_history, observations, expected) =>
    eachStep(expected, observations, "D5", (i) =>
      differs(
        `toasts#${i}`,
        "D5",
        valueAt(observations, `toasts#${i}`),
        expected[i].toasts,
      ),
    ),
  calibrations: [
    {
      name: "送信済みの行を予約し直すとトーストを出す",
      law: "D5",
      history: { constructed: CONSTRUCTED[STATES.duplicateSent].name },
      corrupt: (trace) =>
        corruptLast(trace, "toasts#", (v) => [
          ...(v as string[]),
          "x を削除しました",
        ]),
    },
  ],
});
