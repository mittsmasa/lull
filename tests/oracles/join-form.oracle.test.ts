/*
 * この oracle は、出演者の参加フォームが表示名を受け付けるか、Google から戻った直後に
 * 自動で参加するか、フォームをどの状態で出すかが、join-form-state.ts のコメントどおりに
 * 決まることを保証する。見るのは parseDisplayName・decideAutoJoin・selectJoinFormStatus
 * の戻り値。対象は src/app/join/[token]/_components/join-form-state.ts。
 *
 * ```ts
 * parseDisplayName("\u3000山田 ") // → { ok: true, name: "山田" }: 全角の空白も落とす
 * parseDisplayName(" \t") // → { ok: false, error: NAME_REQUIRED }
 * decideAutoJoin({ signedIn: true, pendingFlag: "true", savedDisplayName: " " })
 *   // → { kind: "nameRequired", error: NAME_REQUIRED }: 送らずに入力エラー
 * selectJoinFormStatus({ isPending: true, redirecting: false, failure: "x" }) // → "joining": 送信中が優先
 * selectJoinFormStatus({ isPending: false, redirecting: true, failure: "x" }) // → "redirecting": 失敗より移動中
 * ```
 *
 * 間違えやすいのは、Google から戻った直後の自動参加。戻る前に残した印と名前は
 * sessionStorage から読むので、印は "true" ちょうどのときだけ有効で、名前は手で
 * 入れたときと同じ確かめ方を通す。名前が空なら送らず、入力エラーとして見せる。
 *
 * 動く部品は 3 つある。表示名（前後の空白を落としたもの）、参加待ちの印、送信の状態
 * （送信中か、Google へ移動中か、失敗の理由）。
 *
 * 法則は 3 つ。
 * JF1：すべての文字列について、String.prototype.trim で前後の空白を落として空なら
 *      入力エラー（NAME_REQUIRED）、空でなければ落とした名前。
 * JF2：すべての入力について、ログイン済みで印が "true" ちょうどのときだけ動き、そのとき
 *      名前は JF1 の結果に従う（通れば参加、通らなければ入力エラー）。それ以外は何もしない。
 * JF3：すべての入力について、送信中なら joining、そうでなく Google へ移動中なら
 *      redirecting、そうでなく失敗の理由が空でない文字列なら failed、それ以外は idle。
 *
 * 履歴は、名前を「中身（空・和文・空白を含む・任意の文字列）と前後の空白（半角・全角・
 * タブ・改行・NBSP・BOM の並び）」で作る。JF2 は印（"true"・大文字・前に空白・空・
 * 任意の文字列）とログイン状態を足す。JF3 は 12 通りすべて（列挙）。モデルは空白を
 * 落とすのに String.prototype.trim を使う（法則がその関数を名指しする）。
 *
 * 限界：ゼロ幅スペース（U+200B）は trim が落とさないので、それだけの名前も受け付ける。
 */
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import fc from "fast-check";
import {
  decideAutoJoin,
  NAME_REQUIRED,
  parseDisplayName,
  selectJoinFormStatus,
} from "../../src/app/join/[token]/_components/join-form-state";

const DECISION =
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05";
const REDIRECT_DECISION =
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-18";

function checkAll(
  law: string,
  observations: ReadonlyArray<Observation>,
  expected: ReadonlyArray<readonly [string, unknown]>,
): Verdict {
  const error = observations.find((o) => o.checkpoint === "error");
  if (error) {
    return violation(
      "error",
      `本番が例外を投げた: ${String(error.value)}`,
      law,
    );
  }
  for (const [checkpoint, value] of expected) {
    const actual = observations.find((o) => o.checkpoint === checkpoint)?.value;
    const verdict = differs(checkpoint, law, actual, value);
    if (verdict) return verdict;
  }
  return pass;
}

function corrupt(
  trace: ReadonlyArray<Observation>,
  checkpoint: string,
  value: unknown,
): ReadonlyArray<Observation> {
  return trace.map((o) => (o.checkpoint === checkpoint ? { ...o, value } : o));
}

