// oracle テスト（@tanstack/oracles）専用の設定。gap check（oracle-gaps）が
// --config で読み、素の Vitest で走らせる。vite.config.ts の projects には入れない
// （vp test の watch に混ざらないようにするため）。
// oracle は本番コードを相対パスで import するので、"@" の alias は持たない。
export default {
  test: {
    include: ["tests/oracles/**/*.oracle.test.ts"],
    environment: "node",
  },
};
