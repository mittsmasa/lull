import { isDeepStrictEqual } from "node:util";
/*
 * この oracle は、受付の画面が操作のたびに reception.ts のコメントどおりに移ることを
 * 保証する。見るのは reduceUi で進めた画面から読める 4 つ: 左の列と開いている招待、
 * 決済 QR の状態、カメラを動かすか（isCameraActive）、モバイルの 1 画面
 * （selectMobileView）。対象は reduceUi・applyPayEvent・reducePay・initialUi・
 * isCameraActive・isPayQrShown・selectMobileView。
 *
 * ```ts
 * reduceUi(ui, { type: "pay", invitationId: "a", event: { type: "created", url } }, ctx)
 *   // → 決済 QR を表示: 招待 a の QR が作成中のときだけ
 *   // → 何も変えない: 閉じたあと、別の招待に移ったあとに届いたとき
 * reduceUi(ui, { type: "openGroup", invitationId: "a", notice: null }, { status, isDesktop: false })
 *   // → 検索中なら左は開始画面（開催中はカメラ、終了後は後追いの一覧）に戻る
 * isCameraActive(ui, true) // → 左がカメラで、決済 QR を出していない間だけ true
 * selectMobileView(ui) // → 招待を開いていれば "group"（決済 QR 表示中は "payqr"）
 * ```
 *
 * 間違えやすいのは、決済 QR を「閉じる」で閉じたあとに、作成の結果が遅れて届く場面。
 * 作成は非同期なので、閉じたあとに「作れた」が届くことがある。そのとき QR を出し直すと、
 * 受付はもう次の人を見ているのに前の人の決済画面が出る。結果が効くのは作成中だけ。
 *
 * 動く部品は 3 つある。左の列（カメラ・検索・後追いの一覧）、右に開いている招待、
 * その招待の決済 QR（待機・作成中・表示・失敗。表示には「確認の打ち切り」がある）。
 * モバイルは 1 画面に 1 つしか出さず、PC は左右を同時に出す。
 *
 * 法則は 4 つ。
 * U1：決済 QR は表のとおりにだけ移る。待機か失敗で「作る」→ 作成中、作成中に「作れた」
 *     → 表示、「作れなかった」→ 失敗、表示中の「打ち切り」と「確認し直す」は打ち切りを
 *     切り替える、「閉じる」はどこからでも待機。表に無い出来事と、開いていない招待宛ての
 *     出来事は何も変えず、画面をそのまま（同じ参照で）返す。招待を開き直すと待機から始まる。
 * U2：開始画面は開催中ならカメラ、終了後なら後追いの一覧。モバイルは検索かカメラを開くと
 *     招待を閉じ、検索中に招待を開くと左を開始画面に戻す。PC は検索・カメラを開いても
 *     招待を残し、招待を開いても左を変えない。「次の人」は招待を閉じて左を開始画面に
 *     戻す（PC で検索中なら検索のまま）。「検索を閉じる」は左を開始画面に戻す。
 * U3：カメラが動くのは左がカメラのときだけ。モバイルは招待を開いていない間、PC は
 *     決済 QR を出していない間。
 * U4：モバイルの 1 画面は、招待を開いていればその招待（決済 QR 表示中なら決済 QR）、
 *     開いていなければ左の列（カメラは読み取り画面）。
 * 法則が破れると、受付の端末で次の人を読めない、閉じた決済 QR が出直す、PC でカメラと
 * 決済 QR が同時に動く、といったことが起きる。
 *
 * 履歴は、段階（開催中・終了後）と端末（モバイル・PC）を 1 つ選び、操作を 12 件まで
 * 並べたもの。招待は a と b の 2 つで、決済 QR の出来事は半分ほどが開いていない招待に
 * 届く。モデル（reception-ui.oracle.model.ts）は法則の文から各操作のあとの画面を出す。
 * Driver は initialUi から reduceUi で進め、各ステップで画面と 3 つの関数の戻り値を
 * 観測する。決済 QR の出来事では、画面が前と同じ参照のまま返ったか（何も変えなかったか）
 * も観測する。
 *
 * 限界：開催前（draft・published）は受付ページが開かないので履歴に入れない。
 * 決済 QR の失敗理由は 3 種、通知（来場済み）は 2 人分に限る。
 */
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type {
  ConstructedHistory,
  Observation,
  Verdict,
} from "@tanstack/oracles";
import fc from "fast-check";
import {
  initialUi,
  isCameraActive,
  isPayQrShown,
  type ReceptionUi,
  reduceUi,
  selectMobileView,
} from "../../src/lib/reception";
import {
  expectedUi,
  type ModelAction,
  type ModelPayEvent,
  type ModelScreen,
  type UiHistory,
  type UiStepExpectation,
} from "./reception-ui.oracle.model";