function guard(
  observe: (checkpoint: string, value: unknown) => void,
  run: () => void,
): void {
  try {
    run();
  } catch (error) {
    observe("error", error instanceof Error ? error.message : error);
  }
}

// ============================================================
// 表示名の履歴
// ============================================================

const SPACES = [" ", "　", "\t", "\n", " ", "﻿"] as const;
type NameHistory = { left: string[]; core: string; right: string[] };

const nameArb: fc.Arbitrary<NameHistory> = fc.record({
  left: fc.array(fc.constantFrom(...SPACES), { maxLength: 3 }),
  core: fc.oneof(
    fc.constantFrom("", "山田", "森 由紀", "a\tb"),
    fc.string({ maxLength: 8 }),
  ),
  right: fc.array(fc.constantFrom(...SPACES), { maxLength: 3 }),
});

const rawName = (h: NameHistory) =>
  `${h.left.join("")}${h.core}${h.right.join("")}`;

/** 法則の文: trim して空なら入力エラー */
function parsed(raw: string) {
  const name = raw.trim();
  return name
    ? ({ ok: true, name } as const)
    : ({ ok: false, error: NAME_REQUIRED } as const);
}

const NAME_STATES = {
  blank: "空白だけ",
  wideSpace: "全角の空白で囲む",
  inner: "中に空白がある名前",
  plain: "空白なしの名前",
} as const;

function nameReached(h: NameHistory): string[] {
  const states: string[] = [];
  if (rawName(h).trim() === "") states.push(NAME_STATES.blank);
  if (h.left.includes("　") && h.core.trim() !== "")
    states.push(NAME_STATES.wideSpace);
  if (/\S\s+\S/.test(h.core)) states.push(NAME_STATES.inner);
  if (h.core !== "" && rawName(h) === h.core && !/\s/.test(h.core))
    states.push(NAME_STATES.plain);
  return states;
}

const NAME_CONSTRUCTED = [
  {
    name: "空白だけ",
    enters: [NAME_STATES.blank],
    build: (): NameHistory => ({ left: [" ", "\t"], core: "", right: ["　"] }),
  },
  {
    name: "全角の空白で囲んだ山田",
    enters: [NAME_STATES.wideSpace],
    build: (): NameHistory => ({ left: ["　"], core: "山田", right: [" "] }),
  },
  {
    name: "森 由紀",
    enters: [NAME_STATES.inner],
    build: (): NameHistory => ({ left: [], core: "森 由紀", right: [] }),
  },
  {
    name: "山田",
    enters: [NAME_STATES.plain],
    build: (): NameHistory => ({ left: [], core: "山田", right: [] }),
  },
];

oracleProperty({
  id: "join-form-JF1-display-name",
  law: {
    statement:
      "すべての文字列について、String.prototype.trim で前後の空白を落として空なら入力エラー（NAME_REQUIRED）、空でなければ落とした名前",
    authority: `src/app/join/[token]/_components/join-form-state.ts parseDisplayName の JSDoc「表示名の入力を確かめる。前後の空白は落とす」。${DECISION}: JF1 を採用`,
    limits:
      "ゼロ幅スペースは trim が落とさないので、それだけの名前も受け付ける。空白は 6 種",
  },
  owns: [
    "src/app/join/[token]/_components/join-form-state.ts#parseDisplayName",
  ],
  histories: {
    arbitrary: nameArb,
    states: Object.values(NAME_STATES),
    runs: 100,
    fixedSeeds: [20261205],
    constructed: NAME_CONSTRUCTED,
  },
  model: (h) => [["parsed", parsed(rawName(h))]] as const,
  reached: nameReached,
  driver: (h, observe) =>
    guard(observe, () => observe("parsed", parseDisplayName(rawName(h)))),
  check: (_h, observations, expected) =>
    checkAll("JF1", observations, expected),
  calibrations: [
    {
      name: "全角の空白を残す",
      law: "JF1",
      history: { constructed: "全角の空白で囲んだ山田" },
      corrupt: (trace) =>
        corrupt(trace, "parsed", { ok: true, name: "　山田" }),
    },
  ],
});

// ============================================================
// JF2: Google から戻った直後の自動参加
// ============================================================

