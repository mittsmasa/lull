import path from "node:path";
import { fileURLToPath } from "node:url";
import { storybookTest } from "@storybook/addon-vitest/vitest-plugin";
import { vrt } from "storybook-addon-vrt/vitest-plugin";
import { defineConfig } from "vite-plus";
import { playwright } from "vite-plus/test/browser-playwright";

const dirname =
  typeof __dirname !== "undefined"
    ? __dirname
    : path.dirname(fileURLToPath(import.meta.url));

// fmt と lint で共通の除外。git ignore 済みのものは別途除外される
const ignorePatterns = [
  ".claude/**",
  ".mcp.json",
  ".workflow/**",
  "storybook-static/**",
  "pnpm-lock.yaml",
  // drizzle-kit の生成物。再生成のたびに整形差分が出るため触らない
  "drizzle/meta/**",
];

export default defineConfig({
  staged: {
    "*": "vp check --fix",
  },
  fmt: {
    ignorePatterns,
    printWidth: 80,
    tabWidth: 2,
    useTabs: false,
    endOfLine: "lf",
    singleQuote: false,
    semi: true,
    trailingComma: "all",
    arrowParens: "always",
    sortImports: { newlinesBetween: false },
    sortPackageJson: false,
  },
  lint: {
    ignorePatterns,
    plugins: ["eslint", "typescript", "react", "nextjs", "jsx-a11y"],
    jsPlugins: [
      { name: "vite-plus", specifier: "vite-plus/oxlint-plugin" },
      { name: "lull", specifier: "./lint/lull-plugin.mjs" },
    ],
    rules: {
      "vite-plus/prefer-vite-plus-imports": "error",
      // Biome の recommended で止めていたもの。Oxlint の既定では有効にならない
      "react/no-danger": "error",
      "react/no-array-index-key": "error",
      // 値を足したのに分岐を足し忘れる間違いを、二度以上直した。
      // default があっても、書いていない値があれば落とす
      "typescript/switch-exhaustiveness-check": [
        "error",
        { considerDefaultExhaustiveForUnions: false },
      ],
    },
    overrides: [
      {
        // 二度以上直した間違いを止める自前のルール。tests/ は、oracle が action を
        // 直接呼んで確かめるため対象にしない
        files: ["src/**"],
        rules: {
          "lull/call-action": "error",
          "lull/invitation-state": "error",
          "lull/use-format": "error",
        },
      },
      {
        // oracle のモデルが本番コードを流用すると、本番と同じ誤りを写して
        // 差分が出なくなる。モデルからの本番 import を禁止する
        files: ["tests/oracles/**/*.oracle.model.ts"],
        rules: {
          "no-restricted-imports": [
            "error",
            {
              patterns: [
                {
                  group: ["@/**", "**/src/**"],
                  message:
                    "oracle のモデルは本番コード（src/）を import しない。法則から独立に書く",
                },
              ],
            },
          ],
        },
      },
    ],
    options: {
      typeAware: true,
      typeCheck: true,
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(dirname, "src"),
    },
  },
  test: {
    // 単体・DB のテストは oracle（vitest.oracle*.config.ts）に置き換えた
    projects: [
      // Storybook テスト（ブラウザ環境）
      {
        extends: true,
        plugins: [
          storybookTest({ configDir: path.join(dirname, ".storybook") }),
          vrt(),
        ],
        test: {
          name: "storybook",
          // storybook-addon-vrt はスクリーンショットを server.commands.writeFile で
          // 保存する。@storybook/addon-vitest 11 はブラウザプロジェクトの
          // allowWrite を明示されない限り false にするため、書き込みだけ許可する。
          // exec（CDP・スナップショット評価）は使わないので既定の false のまま
          api: { allowWrite: true },
          browser: {
            enabled: true,
            headless: true,
            provider: playwright({
              contextOptions: { reducedMotion: "reduce" },
            }),
            instances: [{ browser: "chromium" }],
            commands: {
              // ポインタをビューポート外へ退避させる。headless chromium は
              // 仮想ポインタを原点に持つため、原点に重なるストーリーが
              // :hover 状態のまま描画・撮影されることがある（CI の Linux で
              // event-card が hover:bg-accent/50 で撮れていた）。
              // setupFiles の beforeEach から毎テスト呼ぶ
              resetPointer: async ({ page }) => {
                await page.mouse.move(-1, -1);
              },
            },
          },
          setupFiles: [".storybook/vitest.setup.ts"],
        },
      },
    ],
  },
});
