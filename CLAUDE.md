# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## プロジェクト概要

Lull（ラル）— 発表会の招待・座席・当日体験を一つに繋ぐ Web アプリケーション。管理者・出演者・ゲストの 3 ロール構成。詳細は README.md、テーブルの定義は src/db/schema.ts を参照。ローカル環境の構築手順は docs/local-dev-guide.md を参照。

## コマンド

```bash
pnpm dev              # Next.js 開発サーバー起動
pnpm build            # プロダクションビルド
pnpm lint             # vp check（Oxfmt + Oxlint + 型検査。next typegen 込み）
pnpm lint:fix         # vp check --fix（整形と lint の自動修正）
pnpm format           # vp fmt（Oxfmt で整形）
pnpm test             # vp test watch（Storybook のテストを watch。oracle は走らない。単体・DB の観点は tests/oracles に法則として書く）
pnpm test:vrt         # Storybook のテストと VRT を 1 回実行
pnpm test:oracles     # oracle テスト（@tanstack/oracles）を 1 回実行。DB を通る oracle も続けて走る。CI でも走る
pnpm oracles:gaps     # oracle の gap check（重いので CI には入れていない）
pnpm oracles:gaps:db  # DB を通る oracle の gap check（全体。DB は worker ごとに分かれる）
pnpm oracles:gaps:db:diff  # 上のうち、main との分岐点から変えた本番の行の変異だけ。本番コードだけを変えた PR で使う
pnpm storybook        # Storybook 起動（port 6006）
pnpm db:generate      # Drizzle マイグレーション生成
pnpm db:migrate       # マイグレーション実行
pnpm db:push          # スキーマをDBに直接反映
pnpm db:studio        # Drizzle Studio（DB GUI）
```

## 技術スタック

- **フレームワーク**: Next.js 16（App Router）/ React 19 / TypeScript
- **パッケージマネージャ**: pnpm
- **CSS**: Panda CSS（設定は `panda.config.ts`）。UI 部品は `src/components/ui/` に自作
- **API**: Hono RPC を Next.js Route Handler にマウント
- **DB**: SQLite（@libsql/client / Turso）/ Drizzle ORM
- **認証**: Better Auth（Google OAuth）
- **ツールチェーン**: Vite+（`vp`）。設定は `vite.config.ts` に集約
  - **リンター/フォーマッター/型検査**: Oxlint（tsgolint で型検査も兼ねる）+ Oxfmt
  - **テスト**: Vitest（`vp test`。import は `vite-plus/test`）+ Storybook addon-vitest（Playwright ブラウザ）
  - **Git hooks**: `.vite-hooks/pre-commit`（`panda codegen` → `next typegen` → `vp staged` で `vp check --fix`）
- **CI**: GitHub Actions（lint / test）

## アーキテクチャ

```
src/
├── app/                        # Next.js App Router
│   ├── api/[[...route]]/       # Hono catch-all Route Handler
│   │   └── route.ts            # GET/POST/PUT/DELETE/PATCH → Hono
│   ├── _components/            # ページ固有コンポーネント
│   ├── layout.tsx / page.tsx
│   ├── globals.css             # 色の変数・ページ遷移の動き
│   └── reset.css               # ブラウザの既定の見た目をそろえる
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

## 繰り返した間違いと、守らせる仕組み

二度以上直した間違いだけを置く。自前の lint は `lint/lull-plugin.mjs` にあり、`pnpm lint` が手元・pre-commit・CI で同じように流す。

| ルール                                                                                                     | 守らせる仕組み                                                                                                                 |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| クライアントから Server Action を呼ぶときは `callAction(() => …)` で包み、`sent` が false のときの文を出す | lint `lull/call-action`、戻り値の型 `ActionOutcome`（`src/lib/call-action.ts`）                                                |
| 座席数で書き込みを決めるときは、同じ transaction の中で数える                                              | 型。`getConsumedSeats` は `Transaction` を必ず受け取る                                                                         |
| 招待が無効か、操作できるかは `src/lib/invitation-admin.ts` の関数で決める                                  | lint `lull/invitation-state`、oracle（guards が代理変更、invitation-admin が削除を見る。`canInvalidate` を見る oracle は無い） |
| 日時と金額の表記は `src/lib/format.ts` の関数で作る                                                        | lint `lull/use-format`、oracle（format）                                                                                       |
| union の値を足したら、すべての `switch` に分岐を足す                                                       | lint `typescript/switch-exhaustiveness-check`                                                                                  |
| gap check の対象は oracle の `owns` に書く。別のリストを作らない                                           | `scripts/oracle-gaps.mjs` が `owns` から作る                                                                                   |
| コードを写した説明の文書を作らない。構成はこのファイル、テーブルは `src/db/schema.ts` に置く               | なし（判断が要る）                                                                                                             |

- 同じ間違いをまた直したら、その変更の中で仕組みを足し、この表に行を足す。表にあるのに仕組みが無い行なら、仕組みを足す
- 間違いが起こりえなくなったら、行を消す
- 例外は、人の承認を得てから、その行に理由と期限を書く: `// oxlint-disable-next-line lull/use-format -- 理由（期限 YYYY-MM-DD、承認 名前）`

## スタイルと UI 部品