type AutoJoinHistory = {
  signedIn: boolean;
  pendingFlag: string;
  saved: NameHistory;
};

const autoJoinArb: fc.Arbitrary<AutoJoinHistory> = fc.record({
  signedIn: fc.boolean(),
  pendingFlag: fc.oneof(
    fc.constantFrom("true", "TRUE", " true", "", "false", "1"),
    fc.string({ maxLength: 6 }),
  ),
  saved: nameArb,
});

function expectedAutoJoin(h: AutoJoinHistory) {
  if (!h.signedIn || h.pendingFlag !== "true") return { kind: "none" };
  const p = parsed(rawName(h.saved));
  return p.ok
    ? { kind: "join", name: p.name }
    : { kind: "nameRequired", error: p.error };
}

const AUTO_STATES = {
  join: "参加する",
  nameRequired: "名前が空で入力エラー",
  signedOut: "未ログインで印あり",
  flagVariant: '印が "true" に似た別の文字列',
} as const;

oracleProperty({
  id: "join-form-JF2-auto-join",
  law: {
    statement:
      'すべての入力について、ログイン済みで印が "true" ちょうどのときだけ動き、そのとき名前は JF1 の結果に従う（通れば参加、通らなければ入力エラー）。それ以外は何もしない',
    authority: `src/app/join/[token]/_components/join-form-state.ts decideAutoJoin の JSDoc「Google から戻った直後に自動で参加するか。ログイン済みで、戻る前に参加待ちの印（"true"）を残したときだけ送る」。${DECISION}: JF2 を採用`,
    limits: "印は 6 文字までの文字列",
  },
  owns: ["src/app/join/[token]/_components/join-form-state.ts#decideAutoJoin"],
  histories: {
    arbitrary: autoJoinArb,
    states: Object.values(AUTO_STATES),
    runs: 100,
    fixedSeeds: [20261205],
    constructed: [
      {
        name: "残した山田で参加",
        enters: [AUTO_STATES.join],
        build: (g): AutoJoinHistory => ({
          ...g,
          signedIn: true,
          pendingFlag: "true",
          saved: { left: [], core: "山田", right: [] },
        }),
      },
      {
        name: "残した名前が空白だけ",
        enters: [AUTO_STATES.nameRequired],
        build: (g): AutoJoinHistory => ({
          ...g,
          signedIn: true,
          pendingFlag: "true",
          saved: { left: [" "], core: "", right: [] },
        }),
      },
      {
        name: "未ログインで印あり",
        enters: [AUTO_STATES.signedOut],
        build: (g): AutoJoinHistory => ({
          ...g,
          signedIn: false,
          pendingFlag: "true",
        }),
      },
      {
        name: "印が TRUE",
        enters: [AUTO_STATES.flagVariant],
        build: (g): AutoJoinHistory => ({
          ...g,
          signedIn: true,
          pendingFlag: "TRUE",
        }),
      },
    ],
  },
  model: (h) => [["decision", expectedAutoJoin(h)]] as const,
  reached: (h) => {
    const kind = expectedAutoJoin(h).kind;
    const states: string[] = [];
    if (kind === "join") states.push(AUTO_STATES.join);
    if (kind === "nameRequired") states.push(AUTO_STATES.nameRequired);
    if (!h.signedIn && h.pendingFlag === "true")
      states.push(AUTO_STATES.signedOut);
    if (
      h.pendingFlag !== "true" &&
      h.pendingFlag.trim().toLowerCase() === "true"
    )
      states.push(AUTO_STATES.flagVariant);
    return states;
  },
  driver: (h, observe) =>
    guard(observe, () =>
      observe(
        "decision",
        decideAutoJoin({
          signedIn: h.signedIn,
          pendingFlag: h.pendingFlag,
          savedDisplayName: rawName(h.saved),
        }),
      ),
    ),
  check: (_h, observations, expected) =>
    checkAll("JF2", observations, expected),
  calibrations: [
    {
      name: "空の名前でも参加を送る",
      law: "JF2",
      history: { constructed: "残した名前が空白だけ" },
      corrupt: (trace) =>
        corrupt(trace, "decision", { kind: "join", name: "" }),
    },
  ],
});

