import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { threadId } from "node:worker_threads";
import { beforeEach, vi } from "vite-plus/test";

// DB の oracle（vitest.oracle.db.config.ts）は別の置き場所を渡し、db テストと
// 同じファイルを取り合わないようにする。未設定なら db テストの既定のまま
// gap check は複数の worker（プロセスかスレッド）を同時に走らせるので、置き場所を worker ごとに分ける
const TEST_DB_ROOT = process.env.TEST_DB_DIR ?? ".test-db";
const TEST_DB_DIR = `${TEST_DB_ROOT}/${process.pid}-${threadId}`;
const TEST_DB_PATH = `${TEST_DB_DIR}/test.db`;

function isRunning(pid: number) {
  if (Number.isNaN(pid)) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

// setupFiles はテストファイルごとに再実行されるため、
// DB 削除と migrate は worker（プロセス）単位で 1 度だけ走らせる。
const initFlag = "__lull_test_db_initialized";
const alreadyInitialized = (globalThis as Record<string, unknown>)[initFlag];

if (!alreadyInitialized) {
  mkdirSync(TEST_DB_ROOT, { recursive: true });
  // worker は終了の処理を待たずに止められるので、終わったプロセスの DB は次の実行で消す
  for (const name of readdirSync(TEST_DB_ROOT)) {
    if (!isRunning(Number.parseInt(name, 10))) {
      rmSync(`${TEST_DB_ROOT}/${name}`, { recursive: true, force: true });
    }
  }
  rmSync(TEST_DB_DIR, { recursive: true, force: true });
  mkdirSync(TEST_DB_DIR, { recursive: true });
  (globalThis as Record<string, unknown>)[initFlag] = true;
}

process.env.TURSO_DATABASE_URL = `file:${TEST_DB_PATH}`;
process.env.TURSO_AUTH_TOKEN = "";

// Next.js / 認証ランタイムの差し替え。
// Server Action から呼ばれる next/cache, next/navigation, @/lib/session を
// テスト中に動かすため、最小限の no-op / 例外スロー実装に置き換える。
vi.mock("next/cache", () => ({
  // 呼び出しを globalThis に記録し、oracle（checkin.oracle.db.test.ts の R5）が読む。
  // vi.fn() にしないのは、sendMail と同じく vi.mock のインスタンスがテストファイルごとに
  // 分かれ、先に読み込んだファイルのインスタンスが使われるため
  revalidatePath: (path: string, type?: string) => {
    const g = globalThis as { __revalidated?: string[] };
    g.__revalidated ??= [];
    g.__revalidated.push(type ? `${path} (${type})` : path);
  },
  revalidateTag: () => {},
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

// Server Action 内で next/server の `after` を使うが、テストはリクエスト
// スコープを持たないため本物を呼ぶと throw する。コールバックを安全に
// 実行できる no-op 相当に差し替える。
// 実行中の Promise は globalThis に積み、完了を待ちたいテストは
// helpers/after.ts の flushAfter() を使う（時間待ちに頼らないため）
vi.mock("next/server", () => ({
  after: (fn: () => unknown | Promise<unknown>) => {
    const g = globalThis as { __afterTasks?: Promise<unknown>[] };
    g.__afterTasks ??= [];
    g.__afterTasks.push(
      Promise.resolve()
        .then(() => fn())
        .catch(() => {}),
    );
  },
}));

// メール送信ユーティリティはテスト中は送信せず、送信内容を globalThis に記録する。
//
// 記録先を vi.fn() の呼び出し履歴ではなく globalThis にしているのは、
// db プロジェクトが isolate: false でモジュールキャッシュを共有する一方、
// vi.mock のインスタンスはテストファイルごとに分かれるため。
// 「テスト対象が別ファイル経由で呼んだ sendMail」を呼び出し元のファイルから
// 観測するには、インスタンスに依存しない記録先が要る。
// 検証は helpers/mail.ts の sentMails() / clearSentMails() を使う
vi.mock("@/lib/mailer", () => ({
  sendMail: async (input: { to: string; subject: string; text: string }) => {
    const g = globalThis as { __sentMails?: unknown[] };
    g.__sentMails ??= [];
    g.__sentMails.push(input);
  },
  MailerConfigError: class MailerConfigError extends Error {},
}));

// Stripe SDK の差し替え。__mockSession と同じグローバル制御パターン。
// 未設定（デフォルト）は「Stripe 無効」= 実環境の env 未設定時と同じ挙動
vi.mock("@/lib/stripe", () => ({
  getStripe: () =>
    (globalThis as { __mockStripe?: unknown }).__mockStripe ?? null,
  isStripeEnabled: () =>
    Boolean((globalThis as { __mockStripe?: unknown }).__mockStripe),
}));

vi.mock("@/lib/session", () => ({
  getSession: async () => {
    return (globalThis as { __mockSession?: unknown }).__mockSession ?? null;
  },
  requireSession: async (returnTo?: string) => {
    const s = (globalThis as { __mockSession?: unknown }).__mockSession;
    if (!s) {
      const target = returnTo
        ? `/?returnTo=${encodeURIComponent(returnTo)}`
        : "/";
      throw new Error(`REDIRECT:${target}`);
    }
    return s;
  },
  validateReturnTo: (v: string | string[] | undefined) => {
    const value = Array.isArray(v) ? v[0] : v;
    if (value?.startsWith("/") && !value.startsWith("//")) return value;
    return "/events";
  },
}));

const migrateFlag = "__lull_test_db_migrated";
if (!(globalThis as Record<string, unknown>)[migrateFlag]) {
  const { migrate } = await import("drizzle-orm/libsql/migrator");
  const { db } = await import("@/db");
  // テスト用 DB は毎回作り直すので、停電に備えたディスクへの確定（fsync）を待たない。
  // PRAGMA は接続ごとに効く。client が持てる接続の上限（既定の concurrency = 20）まで
  // 同時に呼び、すべての接続に設定する
  for (const pragma of ["synchronous = OFF", "journal_mode = MEMORY"]) {
    await Promise.all(
      Array.from({ length: 20 }, () => db.$client.execute(`PRAGMA ${pragma}`)),
    );
  }
  await migrate(db, { migrationsFolder: "./drizzle" });
  (globalThis as Record<string, unknown>)[migrateFlag] = true;
}

beforeEach(async () => {
  (globalThis as { __mockSession?: unknown }).__mockSession = null;
  const { resetDb } = await import("./reset");
  await resetDb();
});
