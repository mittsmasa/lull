# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## プロジェクト概要

Lull（ラル）— 発表会の招待・座席・当日体験を一つに繋ぐ Web アプリケーション。管理者・出演者・ゲストの 3 ロール構成。詳細は README.md と ARCHITECTURE.md を参照。ローカル環境の構築手順は docs/local-dev-guide.md を参照。

## コマンド

```bash
pnpm dev              # Next.js 開発サーバー起動
pnpm build            # プロダクションビルド
pnpm lint             # vp check（Oxfmt + Oxlint + 型検査。next typegen 込み）
pnpm lint:fix         # vp check --fix（整形と lint の自動修正）
pnpm format           # vp fmt（Oxfmt で整形）
pnpm test             # vp test watch（watch モード）
pnpm test:unit        # unit テストを 1 回実行（db / vrt も同様）
pnpm test:oracles     # oracle テスト（@tanstack/oracles）を 1 回実行。DB を通る oracle も続けて走る。CI でも走る
pnpm oracles:gaps     # oracle の gap check（重いので CI には入れていない）
pnpm oracles:gaps:db  # DB を通る oracle の gap check（DB ファイルが一つなので直列）
pnpm storybook        # Storybook 起動（port 6006）
pnpm db:generate      # Drizzle マイグレーション生成
pnpm db:migrate       # マイグレーション実行
pnpm db:push          # スキーマをDBに直接反映
pnpm db:studio        # Drizzle Studio（DB GUI）
```

## 技術スタック

- **フレームワーク**: Next.js 16（App Router）/ React 19 / TypeScript
- **パッケージマネージャ**: pnpm
- **CSS**: Tailwind CSS v4 + shadcn/ui（new-york スタイル）
- **API**: Hono RPC を Next.js Route Handler にマウント
- **DB**: SQLite（@libsql/client / Turso）/ Drizzle ORM
- **認証**: Better Auth（Google OAuth）
- **ツールチェーン**: Vite+（`vp`）。設定は `vite.config.ts` に集約
  - **リンター/フォーマッター/型検査**: Oxlint（tsgolint で型検査も兼ねる）+ Oxfmt
  - **テスト**: Vitest（`vp test`。import は `vite-plus/test`）+ Storybook addon-vitest（Playwright ブラウザ）
  - **Git hooks**: `.vite-hooks/pre-commit`（`next typegen` → `vp staged` で `vp check --fix`）
- **CI**: GitHub Actions（lint / test）

## アーキテクチャ

```
src/
├── app/                        # Next.js App Router
│   ├── api/[[...route]]/       # Hono catch-all Route Handler
│   │   └── route.ts            # GET/POST/PUT/DELETE/PATCH → Hono
│   ├── _components/            # ページ固有コンポーネント
│   ├── layout.tsx / page.tsx
│   └── globals.css             # Tailwind CSS v4 エントリ
├── server/                     # Hono API サーバー
│   ├── index.ts                # app 定義・ルート集約・AppType エクスポート
│   └── routes/                 # 個別ルート
├── db/
│   ├── schema.ts               # Drizzle テーブル＋リレーション定義
│   └── index.ts                # DB 接続（singleton）
└── lib/
    ├── auth.ts                 # Better Auth サーバー設定
    ├── auth-client.ts          # Better Auth クライアント
    ├── rpc.ts                  # Hono RPC クライアント（hc<AppType>）
    ├── utils.ts                # cn() 等ユーティリティ
    └── fonts.ts                # フォント設定
```

### API の型安全な通信

Hono RPC を使用。サーバー側で `AppType` をエクスポートし、クライアント側で `hc<AppType>("/")` を通じて型安全に API を呼び出す。新しいルートは `src/server/routes/` に作成し、`src/server/index.ts` で `.route()` で集約する。

### DB スキーマ

`src/db/schema.ts` に Drizzle ORM で全テーブル定義。主要テーブル: users, sessions, accounts, verifications（Better Auth 管理）、events, event_members, invitations, programs, check_ins（ドメイン）。変更後は `pnpm db:generate` → `pnpm db:migrate`。

### 本番 DB マイグレーション

`drizzle.config.ts` は `TURSO_DATABASE_URL` 未設定時に `file:local.db` へフォールバックする。成功メッセージが出てもローカル DB に当たっている可能性がある。本番 Turso に対して実行するには:

```bash
vercel env pull .env.vercel-prod --environment production
eval $(grep -E '^TURSO_' .env.vercel-prod) && export TURSO_DATABASE_URL TURSO_AUTH_TOKEN
pnpm db:migrate
rm .env.vercel-prod
```

**注意点:**

- `eval` だけでは子プロセスに渡らない。`export` が必須
- worktree 内で作業している場合、`.env.vercel-prod` は worktree の cwd に pull すること（本体リポジトリ側に置いても worktree からは見えない）
- 適用結果は `turso db shell lull "PRAGMA table_info(<table>);"` で実テーブルを確認する（成功メッセージを信用しない）
- Turso CLI 未ログインの場合は `turso auth login` をユーザーに依頼する

### 認証

Better Auth + Drizzle アダプタ。`/api/auth/*` を Hono 経由で Better Auth にルーティング。セッションは DB 保存方式。

## コードスタイル（Oxfmt / Oxlint 設定）

- ダブルクォート、セミコロンあり、trailing comma あり
- インデント: スペース 2
- 行幅: 80
- import の自動整理が有効
- パスエイリアス: `@/*` → `./src/*`

## shadcn/ui

`components.json` で設定済み。RSC 対応、アイコンは @phosphor-icons/react。コンポーネント追加: `pnpm dlx shadcn@latest add <component>`（生成物は lucide-react を import するため、`@phosphor-icons/react` の対応アイコンに置換する）

## UI 動作確認（/ui-verify）

dev server は `NEXT_PUBLIC_VERCEL_ENV=preview` 付きで起動する。これにより Google OAuth がエミュレータ（mock）経由になり、実際の Google 認証なしでログインできる。

```bash
NEXT_PUBLIC_VERCEL_ENV=preview pnpm dev
```