// ============================================================
// JF3: フォームの状態
// ============================================================

type StatusHistory = {
  isPending: boolean;
  redirecting: boolean;
  failure: string | null;
};

const STATUS_HISTORIES: StatusHistory[] = [];
for (const isPending of [false, true])
  for (const redirecting of [false, true])
    for (const failure of [null, "", "通信できませんでした。"])
      STATUS_HISTORIES.push({ isPending, redirecting, failure });

const STATUS_STATES = {
  pendingOverFailure: "送信中に失敗の理由が残っている",
  pendingOverRedirect: "送信中に Google へ移動中でもある",
  redirectOverFailure: "移動中に失敗の理由が残っている",
  redirecting: "移動中",
  failed: "失敗",
  emptyFailure: "失敗の理由が空文字列",
} as const;

oracleProperty({
  id: "join-form-JF3-status",
  law: {
    statement:
      "すべての入力について、送信中なら joining、そうでなく Google へ移動中なら redirecting、そうでなく失敗の理由が空でない文字列なら failed、それ以外は idle",
    authority: `消した src/app/join/[token]/_components/join-form-state.test.ts の「送信中は失敗の表示より優先する」「失敗の理由があれば failed」「どちらもなければ idle」。${DECISION}: JF3 を採用。${REDIRECT_DECISION}: Google へ移動中は redirecting とし、送信中の次、失敗より先に置く`,
    limits:
      "失敗の理由の中身は見ない。移動中を false に戻す条件（ログインの開始に失敗したとき、bfcache から戻ったとき）は JoinForm が持ち、この法則は見ない",
  },
  owns: [
    "src/app/join/[token]/_components/join-form-state.ts#selectJoinFormStatus",
  ],
  histories: {
    enumerated: STATUS_HISTORIES,
    states: Object.values(STATUS_STATES),
  },
  label: (h) =>
    `isPending=${h.isPending} redirecting=${h.redirecting} failure=${h.failure === null ? "なし" : JSON.stringify(h.failure)}`,
  // 法則の文の順に、最初に当てはまる状態を選ぶ
  model: (h) =>
    [
      [
        "status",
        h.isPending
          ? "joining"
          : h.redirecting
            ? "redirecting"
            : h.failure
              ? "failed"
              : "idle",
      ],
    ] as const,
  reached: (h) => {
    const states: string[] = [];
    if (h.isPending && h.failure) states.push(STATUS_STATES.pendingOverFailure);
    if (h.isPending && h.redirecting)
      states.push(STATUS_STATES.pendingOverRedirect);
    if (!h.isPending && h.redirecting && h.failure)
      states.push(STATUS_STATES.redirectOverFailure);
    if (!h.isPending && h.redirecting) states.push(STATUS_STATES.redirecting);
    if (!h.isPending && !h.redirecting && h.failure)
      states.push(STATUS_STATES.failed);
    if (h.failure === "") states.push(STATUS_STATES.emptyFailure);
    return states;
  },
  driver: (h, observe) =>
    guard(observe, () =>
      observe(
        "status",
        selectJoinFormStatus({
          isPending: h.isPending,
          redirecting: h.redirecting,
          failure: h.failure ?? undefined,
        }),
      ),
    ),
  check: (_h, observations, expected) =>
    checkAll("JF3", observations, expected),
  calibrations: [
    {
      name: "送信中でも失敗を見せる",
      law: "JF3",
      history: {
        enumerated:
          'isPending=true redirecting=false failure="通信できませんでした。"',
      },
      corrupt: (trace) => corrupt(trace, "status", "failed"),
    },
    {
      name: "移動中でも失敗を見せる",
      law: "JF3",
      history: {
        enumerated:
          'isPending=false redirecting=true failure="通信できませんでした。"',
      },
      corrupt: (trace) => corrupt(trace, "status", "failed"),
    },
    {
      name: "送信中でも移動中を見せる",
      law: "JF3",
      history: {
        enumerated: "isPending=true redirecting=true failure=なし",
      },
      corrupt: (trace) => corrupt(trace, "status", "redirecting"),
    },
  ],
});
