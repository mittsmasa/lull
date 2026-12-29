import "server-only";
import Stripe from "stripe";

let client: Stripe | null | undefined;

/**
 * E2E のときだけ、接続先を手元の偽 Stripe（e2e/fake-stripe.ts）に向ける。
 *
 * 本番では働かない。NEXT_PUBLIC_VERCEL_ENV=preview と E2E_STRIPE_PORT の両方が
 * 要り、どちらも本番には設定しない。変えられるのは port だけなので、誤って
 * 設定しても API キーが外のホストへ渡ることはない
 */
function connection(): Stripe.StripeConfig {
  if (process.env.NEXT_PUBLIC_VERCEL_ENV === "preview") {
    const port = process.env.E2E_STRIPE_PORT;
    if (port) return { protocol: "http", host: "localhost", port };
  }
  return {};
}

/**
 * Stripe SDK シングルトン。
 * STRIPE_SECRET_KEY 未設定の環境では null を返し、呼び出し側は
 * 「Stripe 無効」（事前支払いの選択肢を出さない等）として扱う。
 */
export function getStripe(): Stripe | null {
  if (client === undefined) {
    const key = process.env.STRIPE_SECRET_KEY;
    client = key ? new Stripe(key, connection()) : null;
  }
  return client;
}

/** Stripe が設定済みか（事前支払いを提供できるか） */
export function isStripeEnabled(): boolean {
  return getStripe() !== null;
}
