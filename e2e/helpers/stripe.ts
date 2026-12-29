import { type APIRequestContext, expect } from "@playwright/test";

// 偽 Stripe（e2e/fake-stripe.ts）の起動設定と、テストからの操作

const APP_PORT = Number(process.env.E2E_PORT ?? 3000);
export const FAKE_STRIPE_PORT = Number(
  process.env.E2E_STRIPE_PORT ?? APP_PORT + 100,
);
export const FAKE_STRIPE_URL = `http://localhost:${FAKE_STRIPE_PORT}`;

// アプリと偽 Stripe に同じ値を渡す。shell や .env.local に本物のキーが
// 入っていても、E2E では必ずこの値になる
export const FAKE_STRIPE_ENV = {
  E2E_STRIPE_PORT: String(FAKE_STRIPE_PORT),
  STRIPE_SECRET_KEY: "sk_test_e2e_fake",
  STRIPE_WEBHOOK_SECRET: "whsec_e2e_fake",
};

/** 支払い画面の URL から Checkout セッションの ID を取り出す */
export function sessionIdOf(payUrl: string): string {
  const id = new URL(payUrl).pathname.match(/^\/pay\/(cs_\w+)$/)?.[1];
  if (!id) throw new Error(`支払い画面の URL ではありません: ${payUrl}`);
  return id;
}

/** 決済完了の webhook をアプリに届け、アプリが 200 で受け取ったことを確かめる */
export async function deliverWebhook(
  request: APIRequestContext,
  sessionId: string,
) {
  const res = await request.post(
    `${FAKE_STRIPE_URL}/_test/webhook/${sessionId}`,
  );
  expect(await res.json()).toEqual({ status: 200 });
}

/** 招待状に戻らずに支払いだけを終える（支払い直後に画面を閉じた場合） */
export async function payWithoutReturning(
  request: APIRequestContext,
  payUrl: string,
) {
  const res = await request.post(payUrl, { maxRedirects: 0 });
  expect(res.status()).toBe(303);
}

/** 最後に作られた支払い画面の URL（受付の決済 QR の中身） */
export async function latestPayUrl(
  request: APIRequestContext,
): Promise<string> {
  const res = await request.get(`${FAKE_STRIPE_URL}/_test/latest`);
  const session: { url: string | null } | null = await res.json();
  if (!session?.url) throw new Error("支払える決済がありません");
  return session.url;
}
