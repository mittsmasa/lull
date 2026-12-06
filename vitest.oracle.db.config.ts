// DB を通る oracle テスト（@tanstack/oracles）の設定。tests/db/setup.ts で
// test DB（.test-db-oracle）を作り、直列で走らせる。gap check（oracle-gaps）は
// test.projects を持つ config を断るので、vitest.oracle.config.ts とは別の config にする。
// DB ファイルは一つなので、gap check も --contexts 1 で直列に走らせる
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
