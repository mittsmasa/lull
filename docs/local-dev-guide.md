# ローカル開発ガイド

## セットアップ

### 1. 依存インストール

```bash
pnpm install
```

### 2. `.env.local` を作成

`.env.example` をコピーして最低限の値を埋める。

```bash
cp .env.example .env.local
```

必須の設定値:

| 変数                   | 値                           | 備考                     |
| ---------------------- | ---------------------------- | ------------------------ |
| `BETTER_AUTH_SECRET`   | 任意の文字列                 | dev 用なので適当でよい   |
| `BETTER_AUTH_URL`      | `http://localhost:3000`      |                          |
| `GOOGLE_CLIENT_ID`     | 本物の値 or `emulate-client` | エミュレータ利用時は後者 |
| `GOOGLE_CLIENT_SECRET` | 本物の値 or `emulate-secret` | 同上                     |
| `APP_PUBLIC_URL`       | `http://localhost:3000`      |                          |

### 3. DB を初期化

ローカルでは SQLite ファイル (`local.db`) が自動作成される。`TURSO_DATABASE_URL` 未設定時のデフォルト。

```bash
pnpm db:push
```

`db:push` はスキーマを DB に直接反映する（マイグレーションファイルを生成せずに済む）。ローカル開発ではこれで十分。

### 4. 開発サーバー起動

```bash
pnpm dev
```

## Google OAuth エミュレータ

本物の Google OAuth クレデンシャルがなくても、エミュレータでログインできる。

### 有効化条件

`.env.local` に以下を **両方** 設定する:

```
GOOGLE_CLIENT_ID=emulate-client
GOOGLE_CLIENT_SECRET=emulate-secret
NEXT_PUBLIC_VERCEL_ENV=preview
```

`NEXT_PUBLIC_VERCEL_ENV=preview` がないとエミュレータが有効にならない。`isPreview` 判定（`src/lib/env.ts`）がこの値を見ている。

### 動作

サインインボタンを押すと、本物の Google ログイン画面の代わりにエミュレータ画面が表示される。任意のメールアドレス・名前でログインできる。

## Stripe（事前支払い）

事前支払い（オンライン決済）機能を動かすには Stripe のテストモード API キーが必要。**未設定でもアプリは動く**（事前支払いの選択肢が表示されないだけ）。

### 環境変数