// ============================================================
// 履歴の文法
// ============================================================

// 開いている招待に出来事が届くよう、a を厚めに引く（b は「開いていない招待」の役）
const invitationArb = fc.oneof(
  { arbitrary: fc.constant<"a" | "b">("a"), weight: 3 },
  { arbitrary: fc.constant<"a" | "b">("b"), weight: 1 },
);
const noticeArb = fc.oneof(
  fc.constant(null),
  fc.record({
    kind: fc.constant<"already">("already"),
    name: fc.constantFrom("山田", "佐藤"),
    at: fc.integer({ min: 0, max: 10 }),
  }),
);
// 「作る」と「作れた」を厚めに引き、表示と打ち切りに届きやすくする
const payEventArb: fc.Arbitrary<ModelPayEvent> = fc.oneof(
  {
    arbitrary: fc.record({ type: fc.constant<"create">("create") }),
    weight: 3,
  },
  {
    arbitrary: fc.record({
      type: fc.constant<"created">("created"),
      url: fc.constantFrom("https://pay/1", "https://pay/2"),
    }),
    weight: 3,
  },
  fc.record({
    type: fc.constant<"failed">("failed"),
    message: fc.constantFrom("作れませんでした", "通信できませんでした"),
    code: fc.constantFrom<"checkout_unavailable" | "invalidated" | "network">(
      "checkout_unavailable",
      "invalidated",
      "network",
    ),
  }),
  fc.record({ type: fc.constant<"giveUp">("giveUp") }),
  fc.record({ type: fc.constant<"recheck">("recheck") }),
  fc.record({ type: fc.constant<"close">("close") }),
);
// 決済 QR の出来事は、表示や打ち切りに届くよう厚めに引く
const actionArb: fc.Arbitrary<ModelAction> = fc.oneof(
  {
    arbitrary: fc.record({ type: fc.constant<"openSearch">("openSearch") }),
    weight: 1,
  },
  {
    arbitrary: fc.record({ type: fc.constant<"closeSearch">("closeSearch") }),
    weight: 1,
  },
  {
    arbitrary: fc.record({ type: fc.constant<"openCamera">("openCamera") }),
    weight: 1,
  },
  {
    arbitrary: fc.record({
      type: fc.constant<"openGroup">("openGroup"),
      invitationId: invitationArb,
      notice: noticeArb,
    }),
    weight: 2,
  },
  {
    arbitrary: fc.record({ type: fc.constant<"nextPerson">("nextPerson") }),
    weight: 1,
  },
  {
    arbitrary: fc.record({
      type: fc.constant<"pay">("pay"),
      invitationId: invitationArb,
      event: payEventArb,
    }),
    weight: 5,
  },
);
const historyArb: fc.Arbitrary<UiHistory> = fc.record({
  status: fc.constantFrom<"ongoing" | "finished">("ongoing", "finished"),
  isDesktop: fc.boolean(),
  actions: fc.array(actionArb, { maxLength: 12 }),
});

// ============================================================
// Driver
// ============================================================

/** 観測する画面。参照ではなく中身だけを写す */
function screenOf(ui: ReceptionUi): ModelScreen {
  return {
    left: ui.left,
    open: ui.group
      ? {
          invitationId: ui.group.invitationId as "a" | "b",
          notice: ui.group.notice,
          pay: ui.group.pay,
        }
      : null,
  } as ModelScreen;
}

