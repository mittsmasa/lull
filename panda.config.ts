import { defineConfig, type UtilityConfig } from "@pandacss/dev";

/** 数字 1 つを 0.25rem とする目盛り。"4" は 1rem。目盛りに無い値は "18px" のように書く */
const scale = Object.fromEntries(
  [
    0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16, 20, 24,
    28, 32, 36, 40, 44, 48, 52, 56, 60, 64, 72, 80, 96,
  ].map((step) => [String(step), { value: `${step * 0.25}rem` }]),
);

/**
 * 文字の大きさの名前。行間も一緒に決まる。"13px" のように書くと、行間は変えない。
 * 行間は変数を通す。直に書くと、ビルドが割り算を途中の桁で丸め、行の高さがずれる
 */
const fontSizes: Record<string, { fontSize: string; lineHeight: string }> = {
  xs: { fontSize: "0.75rem", lineHeight: "var(--leading-xs)" },
  sm: { fontSize: "0.875rem", lineHeight: "var(--leading-sm)" },
  base: { fontSize: "1rem", lineHeight: "1.5" },
  lg: { fontSize: "1.125rem", lineHeight: "var(--leading-lg)" },
  xl: { fontSize: "1.25rem", lineHeight: "1.4" },
};

/** next/font の変数は :root に無いことがある（Storybook）ので、トークンにせず使う場所へ書き出す */
const fonts: Record<string, string> = {
  sans: 'var(--font-m-plus-rounded), "Hiragino Maru Gothic ProN", sans-serif',
};

const transitions: Record<string, string> = {
  colors:
    "color, background-color, border-color, outline-color, text-decoration-color, fill, stroke",
  opacity: "opacity",
  shadow: "box-shadow",
  transform: "transform, translate, scale, rotate",
};

/** フォーカスの輪。shadow と重ねて出すため、box-shadow を分けて持つ（reset.css の --ring） */
const rings: Record<string, string> = {
  /** 要素のすぐ外側 */
  outside: "0 0 0 2px var(--l-wine)",
  /** 紙の地に置くもの。2px あけて囲む */
  gap: "0 0 0 2px var(--l-paper), 0 0 0 4px var(--l-wine)",
  /** 選択肢のつまみ。白で 2px あけて囲む */
  gapWhite: "0 0 0 2px #fff, 0 0 0 4px var(--l-wine)",
  /** 外側が切れる場所に置くもの */
  inside: "inset 0 0 0 2px var(--l-wine)",
  /** 入力欄。枠の色も変わるので薄くする */
  field: "0 0 0 2px color-mix(in oklab, var(--l-wine) 25%, transparent)",
};

const names = (values: Record<string, unknown>) =>
  Object.fromEntries(Object.keys(values).map((key) => [key, key]));

/**
 * CSS のプロパティ名をキーにし、短い書き方は shorthand に置く。
 * Panda はキーで並び順を決めるので、短い名前をキーにすると pl が px に負ける
 */
const alias = (
  values: string,
  shorthands: Record<string, string | undefined>,
): UtilityConfig =>
  Object.fromEntries(
    Object.entries(shorthands).map(([property, shorthand]) => [
      property,
      { className: shorthand ?? property, shorthand, values },
    ]),
  );