`.env.local` に以下を設定する（[Stripe ダッシュボード](https://dashboard.stripe.com/test/apikeys) のテストモードキー）:

```
STRIPE_SECRET_KEY=sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
```

`.env.local` の代わりに fnox でも管理できる（`STRIPE_SECRET_KEY` は登録済み）:

```bash
fnox set STRIPE_SECRET_KEY        # 初回のみ。隠し入力プロンプトに sk_test_... を貼る
fnox exec -- pnpm dev             # キーを環境変数として注入して起動
```

webhook 転送も `--api-key` でキーを渡せば `stripe login` は不要:

```bash
fnox exec -- sh -c 'stripe listen --forward-to localhost:3000/api/stripe/webhook --api-key "$STRIPE_SECRET_KEY"'
```

起動時に表示される `whsec_...` を `STRIPE_WEBHOOK_SECRET` として dev サーバーに渡す。

### webhook のローカル転送

決済完了の反映は webhook（`checkout.session.completed`）経由なので、ローカルでは [Stripe CLI](https://docs.stripe.com/stripe-cli) で転送する:

```bash
stripe listen --forward-to localhost:3000/api/stripe/webhook
```

起動時に表示される `whsec_...` を `STRIPE_WEBHOOK_SECRET` に設定して dev サーバーを再起動する。

### 決済完了の反映経路（webhook が届かない場合）

受領の記録（`payments` テーブル）への反映経路は 2 つあり、どちらも `recordStripeCheckoutPayment`（`src/lib/stripe-payment.ts`）を通る。冪等性は `payments.checkout_session_id` の一意制約で担保しているので、両方走っても二重記録にならない。主催者が記録を解除しても行は消さず `voided_at` を付けるだけなので、解除後に webhook が再送されても受領は復活しない。

1. **webhook**: `checkout.session.completed` / `checkout.session.async_payment_succeeded`
2. **決済完了後の確認**: Checkout から `/i/[token]?payment=success&session_id=...` に戻った直後に、招待状ページが `confirmCheckoutPayment` でセッションを直接照会して記録する。既存の未払いセッションが `complete` の状態で支払いボタンを押したときも同様に記録する

### 差額決済

請求額は保存せず常に動的算出するため、支払い後にゲストが回答を変更すると受領額との差額が生まれる。差額は「請求額 − 受領額」だけを乗せた Checkout セッションで回収し、受領は 1 回ごとに `payments` の行を**足す**（1 招待に複数の決済セッションがぶら下がる）。受領額は取消されていない行の合計（`toPaymentRecord`）。招待状ページの支払いボタンと受付の決済 QR は、どちらもこの差額を見て出し分ける。

減る方向の変更（辞退・人数減・懇親会不参加）は返金対応を伴うため、ゲスト自身の回答変更としては受け付けない（`calcChangeFloor`）。主催者の代理変更・入金済み解除で対応する。

webhook を張り忘れている / 配信に失敗している環境でも 2 の経路でゲスト側の表示は正しくなるが、**Checkout 画面を閉じて招待状に戻ってこなかったケースは 2 では拾えない**ため、本番では webhook の設定（エンドポイント URL・購読イベント・`STRIPE_WEBHOOK_SECRET`）を必ず確認すること。

- エンドポイント: `https://<本番ドメイン>/api/stripe/webhook`
- 購読イベント: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`
- 配信結果は [Stripe ダッシュボードの Webhooks](https://dashboard.stripe.com/webhooks) で確認できる（401/404/503 が並んでいれば URL か環境変数の設定漏れ）

### テストカード

テストモードでは `4242 4242 4242 4242`（有効期限・CVC は任意の未来日/数字）で決済できる。

### PayPay

Checkout ではカードに加えて PayPay を選択できる（`payment_method_types: ["card", "paypay"]`）。利用には [Stripe ダッシュボードの決済手段設定](https://dashboard.stripe.com/settings/payment_methods) で PayPay を有効化しておく必要がある（テストモード・本番それぞれで有効化する。本番は PayPay 側の審査が入る場合あり）。

**未有効のままだとセッション作成自体がエラーになり、カード決済も含めて事前支払いが使えなくなる**ので、本番へ反映する前に必ず本番アカウント側の有効化を確認すること。

テストモードでは Checkout 画面で PayPay を選ぶと決済のシミュレート画面（承認/拒否）が表示される。決済確定は `checkout.session.completed`（即時）または `checkout.session.async_payment_succeeded`（非同期確定）の webhook で反映されるため、上記の `stripe listen` を起動した状態で確認する。

## e2e テスト（Playwright）

CI（`.github/workflows/e2e.yml`）は job 内で SQLite + OAuth エミュレータ + `next start` を立てて実行する。ローカルで同じものを回すには:

```bash
# 1. 専用 DB を用意（dev 用 local.db とは別ファイル。再実行時は作り直す）
rm -f e2e-local.db* && TURSO_DATABASE_URL=file:e2e-local.db pnpm db:migrate

# 2. エミュレータ入りの本番ビルド
NEXT_PUBLIC_VERCEL_ENV=preview pnpm build

# 3. 実行（port 3000 と 3100 を使う。dev サーバーを止めるか、E2E_PORT で変える）
pnpm test:e2e
```

- サーバー起動と環境変数の注入は `playwright.config.ts` の `webServer` が行う。DB は常に `file:e2e-local.db` に固定される。動いているサーバーは再利用しないので、port が埋まっていると起動せずに止まる
- 決済は偽 Stripe（`e2e/fake-stripe.ts`）を相手にする。Stripe のキーもネットワークも要らない。反映の経路は webhook とリダイレクトの両方を確かめる
- 偽 Stripe は、本物の API や Checkout の画面が変わっても気づけない。Checkout に送る内容を変えたら、テストモードのキーで一度手で支払って確かめる

## よくあるハマりどころ

### DB 関連のエラーが出る

`.env.local` が存在しないか、DB が初期化されていない。

```bash
# .env.local があるか確認
ls -la .env.local

# DB を初期化
pnpm db:push
```

### エミュレータが動かない / 本物の Google 画面が出る

`NEXT_PUBLIC_VERCEL_ENV=preview` が `.env.local` に入っているか確認。追加した場合は dev サーバーの再起動が必要（`NEXT_PUBLIC_*` はビルド時に埋め込まれるため）。

### worktree で動かない

worktree には `.env.local` や `local.db` が共有されない（gitignore 対象のため）。worktree ごとに `.env.local` を作成し、`pnpm db:push` を実行する。

### Resend（メール送信）のエラー

`RESEND_API_KEY` 未設定でも dev では動く。実送信はせず、宛先と件名のみ `console.info` に出力される。`NODE_ENV=production` で未設定の場合のみエラーになる。
