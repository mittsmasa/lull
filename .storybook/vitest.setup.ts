import { beforeEach } from "vite-plus/test";
import { server } from "vite-plus/test/browser";

declare module "vitest/internal/browser" {
  interface BrowserCommands {
    resetPointer: () => Promise<void>;
  }
}

// ストーリーを描画する前に実ポインタをビューポート外へ出す。
// headless chromium の仮想ポインタは原点にあり、原点に重なるストーリーは
// :hover が当たったまま描画される。VRT の撮影がポインタ位置に左右されると
// 環境ごとに違うスクリーンショットになるため、毎テストの先頭で揃える。
// コマンドの実体は vite.config.ts の browser.commands.resetPointer
beforeEach(async () => {
  await server.commands.resetPointer();
});