const utilities: UtilityConfig = {
  ...alias("spacing", {
    padding: "p",
    paddingInline: "px",
    paddingBlock: "py",
    paddingTop: "pt",
    paddingRight: "pr",
    paddingBottom: "pb",
    paddingLeft: "pl",
    margin: "m",
    marginInline: "mx",
    marginBlock: "my",
    marginTop: "mt",
    marginRight: "mr",
    marginBottom: "mb",
    marginLeft: "ml",
    gap: undefined,
    columnGap: "gapX",
    rowGap: "gapY",
    inset: undefined,
    insetInline: "insetX",
    insetBlock: "insetY",
    top: undefined,
    right: undefined,
    bottom: undefined,
    left: undefined,
  }),
  ...alias("sizes", {
    width: "w",
    height: "h",
    minWidth: "minW",
    minHeight: "minH",
    maxWidth: "maxW",
    maxHeight: "maxH",
  }),
  /** 幅と高さをまとめて決める */
  boxSize: {
    className: "size",
    shorthand: "size",
    values: "sizes",
    transform: (value: string) => ({ width: value, height: value }),
  },
  ...alias("colors", {
    backgroundColor: "bg",
    color: undefined,
    borderColor: undefined,
    borderTopColor: undefined,
    fill: undefined,
    stroke: undefined,
  }),
  ...alias("radii", { borderRadius: undefined }),
  borderTopRadius: {
    className: "borderTopRadius",
    values: "radii",
    transform: (value: string) => ({
      borderTopLeftRadius: value,
      borderTopRightRadius: value,
    }),
  },
  ...alias("radii", { borderTopLeftRadius: undefined }),
  /** 欧文見出しと数字の書体は textStyle（cond / num）で選ぶ */
  fontFamily: {
    className: "fontFamily",
    values: names(fonts),
    transform: (value: string) => ({ fontFamily: fonts[value] ?? value }),
  },
  ...alias("fontWeights", { fontWeight: undefined }),
  fontSize: {
    className: "fontSize",
    values: names(fontSizes),
    transform: (value: string) => fontSizes[value] ?? { fontSize: value },
  },
  boxShadow: {
    className: "shadow",
    shorthand: "shadow",
    transform: (value: string) => ({
      "--shadow": value === "none" ? "0 0 #0000" : value,
      boxShadow: "var(--ring), var(--shadow)",
    }),
  },
  ring: {
    className: "ring",
    values: names(rings),
    transform: (value: string) => ({
      "--ring": rings[value] ?? value,
      boxShadow: "var(--ring), var(--shadow)",
    }),
  },
  transition: {
    className: "transition",
    values: names(transitions),
    transform: (value: string) =>
      transitions[value]
        ? {
            transitionProperty: transitions[value],
            transitionTimingFunction: "cubic-bezier(0.4, 0, 0.2, 1)",
            transitionDuration: "150ms",
          }
        : { transition: value },
  },
  /** 文字の縁を細めに描く（macOS） */
  antialiased: {
    className: "antialiased",
    values: { type: "boolean" },
    transform: (value: boolean) =>
      value
        ? {
            "-webkit-font-smoothing": "antialiased",
            "-moz-osx-font-smoothing": "grayscale",
          }
        : {},
  },
  /** 1 行に収め、はみ出しを「…」にする */
  truncate: {
    className: "truncate",
    values: { type: "boolean" },
    transform: (value: boolean) =>
      value
        ? {
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }
        : {},
  },
  /** 指定した行数で切り、はみ出しを「…」にする */
  lineClamp: {
    className: "lineClamp",
    transform: (value: string) => ({
      overflow: "hidden",
      display: "-webkit-box",
      WebkitBoxOrient: "vertical",
      WebkitLineClamp: value,
    }),
  },
  /** 画面には出さず、読み上げだけに使う。false で元に戻す */
  srOnly: {
    className: "srOnly",
    values: { type: "boolean" },
    transform: (value: boolean) =>
      value
        ? {
            position: "absolute",
            width: "1px",
            height: "1px",
            padding: "0",
            margin: "-1px",
            overflow: "hidden",
            clipPath: "inset(50%)",
            whiteSpace: "nowrap",
            borderWidth: "0",
          }
        : {
            position: "static",
            width: "auto",
            height: "auto",
            padding: "0",
            margin: "0",
            overflow: "visible",
            clipPath: "none",
            whiteSpace: "normal",
          },
  },
};

