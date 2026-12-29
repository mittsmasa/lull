// 決済 E2E 用の偽 Stripe。playwright.config.ts の webServer が起動する。
//
// アプリが使う Checkout の API（作成・取得・失効）と、支払い画面、署名付きの
// webhook だけを持つ。Stripe の実際の画面には触れないので、画面の変更や
// 実行する国で結果が変わらない。
//
// - 知らないパラメータは 400 で断る。アプリが送る内容を変えたら、本物の Stripe
//   （sandbox）で通ることを確かめてから KNOWN_PARAMS に足す
// - webhook は自動では送らない。届く順番と、届かない場合をテストが決める
import { randomUUID } from "node:crypto";
import { createServer, type ServerResponse } from "node:http";
import Stripe from "stripe";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} が未設定です`);
  return value;
}

const PORT = Number(requireEnv("E2E_STRIPE_PORT"));
const SECRET_KEY = requireEnv("STRIPE_SECRET_KEY");
const WEBHOOK_SECRET = requireEnv("STRIPE_WEBHOOK_SECRET");
const WEBHOOK_URL = requireEnv("E2E_WEBHOOK_URL");

const stripe = new Stripe(SECRET_KEY);

type Session = Pick<
  Stripe.Checkout.Session,
  | "id"
  | "object"
  | "livemode"
  | "mode"
  | "status"
  | "payment_status"
  | "currency"
  | "amount_total"
  | "metadata"
  | "success_url"
  | "cancel_url"
  | "url"
>;

const sessions = new Map<string, Session>();

/** 受け付けるパラメータ。配列の添字は [] に読み替えて比べる */
const KNOWN_PARAMS = new Set([
  "mode",
  "allowed_payment_method_types[]",
  "line_items[][price_data][currency]",
  "line_items[][price_data][product_data][name]",
  "line_items[][price_data][unit_amount]",
  "line_items[][quantity]",
  "metadata[invitationId]",
  "success_url",
  "cancel_url",
  "customer_email",
]);

/** JPY の決済の下限（Stripe が実際に断る額） */
const MIN_AMOUNT_JPY = 50;

class StripeError extends Error {
  status: number;
  code: string | undefined;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function positiveInteger(params: URLSearchParams, key: string): number {
  const value = Number(params.get(key));
  if (!Number.isInteger(value) || value <= 0) {
    throw new StripeError(400, `Invalid positive integer: ${key}`);
  }
  return value;
}

function createSession(params: URLSearchParams): Session {
  for (const key of params.keys()) {
    if (!KNOWN_PARAMS.has(key.replace(/\[\d+\]/g, "[]"))) {
      throw new StripeError(
        400,
        `Received unknown parameter: ${key}`,
        "parameter_unknown",
      );
    }
  }
  if (params.get("mode") !== "payment") {
    throw new StripeError(400, "mode must be payment");
  }
  const successUrl = params.get("success_url");
  if (!successUrl) throw new StripeError(400, "Missing success_url");

  let total = 0;
  let count = 0;
  while (params.has(`line_items[${count}][quantity]`)) {
    const item = `line_items[${count}]`;
    if (params.get(`${item}[price_data][currency]`) !== "jpy") {
      throw new StripeError(400, `${item}: currency must be jpy`);
    }
    if (!params.get(`${item}[price_data][product_data][name]`)) {
      throw new StripeError(400, `${item}: missing product name`);
    }
    total +=
      positiveInteger(params, `${item}[price_data][unit_amount]`) *
      positiveInteger(params, `${item}[quantity]`);
    count += 1;
  }
  if (count === 0) throw new StripeError(400, "Missing line_items");
  if (total < MIN_AMOUNT_JPY) {
    throw new StripeError(400, "Amount too small", "amount_too_small");
  }

  const id = `cs_test_${randomUUID().replaceAll("-", "")}`;
  const invitationId = params.get("metadata[invitationId]");
  const session: Session = {
    id,
    object: "checkout.session",
    livemode: false,
    mode: "payment",
    status: "open",
    payment_status: "unpaid",
    currency: "jpy",
    amount_total: total,
    metadata: invitationId ? { invitationId } : {},
    success_url: successUrl,
    cancel_url: params.get("cancel_url"),
    url: `http://localhost:${PORT}/pay/${id}`,
  };
  sessions.set(id, session);
  return session;
}

