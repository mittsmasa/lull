// DB を通る oracle テスト（@tanstack/oracles）の設定。tests/db/setup.ts で
// worker ごとに test DB（.test-db-oracle/<pid>-<threadId>）を作る。gap check（oracle-gaps）は
// test.projects を持つ config を断るので、vitest.oracle.config.ts とは別の config にする。
// gap check は --pool forks で走らせる。スレッドだと libsql のロックを取り合って遅くなる。
import path from "node:path";
import { fileURLToPath } from "node:url";

const dirname = path.dirname(fileURLToPath(import.meta.url));

export default {
  resolve: {
    alias: {
      "@": path.resolve(dirname, "src"),
      "server-only": path.resolve(dirname, "tests/db/__mocks__/server-only.ts"),
    },
  },
  test: {
    include: ["tests/oracles/**/*.oracle.db.test.ts"],
    environment: "node",
    setupFiles: ["tests/db/setup.ts"],
    env: { TEST_DB_DIR: ".test-db-oracle" },
    maxWorkers: 1,
    isolate: false,
    fileParallelism: false,
  },
};
