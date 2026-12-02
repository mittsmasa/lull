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

/** `<head>` に置くスクリプト。外から値を受け取らない固定の文字列 */
export const SPLASH_GATE_SCRIPT = `try{var m=function(q){return window.matchMedia(q).matches};if((m("(display-mode: standalone)")||navigator.standalone===true)&&!m("(prefers-reduced-motion: reduce)")&&!sessionStorage.getItem("${SESSION_KEY}")){sessionStorage.setItem("${SESSION_KEY}","1");document.documentElement.setAttribute("${SPLASH_ATTR}","")}}catch(e){}`;