/** initialUi から操作を順に当て、各ステップの画面と 3 つの関数の戻り値を記録する */
function driver(
  history: UiHistory,
  observe: (checkpoint: string, value: unknown) => void,
): void {
  const ctx = { status: history.status, isDesktop: history.isDesktop };
  const record = (i: number, ui: ReceptionUi) => {
    observe(`screen#${i}`, screenOf(ui));
    observe(`payQr#${i}`, isPayQrShown(ui));
    observe(`camera#${i}`, isCameraActive(ui, history.isDesktop));
    observe(`mobile#${i}`, selectMobileView(ui));
  };
  try {
    let ui = initialUi(history.status);
    record(0, ui);
    history.actions.forEach((action, i) => {
      const before = ui;
      ui = reduceUi(ui, action, ctx);
      record(i + 1, ui);
      if (action.type === "pay") observe(`same#${i + 1}`, ui === before);
    });
  } catch (error) {
    observe("error", error instanceof Error ? error.message : String(error));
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
  expected: ReadonlyArray<UiStepExpectation>,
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

const screenAt = (observations: ReadonlyArray<Observation>, i: number) =>
  valueAt(observations, `screen#${i}`) as ModelScreen | undefined;

// ============================================================
// Reach
// ============================================================

const STATES = {
  payShown: "決済 QR を表示中",
  createWhileShown: "決済 QR の表示中に「作る」が届く",
  giveUpNotShown: "決済 QR を出していないときに「打ち切り」が届く",
  recheckAfterGiveUp: "打ち切った決済 QR を確認し直す",
  recheckNotExhausted: "打ち切っていない決済 QR に「確認し直す」が届く",
  payExhausted: "確認を打ち切った決済 QR",
  payError: "決済 QR を作れなかった",
  lateCreated: "作成中でないときに「作れた」が届く",
  strayEvent: "開いていない招待宛ての出来事",
  reopenWhileShown: "決済 QR の表示中に招待を開き直す",
  mobileSearchOpen: "モバイルで検索中に招待を開く",
  desktopSearchKeeps: "PC で招待を開いたまま検索を開く",
  desktopNextInSearch: "PC で検索中に次の人",
  followupBack: "終了後に後追いの一覧へ戻る",
  desktopPayQrCamera: "PC で左がカメラのまま決済 QR を表示",
  mobileGroupCamera: "モバイルで左がカメラのまま招待を開く",
  mobilePayQr: "モバイルで決済 QR を表示",
} as const;
type StateName = (typeof STATES)[keyof typeof STATES];
const ALL_STATES = Object.values(STATES) as StateName[];

/** 履歴とモデルの期待値から、入った状態を数える */
function reached(
  history: UiHistory,
  _trace: ReadonlyArray<Observation>,
  expected: ReadonlyArray<UiStepExpectation>,
): Iterable<string> {
  const states = new Set<StateName>();
  const { isDesktop, status } = history;
  history.actions.forEach((action, i) => {
    const before = expected[i].screen;
    if (action.type === "pay") {
      if (before.open?.invitationId !== action.invitationId)
        states.add(STATES.strayEvent);
      else {
        const pay = before.open.pay;
        const type = action.event.type;
        if (type === "created" && pay.mode !== "creating")
          states.add(STATES.lateCreated);
        if (type === "create" && pay.mode === "shown")
          states.add(STATES.createWhileShown);
        if (type === "giveUp" && pay.mode !== "shown")
          states.add(STATES.giveUpNotShown);
        if (type === "recheck" && pay.mode === "shown")
          states.add(
            pay.exhausted
              ? STATES.recheckAfterGiveUp
              : STATES.recheckNotExhausted,
          );
      }
    }
    if (action.type === "openGroup" && before.open?.pay.mode === "shown")
      states.add(STATES.reopenWhileShown);
    if (!isDesktop && action.type === "openGroup" && before.left === "search")
      states.add(STATES.mobileSearchOpen);
    if (isDesktop && action.type === "openSearch" && before.open)
      states.add(STATES.desktopSearchKeeps);
    if (isDesktop && action.type === "nextPerson" && before.left === "search")
      states.add(STATES.desktopNextInSearch);
    if (
      status === "finished" &&
      (action.type === "nextPerson" || action.type === "closeSearch") &&
      before.left !== "followup"
    )
      states.add(STATES.followupBack);
  });
  for (const step of expected) {
    const pay = step.screen.open?.pay;
    if (pay?.mode === "shown") {
      states.add(STATES.payShown);
      if (pay.exhausted) states.add(STATES.payExhausted);
      if (isDesktop && step.screen.left === "camera")
        states.add(STATES.desktopPayQrCamera);
      if (!isDesktop) states.add(STATES.mobilePayQr);
    }
    if (pay?.mode === "error") states.add(STATES.payError);
    if (!isDesktop && step.screen.left === "camera" && step.screen.open)
      states.add(STATES.mobileGroupCamera);
  }
  return states;
}

// ============================================================
// 状態に入る構成済み履歴
// ============================================================

const openA: ModelAction = {
  type: "openGroup",
  invitationId: "a",
  notice: null,
};
const payA = (event: ModelPayEvent): ModelAction => ({
  type: "pay",
  invitationId: "a",
  event,
});
/** 招待 a を開き、決済 QR を作って表示する */
const showQr: ReadonlyArray<ModelAction> = [
  openA,
  payA({ type: "create" }),
  payA({ type: "created", url: "https://pay/1" }),
];

const built =
  (
    over: Partial<Pick<UiHistory, "status" | "isDesktop">>,
    actions: ReadonlyArray<ModelAction>,
  ) =>
  (g: UiHistory): UiHistory => ({ ...g, ...over, actions });

const CONSTRUCTED: Record<StateName, ConstructedHistory<UiHistory>> = {
  [STATES.payShown]: {
    name: "決済 QR を作って表示する",
    enters: [STATES.payShown],
    build: built({}, showQr),
  },
  [STATES.createWhileShown]: {
    name: "表示中の決済 QR にもう一度「作る」が届く",
    enters: [STATES.createWhileShown],
    build: built({}, [...showQr, payA({ type: "create" })]),
  },
  [STATES.giveUpNotShown]: {
    name: "決済 QR を作る前に「打ち切り」が届く",
    enters: [STATES.giveUpNotShown],
    build: built({}, [openA, payA({ type: "giveUp" })]),
  },
  [STATES.recheckAfterGiveUp]: {
    name: "打ち切ってから確認し直す",
    enters: [STATES.recheckAfterGiveUp],
    build: built({}, [
      ...showQr,
      payA({ type: "giveUp" }),
      payA({ type: "recheck" }),
    ]),
  },
  [STATES.recheckNotExhausted]: {
    name: "表示したばかりの決済 QR に「確認し直す」が届く",
    enters: [STATES.recheckNotExhausted],
    build: built({}, [...showQr, payA({ type: "recheck" })]),
  },
  [STATES.payExhausted]: {
    name: "表示した決済 QR の確認を打ち切る",
    enters: [STATES.payExhausted],
    build: built({}, [...showQr, payA({ type: "giveUp" })]),
  },
  [STATES.payError]: {
    name: "決済 QR を作れなかった",
    enters: [STATES.payError],
    build: built({}, [
      openA,
      payA({ type: "create" }),
      payA({ type: "failed", message: "作れませんでした", code: "network" }),
    ]),
  },
  [STATES.lateCreated]: {
    name: "閉じたあとに「作れた」が届く",
    enters: [STATES.lateCreated],
    build: built({}, [
      openA,
      payA({ type: "create" }),
      payA({ type: "close" }),
      payA({ type: "created", url: "https://pay/1" }),
    ]),
  },
  [STATES.strayEvent]: {
    name: "開いていない招待 b に「作る」が届く",
    enters: [STATES.strayEvent],
    build: built({}, [
      openA,
      { type: "pay", invitationId: "b", event: { type: "create" } },
    ]),
  },
  [STATES.reopenWhileShown]: {
    name: "決済 QR の表示中に同じ招待を開き直す",
    enters: [STATES.reopenWhileShown],
    build: built({}, [...showQr, openA]),
  },
  [STATES.mobileSearchOpen]: {
    name: "モバイルで検索から招待を開く",
    enters: [STATES.mobileSearchOpen],
    build: built({ isDesktop: false }, [{ type: "openSearch" }, openA]),
  },
  [STATES.desktopSearchKeeps]: {
    name: "PC で招待を開いてから検索を開く",
    enters: [STATES.desktopSearchKeeps],
    build: built({ isDesktop: true }, [openA, { type: "openSearch" }]),
  },
  [STATES.desktopNextInSearch]: {
    name: "PC で検索から招待を開き、次の人へ",
    enters: [STATES.desktopNextInSearch],
    build: built({ isDesktop: true }, [
      { type: "openSearch" },
      openA,
      { type: "nextPerson" },
    ]),
  },
  [STATES.followupBack]: {
    name: "終了後に QR で記録してから次の人へ",
    enters: [STATES.followupBack],
    build: built({ status: "finished" }, [
      { type: "openCamera" },
      openA,
      { type: "nextPerson" },
    ]),
  },
  [STATES.desktopPayQrCamera]: {
    name: "PC の開催中に決済 QR を表示する",
    enters: [STATES.desktopPayQrCamera],
    build: built({ status: "ongoing", isDesktop: true }, showQr),
  },
  [STATES.mobileGroupCamera]: {
    name: "モバイルの開催中に招待を開く",
    enters: [STATES.mobileGroupCamera],
    build: built({ status: "ongoing", isDesktop: false }, [openA]),
  },
  [STATES.mobilePayQr]: {
    name: "モバイルで決済 QR を表示する",
    enters: [STATES.mobilePayQr],
    build: built({ isDesktop: false }, showQr),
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
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: reception.ts のコメントを根拠に法則 U1〜U4 を採用";
const LIMITS =
  "段階は開催中と終了後だけ（開催前は受付ページが開かない）。招待は 2 つ、操作は 12 件まで、決済 QR の失敗理由は 3 種";

const shared = {
  model: (history: UiHistory) => expectedUi(history),
  reached,
  driver,
};

// ============================================================
// 法則
// ============================================================

oracleProperty({
  ...shared,
  id: "reception-ui-U1-pay-qr",
  law: {
    statement:
      "決済 QR は表のとおりにだけ移る。待機か失敗で「作る」→ 作成中、作成中に「作れた」→ 表示、「作れなかった」→ 失敗、表示中の「打ち切り」「確認し直す」は打ち切りを切り替え、「閉じる」はどこからでも待機。表に無い出来事と開いていない招待宛ての出来事は何も変えず画面を同じ参照で返し、招待を開き直すと待機から始まる",
    authority: `src/lib/reception.ts reducePay の JSDoc「今の状態に合わない出来事は無視する（閉じたあとに「作れた」「打ち切った」が届いても QR を出し直さない）」、applyPayEvent の JSDoc「別の招待に移ったあとに届いた出来事は捨てる」、PayQrState / PayEvent の型コメント。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/lib/reception.ts#reducePay",
    "src/lib/reception.ts#applyPayEvent",
    "src/lib/reception.ts#isPayQrShown",
  ],
  histories: histories([
    STATES.payShown,
    STATES.createWhileShown,
    STATES.giveUpNotShown,
    STATES.recheckAfterGiveUp,
    STATES.recheckNotExhausted,
    STATES.payExhausted,
    STATES.payError,
    STATES.lateCreated,
    STATES.strayEvent,
    STATES.reopenWhileShown,
  ]),
  check: (history, observations, expected) =>
    eachStep(expected, observations, "U1", (i) => {
      const owed = expected[i];
      const action = i > 0 ? history.actions[i - 1] : undefined;
      const unchanged =
        action?.type === "pay"
          ? differs(
              `same#${i}`,
              "U1",
              valueAt(observations, `same#${i}`),
              isDeepStrictEqual(expected[i - 1].screen, owed.screen),
            )
          : undefined;
      return (
        unchanged ??
        differs(
          `screen#${i}`,
          "U1",
          screenAt(observations, i)?.open?.pay ?? null,
          owed.screen.open?.pay ?? null,
        ) ??
        differs(
          `payQr#${i}`,
          "U1",
          valueAt(observations, `payQr#${i}`),
          owed.payQrShown,
        )
      );
    }),
  calibrations: [
    {
      name: "閉じたあとに届いた「作れた」で QR を出し直す",
      law: "U1",
      history: { constructed: CONSTRUCTED[STATES.lateCreated].name },
      corrupt: (trace) =>
        corruptLast(trace, "screen#", (v) => {
          const screen = v as ModelScreen;
          return screen.open
            ? {
                ...screen,
                open: {
                  ...screen.open,
                  pay: {
                    mode: "shown",
                    url: "https://pay/1",
                    exhausted: false,
                  },
                },
              }
            : screen;
        }),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "reception-ui-U2-left-and-group",
  law: {
    statement:
      "開始画面は開催中ならカメラ、終了後なら後追いの一覧。モバイルは検索かカメラを開くと招待を閉じ、検索中に招待を開くと左を開始画面に戻す。PC は検索・カメラを開いても招待を残し、招待を開いても左を変えない。「次の人」は招待を閉じて左を開始画面に戻し（PC で検索中なら検索のまま）、「検索を閉じる」は左を開始画面に戻す",
    authority: `src/lib/reception.ts reduceUi の JSDoc「モバイルは 1 つずつ、PC は左右を同時に出すため、モバイルでは招待を開くと左を最初に戻し、検索を開くと招待を閉じる」、selectReceptionMode の JSDoc「開催中はカメラ、終了後は未来場の一覧から始める」。PC で検索中の「次の人」とカメラを開いたときの招待は JSDoc に無い。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/reception.ts#reduceUi", "src/lib/reception.ts#initialUi"],
  histories: histories([
    STATES.mobileSearchOpen,
    STATES.desktopSearchKeeps,
    STATES.desktopNextInSearch,
    STATES.followupBack,
  ]),
  check: (_history, observations, expected) =>
    eachStep(expected, observations, "U2", (i) => {
      const view = (screen: ModelScreen | undefined) =>
        screen && {
          left: screen.left,
          invitationId: screen.open?.invitationId ?? null,
          notice: screen.open?.notice ?? null,
        };
      return differs(
        `screen#${i}`,
        "U2",
        view(screenAt(observations, i)),
        view(expected[i].screen),
      );
    }),
  calibrations: [
    {
      name: "モバイルで検索から招待を開いても検索を残す",
      law: "U2",
      history: { constructed: CONSTRUCTED[STATES.mobileSearchOpen].name },
      corrupt: (trace) =>
        corruptLast(trace, "screen#", (v) => ({
          ...(v as ModelScreen),
          left: "search",
        })),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "reception-ui-U3-camera",
  law: {
    statement:
      "カメラが動くのは左がカメラのときだけ。モバイルは招待を開いていない間、PC は決済 QR を出していない間",
    authority: `src/lib/reception.ts isCameraActive の JSDoc「モバイルは読み取り待ちの画面だけ。PC は招待を開いていても読み続ける（次の QR で入れ替わる）が、決済 QR の間は止める」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/reception.ts#isCameraActive"],
  histories: histories([STATES.desktopPayQrCamera, STATES.mobileGroupCamera]),
  check: (_history, observations, expected) =>
    eachStep(expected, observations, "U3", (i) =>
      differs(
        `camera#${i}`,
        "U3",
        valueAt(observations, `camera#${i}`),
        expected[i].camera,
      ),
    ),
  calibrations: [
    {
      name: "PC で決済 QR を出している間もカメラを動かす",
      law: "U3",
      history: { constructed: CONSTRUCTED[STATES.desktopPayQrCamera].name },
      corrupt: (trace) => corruptLast(trace, "camera#", () => true),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "reception-ui-U4-mobile-view",
  law: {
    statement:
      "モバイルの 1 画面は、招待を開いていればその招待（決済 QR 表示中なら決済 QR）、開いていなければ左の列（カメラは読み取り画面）",
    authority: `src/lib/reception.ts selectMobileView の JSDoc「モバイルで 1 画面に出すもの」と MobileView の型。${AUTHORITY_DECISION}`,
    limits: `${LIMITS}。PC の 1 画面は selectMobileView を使わないので見ない`,
  },
  owns: ["src/lib/reception.ts#selectMobileView"],
  histories: histories([STATES.mobilePayQr, STATES.mobileSearchOpen]),
  check: (history, observations, expected) =>
    history.isDesktop
      ? eachStep(expected, observations, "U4", () => undefined)
      : eachStep(expected, observations, "U4", (i) =>
          differs(
            `mobile#${i}`,
            "U4",
            valueAt(observations, `mobile#${i}`),
            expected[i].mobileView,
          ),
        ),
  calibrations: [
    {
      name: "モバイルで決済 QR 表示中も招待の画面を出す",
      law: "U4",
      history: { constructed: CONSTRUCTED[STATES.mobilePayQr].name },
      corrupt: (trace) => corruptLast(trace, "mobile#", () => "group"),
    },
  ],
});
