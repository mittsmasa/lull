import { Suspense, ViewTransition } from "react";

/**
 * ページの移り変わりの型。`<Link transitionTypes={[...]}>` に渡し、
 * globals.css の `::view-transition-*(.型)` が動きを決める
 */
/** 管理のタブとサイドナビ。同じ発表会の別の面へ移る */
export const SWAP = "swap";
/** 発表会の一覧からホームへ入る */
export const NAV_FORWARD = "nav-forward";
/** ホームから発表会の一覧へ戻る */
export const NAV_BACK = "nav-back";

/**
 * 移り変わりのあいだ止めておく部品の名前（viewTransitionName）。
 * globals.css の `::view-transition-*(lull-topbar)` などと同じ文字列にする
 */
export const ANCHOR = {
  topBar: "lull-topbar",
  tabBar: "lull-tabbar",
  sideNav: "lull-sidenav",
} as const;

/** 骨格から中身への受け渡しのクラス（型ではなく Suspense が起こす） */
const REVEAL = "lull-reveal";
const REVEAL_OUT = "lull-reveal-out";

const BY_TYPE = {
  [SWAP]: SWAP,
  [NAV_FORWARD]: NAV_FORWARD,
  [NAV_BACK]: NAV_BACK,
  default: "none",
};

/**
 * Suspense の代わりに使う。骨格は 120ms で消え、中身は 180ms で現れる（opacity だけ）。
 * React は骨格を出してから 300ms は中身に差し替えない。骨格の見た目は 400ms 待ってから出るので
 * （LoadingRegion）、それより早く届いた中身では骨格は見えない。
 * 型の付いた移動や保存のあとの再描画では動かない
 */
export function PageReveal({
  fallback,
  children,
}: {
  /** 読み込み中に出す骨格 */
  fallback: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <ViewTransition exit={REVEAL_OUT} default="none">
          {fallback}
        </ViewTransition>
      }
    >
      <ViewTransition enter={REVEAL} default="none">
        {children}
      </ViewTransition>
    </Suspense>
  );
}

/**
 * ページの外側を包む。型（SWAP、NAV_FORWARD、NAV_BACK）の付いた移動のときだけ、
 * 出ていくページと入るページを動かす。型の無い移動（ブラウザの戻る、refresh）では動かない。
 *
 * 置き場所は、移動で差し込まれる・外される DOM のいちばん外側にする。
 * 新しく差し込まれた DOM の下にある ViewTransition は enter・exit を起こさないため。
 * - 同じ layout の中での移動（タブ）: 各 page.tsx の中
 * - layout ごと入れ替わる移動（発表会の一覧 ⇄ 発表会の中）: その layout の外側
 */
export function PageTransition({ children }: { children: React.ReactNode }) {
  return (
    <ViewTransition enter={BY_TYPE} exit={BY_TYPE} default="none">
      {children}
    </ViewTransition>
  );
}
