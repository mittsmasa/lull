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
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: {
      "vite-plus/prefer-vite-plus-imports": "error",
      // Biome の recommended で止めていたもの。Oxlint の既定では有効にならない
      "react/no-danger": "error",
      "react/no-array-index-key": "error",
    },
    overrides: [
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
    projects: [
      // ユニットテスト（Node.js 環境）
      {
        extends: true,
        test: {
          name: "unit",
          include: ["src/**/*.test.{ts,tsx}"],
          exclude: ["src/lib/queries/**/*.test.ts"],
          environment: "node",
        },
      },
      // DB を含むテスト（Node.js 環境、直列実行、test DB に向ける）
      {
        extends: true,
        resolve: {
          alias: {
            "server-only": path.resolve(
              dirname,
              "tests/db/__mocks__/server-only.ts",
            ),
          },
        },
        test: {
          name: "db",
          include: ["tests/db/**/*.test.ts", "src/lib/queries/**/*.test.ts"],
          environment: "node",
          setupFiles: ["tests/db/setup.ts"],
          maxWorkers: 1,
          // setup.ts でテスト DB を初期化するため、ファイル間で同じプロセス・
          // 同じ DB コネクションを共有する必要がある
          isolate: false,
          fileParallelism: false,
          // vitest 4: maxWorkers が他 project と異なる場合、groupOrder も
          // 別にする必要がある（同じだと起動時に検証エラー）
          sequence: { groupOrder: 1 },
        },
      },
      // Storybook テスト（ブラウザ環境）
      {
        extends: true,
        plugins: [
          storybookTest({ configDir: path.join(dirname, ".storybook") }),
          vrt(),
        ],
        test: {
          name: "storybook",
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
