/**
 * 起動のスプラッシュを出すかどうかを、最初の描画より前に決める。
 * ホーム画面から起動したアプリ（standalone）の、そのセッションで最初の 1 回だけ出す。
 * ブラウザでのリロードやタブ、reduced-motion では出さない。
 *
 * 描画のあとにクライアントで決めると、ページが見えてからスプラッシュがかぶさってちらつくため、
 * `<head>` のスクリプトで `<html>` に印を付け、スプラッシュは印があるときだけ CSS で見せる。
 */

/** `<html>` に付ける印の属性 */
export const SPLASH_ATTR = "data-splash";

const SESSION_KEY = "lull-splash-shown";

export type SplashEnv = {
  /** ホーム画面から起動したアプリとして開いている */
  standalone: boolean;
  /** prefers-reduced-motion: reduce */
  reducedMotion: boolean;
  /** このセッションですでに出した */
  shownThisSession: boolean;
};

/**
 * スプラッシュを出すか。`<head>` のスクリプトに文字列として埋め込むので、
 * 外の変数や import を使わず、引数だけで決める
 */
export function shouldShowSplash(env: SplashEnv): boolean {
  return env.standalone && !env.reducedMotion && !env.shownThisSession;
}

/** `<head>` に置くスクリプト。外から値を受け取らない固定の文字列 */
export const SPLASH_GATE_SCRIPT = `try{var m=function(q){return window.matchMedia(q).matches};if((${shouldShowSplash.toString()})({standalone:m("(display-mode: standalone)")||navigator.standalone===true,reducedMotion:m("(prefers-reduced-motion: reduce)"),shownThisSession:!!sessionStorage.getItem("${SESSION_KEY}")})){sessionStorage.setItem("${SESSION_KEY}","1");document.documentElement.setAttribute("${SPLASH_ATTR}","")}}catch(e){}`;
