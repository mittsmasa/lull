/*
 * reception-ui.oracle.test.ts のモデル。本番（src/）は import しない。
 * 受付の画面を「左の列」「開いている招待」「その招待の決済 QR」の 3 つで表し、
 * 法則 U1〜U4 の文から各操作のあとの画面を出す。
 */

export type ModelStatus = "ongoing" | "finished";
export type ModelLeft = "camera" | "search" | "followup";
export type ModelInvitation = "a" | "b";
export type ModelNotice = { kind: "already"; name: string; at: number } | null;
export type ModelPayErrorCode =
  | "checkout_unavailable"
  | "invalidated"
  | "network";

export type ModelPay =
  | { mode: "idle" }
  | { mode: "creating" }
  | { mode: "shown"; url: string; exhausted: boolean }
  | { mode: "error"; message: string; code: ModelPayErrorCode };

export type ModelPayEvent =
  | { type: "create" }
  | { type: "created"; url: string }
  | { type: "failed"; message: string; code: ModelPayErrorCode }
  | { type: "giveUp" }
  | { type: "recheck" }
  | { type: "close" };

export type ModelAction =
  | { type: "openSearch" }
  | { type: "closeSearch" }
  | { type: "openCamera" }
  | { type: "openGroup"; invitationId: ModelInvitation; notice: ModelNotice }
  | { type: "nextPerson" }
  | { type: "pay"; invitationId: ModelInvitation; event: ModelPayEvent };

export type UiHistory = {
  status: ModelStatus;
  isDesktop: boolean;
  actions: ReadonlyArray<ModelAction>;
};

export type ModelScreen = {
  left: ModelLeft;
  open: {
    invitationId: ModelInvitation;
    notice: ModelNotice;
    pay: ModelPay;
  } | null;
};

export type ModelMobileView =
  | "scan"
  | "search"
  | "followup"
  | "group"
  | "payqr";

export type UiStepExpectation = {
  screen: ModelScreen;
  camera: boolean;
  payQrShown: boolean;
  mobileView: ModelMobileView;
};

/**
 * U2: 開始画面は、開催中ならカメラ、終了後なら後追いの一覧。
 * 根拠: initialUi / selectReceptionMode の JSDoc「開催中はカメラ、終了後は未来場の一覧から始める」
 */
export function startLeft(status: ModelStatus): ModelLeft {
  return status === "ongoing" ? "camera" : "followup";
}

/**
 * U1 の表。行は「今の状態で、この出来事が届いたら、次はこれ」。表に無い組み合わせは
 * 何も変えない。根拠: reducePay の JSDoc と PayQrState・PayEvent の型コメント
 */
export function nextPay(pay: ModelPay, event: ModelPayEvent): ModelPay {
  switch (event.type) {
    case "create":
      // 待機か失敗から作り始める。作成中・表示中に重ねて作らない
      return pay.mode === "idle" || pay.mode === "error"
        ? { mode: "creating" }
        : pay;
    case "created":
      // 作成中に届いた結果だけで出す。閉じたあとに届いても出し直さない
      return pay.mode === "creating"
        ? { mode: "shown", url: event.url, exhausted: false }
        : pay;
    case "failed":
      return pay.mode === "creating"
        ? { mode: "error", message: event.message, code: event.code }
        : pay;
    case "giveUp":
      return pay.mode === "shown" && !pay.exhausted
        ? { mode: "shown", url: pay.url, exhausted: true }
        : pay;
    case "recheck":
      return pay.mode === "shown" && pay.exhausted
        ? { mode: "shown", url: pay.url, exhausted: false }
        : pay;
    case "close":
      return { mode: "idle" };
  }
}

/** 1 つの操作のあとの画面。U1（決済 QR）と U2（左の列と招待）の文をそのまま書く */
function nextScreen(
  screen: ModelScreen,
  action: ModelAction,
  status: ModelStatus,
  isDesktop: boolean,
): ModelScreen {
  const start = startLeft(status);
  switch (action.type) {
    case "openSearch":
      // モバイルは 1 つずつ見せるので、検索を開くと招待を閉じる。PC は招待を残す
      return { left: "search", open: isDesktop ? screen.open : null };
    case "openCamera":
      return { left: "camera", open: isDesktop ? screen.open : null };
    case "closeSearch":
      return { left: start, open: screen.open };
    case "openGroup":
      return {
        // モバイルで検索中に招待を開くと、左は開始画面に戻る。PC の左は変わらない
        left: !isDesktop && screen.left === "search" ? start : screen.left,
        // 開き直すと決済 QR は待機から始まる
        open: {
          invitationId: action.invitationId,
          notice: action.notice,
          pay: { mode: "idle" },
        },
      };
    case "nextPerson":
      // 招待を閉じ、左は開始画面へ。PC で検索中なら検索のまま
      return {
        left: isDesktop && screen.left === "search" ? "search" : start,
        open: null,
      };
    case "pay":
      // 開いていない招待宛ての出来事は捨てる
      if (screen.open?.invitationId !== action.invitationId) return screen;
      return {
        ...screen,
        open: { ...screen.open, pay: nextPay(screen.open.pay, action.event) },
      };
  }
}

/** U3: カメラが動くのは左がカメラのときだけ。モバイルは招待を開いていない間、PC は決済 QR を出していない間 */
function cameraOn(screen: ModelScreen, isDesktop: boolean): boolean {
  if (screen.left !== "camera") return false;
  const payQr = screen.open?.pay.mode === "shown";
  return isDesktop ? !payQr : screen.open === null;
}

/** U4: モバイルの 1 画面。招待を開いていれば招待（決済 QR 表示中なら決済 QR）、無ければ左の列 */
function mobileView(screen: ModelScreen): ModelMobileView {
  if (screen.open) return screen.open.pay.mode === "shown" ? "payqr" : "group";
  return screen.left === "camera" ? "scan" : screen.left;
}

/** 開始画面と、各操作のあとの期待値を並べる（添字 0 が開始画面） */
export function expectedUi(history: UiHistory): UiStepExpectation[] {
  let screen: ModelScreen = { left: startLeft(history.status), open: null };
  const steps: UiStepExpectation[] = [];
  const push = () =>
    steps.push({
      screen,
      camera: cameraOn(screen, history.isDesktop),
      payQrShown: screen.open?.pay.mode === "shown",
      mobileView: mobileView(screen),
    });
  push();
  for (const action of history.actions) {
    screen = nextScreen(screen, action, history.status, history.isDesktop);
    push();
  }
  return steps;
}
