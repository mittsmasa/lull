// oracle テスト（@tanstack/oracles）専用の設定。gap check（oracle-gaps）が
// --config で読み、素の Vitest で走らせる。vite.config.ts の projects には入れない
// （vp test の watch に混ざらないようにするため）。
// oracle は本番コードを相対パスで import する。本番コードどうしは "@" で import
// し合う（event-home.ts など）ので、"@" の alias だけは持つ。
import path from "node:path";
import { fileURLToPath } from "node:url";

const dirname = path.dirname(fileURLToPath(import.meta.url));

export default {
  resolve: {
    alias: { "@": path.resolve(dirname, "src") },
  },
  test: {
    include: ["tests/oracles/**/*.oracle.test.ts"],
    environment: "node",
  },
};