- スタイルは `css({ … })` で書く。使える値と短い書き方（`px`、`bg`、`size` など）は `panda.config.ts` に全部ある。Panda のプリセットは使っていない
- `src/styled-system/` は `panda codegen` の生成物で、git には入れない。`pnpm install` と、`dev`、`build`、`lint`、`test`、`storybook` の各コマンドが作り直す
- 値は、ビルド時に読み取れる形で直に書く。`css({ w: width })` のように変数を渡すと CSS が出ない。実行時に決まる値は `style` で渡す
- あとから画面幅ごとの値を重ねる相手は、`{ base: … }` で書く。`css({ px: "4" }, { px: { md: "8" } })` は `md` 未満の余白が消える。`css({ px: { base: "4" } }, { px: { md: "8" } })` なら残る
- `calc()` の `+` と `-` の前後には空白を入れる。無いと式ごと無効になる
- `src/components/ui/` の部品は `className` と `style` を受け取らない。見た目を変えたいときは、部品に variant を足して呼び出し側で選ぶ。置き場所の余白や幅は、包む要素に書く
- 部品を足すときは、同じフォルダに操作の story を書く。アイコンは @phosphor-icons/react を使う

## UI 動作確認（/ui-verify）

dev server は `NEXT_PUBLIC_VERCEL_ENV=preview` 付きで起動する。これにより Google OAuth がエミュレータ（mock）経由になり、実際の Google 認証なしでログインできる。

```bash
NEXT_PUBLIC_VERCEL_ENV=preview pnpm dev
```

<!-- BEGIN @tanstack/oracles (template 4) -->

## Oracle tests

This repository tests its design with `@tanstack/oracles`. An oracle
captures the code's design as laws and enforces them against an independent
model. Work oracle first, production second.

**Who owns what.** The laws belong to the people who maintain this
repository: what the code promises, the authority for each promise, and its
limits. Propose a law, but do not adopt or change one without their
approval. The production code that the oracles own is yours. Whenever you
change it, do a good job, not a minimal or lazy one: the fast, small,
elegant version, as an optimizing compiler for the oracle would write it.
Anything that keeps every oracle passing is allowed, so a big refactor is
fine when it makes the code better; the oracle is the review. Keep it in
proportion to the task: improve the code the work touches, and when you see
a larger win elsewhere, offer it instead of turning the task into a long
optimization project.

**How the work goes.**

- **Probe first.** Before you propose anything, call the real code with
  small scripts and show what they print. Every law and every finding comes
  with a probe that can be rerun.
- **Propose the laws, then build only the approved ones.** Each law is a
  "For every …" sentence with where its promise is written: the docs, a
  test, or a maintainer's decision. A question nobody has decided is fine:
  state it as a limit.
- **Red first, like TDD, but the oracle goes red.** A bug becomes a law and
  a history that fail on the unchanged code. Then fix production at once,
  and show the run going green.
- **Never weaken or quarantine an oracle:** no skip, no `test.fails`, no
  loosened expectation, no switch that turns a check off.
- **Build the strongest model the laws need.** Compare every observable
  result they speak about. The model states the rule a user relies on,
  never the code's algorithm, even when the docs describe that algorithm.
  Give each law a calibration: a wrong answer the check must reject.
- **Run the oracles only through the gap check, never Vitest alone.** It
  prints each test file's result first, then each gap as it is judged, and
  ends with one `oracle-gaps: done` line. A run
  can take minutes: start it in the background with output to a log at a
  path of its own (never a fixed path under `/tmp`), and read the new lines
  every few seconds, acting on a failure first. Stop a
  run only by the process ID you recorded, never by name.
- **Green is not done.** A gap is a change to the owned code that no law
  notices. There are no equivalent mutants: never call one equivalent.
  Widen the histories or the check until the oracle sees it, and keep going
  until a bug or a design question turns up.
- **Report classes of bugs:** the rule broken, and the measured share of
  generated inputs that break it. Never call one minor.

**Skills.**

- To explore an area of the code (or the whole repository), find where an
  oracle would help, or propose a new one, read
  `node_modules/@tanstack/oracles/skills/oracles-explore/SKILL.md` in full
  and follow it.
- Before you create or change an oracle, or change production code that an
  oracle owns, read `node_modules/@tanstack/oracles/skills/oracles-design/SKILL.md`
  in full and follow it.
- Before you review oracle work, read
  `node_modules/@tanstack/oracles/skills/oracles-review/SKILL.md` in full.
- Before you act on review findings, read
  `node_modules/@tanstack/oracles/skills/oracles-evaluate-review/SKILL.md` in
  full.
- Lint each oracle file and each changed production file after you edit it.
  Fix every report. Do not disable a rule.
- Typecheck each oracle file after you edit it (Vitest strips types without
  checking them).
- Oracle files: `tests/oracles/**/*.oracle.test.ts`. Gap check: `pnpm oracles:gaps`.
- Oracles that go through the test DB: `tests/oracles/**/*.oracle.db.test.ts`
  (config `vitest.oracle.db.config.ts`). Gap check: when
  only production code changed, `pnpm oracles:gaps:db:diff` (only mutants on
  production lines changed since the branch left `main`); when an oracle
  changed, or for the whole set, `pnpm oracles:gaps:db`. Each
  worker process gets its own test DB, so the check runs in parallel.

<!-- END @tanstack/oracles -->

### DB を通る oracle を速く保つ

gap check は変異 1 件ごとに oracle を流すので、driver の無駄は件数分だけ効く。`tests/oracles/**/*.oracle.db.test.ts` を足す・変えるときは次を守る。

- 法則ごとに、その法則が比べる値の読み取りだけを流す。複数の法則で driver を共有するときは、流す読み取りと比べる値を同じ表から作る（例: `queries.oracle.db.test.ts` の `driveAndCheck`）。種類のリストを別に手書きしない
- 速くするために、比べる値・履歴・`runs` を減らさない。それは oracle を弱めることになる
- 本番コードだけを変えたら `pnpm oracles:gaps:db:diff` を流す。oracle（driver・check・モデル・履歴）を変えたら `pnpm oracles:gaps:db` を流す。`:diff` は本番の変更行しか見ないので、oracle だけの変更では判定が 0 件になる。gap と時間は PR に書く