function findSession(id: string): Session {
  const session = sessions.get(id);
  if (!session) {
    throw new StripeError(
      404,
      `No such checkout.session: ${id}`,
      "resource_missing",
    );
  }
  return session;
}

function close(session: Session, status: "complete" | "expired"): Session {
  if (session.status !== "open") {
    throw new StripeError(
      400,
      `Only open sessions can be changed. This Session is ${session.status}`,
    );
  }
  session.status = status;
  session.url = null;
  if (status === "complete") session.payment_status = "paid";
  return session;
}

/** checkout.session.completed を署名付きでアプリに送り、アプリの応答の番号を返す */
async function deliverWebhook(session: Session): Promise<number> {
  const payload = JSON.stringify({
    id: `evt_${randomUUID().replaceAll("-", "")}`,
    object: "event",
    livemode: false,
    type: "checkout.session.completed",
    data: { object: session },
  });
  const signature = await stripe.webhooks.generateTestHeaderStringAsync({
    payload,
    secret: WEBHOOK_SECRET,
  });
  const res = await fetch(WEBHOOK_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "stripe-signature": signature,
    },
    body: payload,
  });
  return res.status;
}

function payPage(session: Session): string {
  const body =
    session.status === "open"
      ? `<p>合計 ${session.amount_total} 円</p>
<form method="post"><button>支払う</button></form>
<a href="${session.cancel_url?.replaceAll("&", "&amp;")}">戻る</a>`
      : "<p>この決済ページは使えません</p>";
  return `<!doctype html><html lang="ja"><meta charset="utf-8"><title>偽 Stripe</title><h1>偽 Stripe</h1>${body}</html>`;
}

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

const server = createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url ?? "/", `http://localhost:${PORT}`);
    const [area, ...rest] = pathname.slice(1).split("/");
    const route = `${req.method} /${area}`;

    // Playwright の起動待ち
    if (route === "GET /") return json(res, 200, { ok: true });

    // ゲストが開く支払い画面
    if (area === "pay") {
      const session = findSession(rest[0] ?? "");
      if (req.method === "POST") {
        close(session, "complete");
        const location = session.success_url?.replace(
          "{CHECKOUT_SESSION_ID}",
          session.id,
        );
        res.writeHead(303, { location }).end();
        return;
      }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(payPage(session));
      return;
    }

    // テストからの操作（本物の Stripe には無い）
    if (route === "POST /_test" && rest[0] === "webhook") {
      const status = await deliverWebhook(findSession(rest[1] ?? ""));
      return json(res, 200, { status });
    }
    if (route === "GET /_test" && rest[0] === "latest") {
      return json(res, 200, [...sessions.values()].at(-1) ?? null);
    }

    // Stripe API
    if (pathname.startsWith("/v1/checkout/sessions")) {
      if (req.headers.authorization !== `Bearer ${SECRET_KEY}`) {
        throw new StripeError(401, "Invalid API Key provided");
      }
      const [, , id, action] = rest;
      if (req.method === "POST" && !id) {
        let form = "";
        for await (const chunk of req) form += chunk;
        return json(res, 200, createSession(new URLSearchParams(form)));
      }
      if (req.method === "GET" && id && !action) {
        return json(res, 200, findSession(id));
      }
      if (req.method === "POST" && id && action === "expire") {
        return json(res, 200, close(findSession(id), "expired"));
      }
    }
    throw new StripeError(
      404,
      `Unrecognized request: ${req.method} ${pathname}`,
    );
  } catch (err) {
    const known = err instanceof StripeError;
    if (!known) console.error("[fake-stripe]", err);
    json(res, known ? err.status : 500, {
      error: {
        type: "invalid_request_error",
        message: known ? err.message : "fake-stripe internal error",
        code: known ? err.code : undefined,
      },
    });
  }
});

server.listen(PORT, "localhost");
