// oracle テスト（@tanstack/oracles）専用の設定。gap check（oracle-gaps）が
// --config で読み、素の Vitest で走らせる。vite.config.ts の projects には入れない
// （vp test の watch に混ざらないようにするため）。
// oracle は本番コードを相対パスで import する。本番コードどうしは "@" で import
// し合う（event-home.ts、メールの文面が "@/lib/format" を使う等）ので、"@" の
// alias だけは持つ。
// package.json の test:oracles / oracles:gaps は TZ=UTC LANG=de_DE.UTF-8 で起動する。
// TZ もロケールも実行中には替えられない（worker スレッドは process.env.TZ を見ない）。
// UTC は SSR の TZ、de_DE は既定の区切りが "." なので、JST やロケールを明示しない
// 書式が落ちる。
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