export default defineConfig({
  // 使うものだけを自分で決める。Panda のプリセットと初期化の CSS は使わない（初期化は src/app/reset.css）
  presets: [],
  preflight: false,
  include: ["./src/**/*.{ts,tsx}", "./.storybook/**/*.{ts,tsx}"],
  exclude: ["./src/styled-system/**"],
  outdir: "src/styled-system",
  importMap: "@/styled-system",
  conditions: {
    // 指で触る端末では、押したあとに hover の見た目が残るため出さない
    hover: { "@media (hover: hover)": { "&:hover": "@slot" } },
    focus: "&:focus",
    focusVisible: "&:focus-visible",
    // hover は @media の中で後ろに並ぶ。押している間は、それより優先する
    active: "&:active:active",
    disabled: "&:disabled",
    readOnly: "&:read-only",
    invalid: '&[aria-invalid="true"]',
    checked: "&[data-state=checked]",
    unchecked: "&[data-state=unchecked]",
    open: "&[data-state=open]",
    closed: "&[data-state=closed]",
    hasChecked: "&:has(:checked)",
    hasFocusVisible: "&:has(:focus-visible)",
    firstOfType: "&:first-of-type",
    last: "&:last-child",
    before: "&::before",
    after: "&::after",
    placeholder: "&::placeholder",
    backdrop: "&::backdrop",
    motionReduce: "@media (prefers-reduced-motion: reduce)",
    motionSafe: "@media (prefers-reduced-motion: no-preference)",
  },
  theme: {
    breakpoints: { sm: "40rem", md: "48rem", lg: "64rem" },
    tokens: {
      // 値は globals.css の --l-*。素の CSS からも使うため、そちらに置く
      colors: {
        /** 紙: 地 */
        paper: { value: "var(--l-paper)" },
        /** 券: 作業面・半券 */
        ticket: { value: "var(--l-card)" },
        /** 墨: 本文 */
        ink: { value: "var(--l-ink)" },
        /** 墨2: 補足 */
        ink2: { value: "var(--l-ink2)" },
        /** ワイン: キーカラー。戻せない操作もこの色で、区別は「!」と枠と文言で行う */
        wine: { value: "var(--l-wine)" },
        /** ワインの淡い面（選択中の背景） */
        wineTint: { value: "var(--l-wine-tint)" },
        /** 罫: 飾りの線だけ */
        rule: { value: "var(--l-rule)" },
        /** 強い線: 入力欄・選択肢の枠 */
        line: { value: "var(--l-line)" },
        /** 押せないナビの文字 */
        mute: { value: "var(--l-mute)" },
      },
      spacing: scale,
      sizes: { ...scale, full: { value: "100%" } },
      radii: {
        xs: { value: "2px" },
        sm: { value: "4px" },
        md: { value: "6px" },
        lg: { value: "8px" },
        xl: { value: "12px" },
        full: { value: "9999px" },
      },
      fontWeights: {
        normal: { value: "400" },
        medium: { value: "500" },
        bold: { value: "700" },
        extrabold: { value: "800" },
      },
    },
    textStyles: {
      /** 欧文見出し: Archivo を細長く（font-stretch 62%）、太く、大文字で */
      cond: {
        value: {
          fontFamily: 'var(--font-archivo), "Arial Narrow", sans-serif',
          fontStretch: "62%",
          fontWeight: "800",
          textTransform: "uppercase",
          letterSpacing: "0.01em",
          lineHeight: "0.9",
        },
      },
      /** 数字・時刻: DM Mono の等幅数字 */
      num: {
        value: {
          fontFamily: "var(--font-dm-mono), ui-monospace, monospace",
          fontVariantNumeric: "tabular-nums",
        },
      },
    },
    keyframes: {
      spin: { to: { transform: "rotate(360deg)" } },
      pulse: { "50%": { opacity: "0.5" } },
      fadeIn: { from: { opacity: "0" } },
      fadeOut: { to: { opacity: "0" } },
      popIn: { from: { opacity: "0", transform: "scale3d(0.95, 0.95, 0.95)" } },
      popOut: { to: { opacity: "0", transform: "scale3d(0.95, 0.95, 0.95)" } },
      // メニュー。開く側から 8px 滑らせる（--menu-from は dropdown-menu.tsx）
      menuIn: {
        from: {
          opacity: "0",
          transform:
            "translate3d(0, var(--menu-from), 0) scale3d(0.95, 0.95, 0.95)",
        },
      },
      slideInRight: { from: { transform: "translate3d(100%, 0, 0)" } },
      slideOutRight: { to: { transform: "translate3d(100%, 0, 0)" } },
      slideInBottom: { from: { transform: "translate3d(0, 100%, 0)" } },
      slideOutBottom: { to: { transform: "translate3d(0, 100%, 0)" } },
    },
  },
  utilities,
});
