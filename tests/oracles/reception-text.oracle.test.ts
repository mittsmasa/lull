/*
 * この oracle は、受付が読み取った QR の token、カメラのエラーの分け方、来場を記録した人の
 * 名前の 1 行、来場済みの時刻、決済 QR を作れなかったときの 2 行目が、reception.ts の
 * コメントどおりに出ることを保証する。対象は extractInvitationToken、
 * classifyCameraError、checkInLabel、checkedInMessage、alreadyCheckedInMessage、
 * payErrorHint の戻り値。
 *
 * ```ts
 * extractInvitationToken("https://lull.app/i/abc_D-1?x=1") // → "abc_D-1"
 * extractInvitationToken("https://lull.app/xi/abc") // → null
 * classifyCameraError(new DOMException("", "NotAllowedError")) // → "denied"
 * checkedInMessage(["山田", "花子", "太郎"]) // → "山田さんほか 2 名の来場を記録しました"
 * alreadyCheckedInMessage("山田", Date.UTC(2026, 11, 14, 15, 5)) // → "山田さんはすでに来場済みです（00:05）"
 * payErrorHint("checkout_unavailable") // → 電子決済で受け取った記録を勧める。ほかの理由では勧めない
 * ```
 *
 * 間違えやすいのは、日本時間の日付の境目と、決済 QR を作れなかった理由の 2 行目。
 * UTC の 15 時は日本時間の 0 時で、時を 24 時と書いたり UTC のまま書いたりすると受付が
 * 混乱する。2 行目は、決済側の理由（checkout_unavailable）だけが電子決済での受領を
 * 勧める。無効化や終了後は受領も同じ理由で失敗するので、勧めると受付が空回りする。
 *
 * 法則は 5 つ。
 * T1：どの文字列でも、最初に「/i/」の直後に英数字・_・- が 1 文字以上続く箇所の、続く
 *     文字列全体を返す。無ければ null。ホストは見ない。
 * T2：getUserMedia と html5-qrcode のエラーは、許可されない（NotAllowedError、
 *     PermissionDeniedError、Permission denied）なら denied、端末が無い（NotFoundError、
 *     OverconstrainedError、Requested device not found）なら missing、ブラウザが対応しない
 *     （NotSupportedError、not supported、getUserMedia が無い）なら unsupported、それ以外と、
 *     文字列・Error 以外は failed。複数に当たれば denied > missing > unsupported。
 * T3：1 人以上の名前の列で、checkInLabel は 1 人なら名前、2 人以上なら「先頭 ほか
 *     (n−1) 名」。checkedInMessage は「先頭さんの来場を記録しました」か「先頭さんほか
 *     (n−1) 名の来場を記録しました」。
 * T4：alreadyCheckedInMessage(name, at) は「nameさんはすでに来場済みです（HH:MM）」で、
 *     HH:MM は at の日本時間（UTC+9）の時と分を 2 桁で書いたもの（00〜23 時）。
 * T5：payErrorHint は、network なら決済 QR の通信エラーの 2 行目、それ以外は受付の
 *     エラー画面と同じその理由の 2 行目。電子決済を勧めるのは checkout_unavailable
 *     だけで、どの 2 行目も空ではない。
 *
 * 履歴は、QR の文字列（URL の断片を 0〜6 個つないだもの）、カメラのエラー（形と名前と
 * 文言）、名前 1〜4 人、時刻（1970 年より前を含む）、決済 QR を作れなかった理由を
 * 1 つずつ持つ。モデルは法則の文から期待値を出す。T1 は文字列を先頭から 1 文字ずつ
 * 調べ、T2 はエラーの名前と文言を表で引き、T4 は時刻を整数で割って時と分を出す。
 * T5 は受付のエラー画面の文言表（receptionErrorCopy、networkErrorCopy）と比べる
 * 関係の法則で、表の中身そのものは見ない。
 *
 * 限界：0 人の名前の列は渡さない（呼び出し元は 0 人なら先に返る）。カメラのエラーは
 * 表にある名前と文言の組み合わせに限る。SecurityError（権限ポリシーや安全でない接続）は
 * failed のままにしている。文言表の各文の中身は見ない。
 */
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type {
  ConstructedHistory,
  Observation,
  Verdict,
} from "@tanstack/oracles";
import fc from "fast-check";
import {
  alreadyCheckedInMessage,
  checkedInMessage,
  checkInLabel,
  classifyCameraError,
  extractInvitationToken,
  networkErrorCopy,
  type PayErrorCode,
  payErrorHint,
  receptionErrorCopy,
} from "../../src/lib/reception";

// ============================================================
// 履歴の文法
// ============================================================

const SEGMENTS = [
  "https://lull.app",
  "https://evil.example",
  "/i/",
  "/I/",
  "i/",
  "/x",
  "abc",
  "D-1_z",
  "?q=1",
  ".",
  "/",
  "あ",
  "%41",
];
const CAMERA_NAMES = [
  "NotAllowedError",
  "PermissionDeniedError",
  "NotFoundError",
  "OverconstrainedError",
  "NotSupportedError",
  "NotReadableError",
  "AbortError",
  "SecurityError",
  "TypeError",
  "Error",
];
const CAMERA_MESSAGES = [
  "Permission denied",
  "permission DENIED",
  "Permission dismissed",
  "Requested device not found",
  "Camera streaming not supported by the browser.",
  "Cannot read properties of undefined (reading 'getUserMedia')",
  "Could not start video source",
  "boom",
  "",
];
const PEOPLE = ["山田 太郎", "花子", "Taro", "佐藤 和子"];
/** PayErrorCode の全部（型で漏れを防ぐ）。本番の表から作ると、表の行が欠けたときに履歴まで変わる */
const CODE_SET: Record<PayErrorCode, true> = {
  forbidden: true,
  not_started: true,
  invalid_qr: true,
  other_event: true,
  invalidated: true,
  pending: true,
  declined: true,
  not_found: true,
  not_accepted: true,
  companion_required: true,
  companion_not_found: true,
  not_receivable: true,
  nothing_to_receive: true,
  already_paid: true,
  checkout_unavailable: true,
  network: true,
};
const CODES = Object.keys(CODE_SET) as PayErrorCode[];

type CameraError = {
  form: "string" | "error" | "dom" | "object" | "null";
  /** 文字列の形の前置き（html5-qrcode の書式） */
  prefix: "" | "Error getting userMedia, error = ";
  name: string;
  message: string;
};
type TextHistory = {
  scanned: string[];
  camera: CameraError;
  names: string[];
  at: number;
  code: PayErrorCode;
};

const historyArb: fc.Arbitrary<TextHistory> = fc.record({
  scanned: fc.array(fc.constantFrom(...SEGMENTS), { maxLength: 6 }),
  camera: fc.record({
    form: fc.constantFrom<CameraError["form"]>(
      "string",
      "error",
      "dom",
      "object",
      "null",
    ),
    prefix: fc.constantFrom<CameraError["prefix"]>(
      "",
      "Error getting userMedia, error = ",
    ),
    name: fc.constantFrom(...CAMERA_NAMES),
    message: fc.constantFrom(...CAMERA_MESSAGES),
  }),
  names: fc.array(fc.constantFrom(...PEOPLE), { minLength: 1, maxLength: 4 }),
  at: fc.integer({ min: -100_000_000_000, max: 4_000_000_000_000 }),
  code: fc.constantFrom(...CODES),
});

/** 履歴のカメラのエラーを、ブラウザが渡す値にする */
function cameraValue(camera: CameraError): unknown {
  switch (camera.form) {
    case "string":
      return `${camera.prefix}${camera.name}: ${camera.message}`;
    case "error": {
      const error = new Error(camera.message);
      error.name = camera.name;
      return error;
    }
    case "dom":
      return new DOMException(camera.message, camera.name);
    case "object":
      return { name: camera.name, message: camera.message };
    case "null":
      return null;
  }
}

// ============================================================
// モデル
// ============================================================

type TextExpectation = {
  token: string | null;
  camera: "denied" | "missing" | "unsupported" | "failed";
  label: string;
  message: string;
  already: string;
};

const TOKEN_CHAR = /^[A-Za-z0-9_-]$/;

/** T1: 先頭から調べ、「/i/」の直後に token の文字が続く最初の箇所 */
function tokenOf(text: string): string | null {
  for (let k = 0; k + 3 <= text.length; k++) {
    if (text.slice(k, k + 3) !== "/i/") continue;
    let end = k + 3;
    while (end < text.length && TOKEN_CHAR.test(text[end])) end++;
    if (end > k + 3) return text.slice(k + 3, end);
  }
  return null;
}

/** T2 の表: エラーの名前と文言がそれぞれ示す分類 */
const KIND_BY_NAME: Record<string, TextExpectation["camera"]> = {
  NotAllowedError: "denied",
  PermissionDeniedError: "denied",
  NotFoundError: "missing",
  OverconstrainedError: "missing",
  NotSupportedError: "unsupported",
};
const KIND_BY_MESSAGE: Record<string, TextExpectation["camera"]> = {
  "Permission denied": "denied",
  "permission DENIED": "denied",
  "Requested device not found": "missing",
  "Camera streaming not supported by the browser.": "unsupported",
  "Cannot read properties of undefined (reading 'getUserMedia')": "unsupported",
};
const PRIORITY: ReadonlyArray<TextExpectation["camera"]> = [
  "denied",
  "missing",
  "unsupported",
];

function cameraKind(camera: CameraError): TextExpectation["camera"] {
  if (camera.form === "object" || camera.form === "null") return "failed";
  const kinds = [KIND_BY_NAME[camera.name], KIND_BY_MESSAGE[camera.message]];
  return PRIORITY.find((kind) => kinds.includes(kind)) ?? "failed";
}

const DAY_MS = 86_400_000;
const JST_OFFSET_MS = 9 * 3_600_000;
/** T4: 日本時間の時と分。負の時刻も 1 日の中の位置に戻す */
function jstClock(at: number): string {
  const inDay = (((at + JST_OFFSET_MS) % DAY_MS) + DAY_MS) % DAY_MS;
  const minutes = Math.floor(inDay / 60_000);
  const two = (n: number) => (n < 10 ? `0${n}` : String(n));
  return `${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
}

function model(history: TextHistory): TextExpectation {
  const [first, ...rest] = history.names;
  const others = rest.length;
  return {
    token: tokenOf(history.scanned.join("")),
    camera: cameraKind(history.camera),
    label: others === 0 ? first : `${first} ほか ${others} 名`,
    message:
      others === 0
        ? `${first}さんの来場を記録しました`
        : `${first}さんほか ${others} 名の来場を記録しました`,
    already: `${first}さんはすでに来場済みです（${jstClock(history.at)}）`,
  };
}

// ============================================================
// Driver と Check
// ============================================================

function driver(
  history: TextHistory,
  observe: (checkpoint: string, value: unknown) => void,
): void {
  try {
    observe("token", extractInvitationToken(history.scanned.join("")));
    observe("camera", classifyCameraError(cameraValue(history.camera)));
    observe("label", checkInLabel(history.names));
    observe("message", checkedInMessage(history.names));
    observe("already", alreadyCheckedInMessage(history.names[0], history.at));
    // T5: どの理由でも 2 行目を引き、受付のエラー画面の 2 行目と並べて観測する
    observe(
      "hints",
      CODES.map((code) => ({
        code,
        hint: payErrorHint(code),
        screen:
          code === "network"
            ? networkErrorCopy.checkout.hint
            : receptionErrorCopy[code].hint,
      })),
    );
  } catch (error) {
    observe("error", error instanceof Error ? error.message : String(error));
  }
}

const valueAt = (
  observations: ReadonlyArray<Observation>,
  checkpoint: string,
) => observations.find((o) => o.checkpoint === checkpoint)?.value;

function guarded(
  observations: ReadonlyArray<Observation>,
  law: string,
  compare: () => Verdict | undefined,
): Verdict {
  const error = valueAt(observations, "error");
  if (error !== undefined)
    return violation(
      "error",
      `本番が例外を投げた: ${JSON.stringify(error)}`,
      law,
    );
  return compare() ?? pass;
}

// ============================================================
// Reach
// ============================================================

const STATES = {
  tokenAfterEmpty: "空の「/i/」のあとに token がある",
  tokenCut: "token の途中で別の文字が来る",
  noToken: "「/i/」が無いか、直後が token の文字でない",
  denied: "許可されないエラー",
  missing: "端末が無いエラー",
  unsupported: "ブラウザが対応しないエラー",
  priority: "名前と文言が別の分類を示す",
  notError: "文字列でも Error でもない値",
  manyNames: "2 人以上の名前",
  midnight: "日本時間の 0 時台",
  beforeEpoch: "1970 年より前の時刻",
} as const;
type StateName = (typeof STATES)[keyof typeof STATES];
const ALL_STATES = Object.values(STATES) as StateName[];

function reached(
  history: TextHistory,
  _trace: ReadonlyArray<Observation>,
  expected: TextExpectation,
): Iterable<string> {
  const states = new Set<StateName>();
  const text = history.scanned.join("");
  const first = text.indexOf("/i/");
  if (expected.token === null) states.add(STATES.noToken);
  else {
    if (first >= 0 && !TOKEN_CHAR.test(text[first + 3] ?? ""))
      states.add(STATES.tokenAfterEmpty);
    const after = text.slice(
      text.indexOf(`/i/${expected.token}`) + 3 + expected.token.length,
    );
    if (after !== "") states.add(STATES.tokenCut);
  }
  if (expected.camera !== "failed") states.add(STATES[expected.camera]);
  const { camera } = history;
  if (camera.form !== "object" && camera.form !== "null") {
    const a = KIND_BY_NAME[camera.name];
    const b = KIND_BY_MESSAGE[camera.message];
    if (a && b && a !== b) states.add(STATES.priority);
  } else states.add(STATES.notError);
  if (history.names.length > 1) states.add(STATES.manyNames);
  if (expected.already.includes("（00:")) states.add(STATES.midnight);
  if (history.at < 0) states.add(STATES.beforeEpoch);
  return states;
}

// ============================================================
// 状態に入る構成済み履歴
// ============================================================

const camera = (over: Partial<CameraError>): CameraError => ({
  form: "dom",
  prefix: "",
  name: "AbortError",
  message: "boom",
  ...over,
});
const built =
  (over: Partial<TextHistory>) =>
  (g: TextHistory): TextHistory => ({ ...g, ...over });

const CONSTRUCTED: Record<StateName, ConstructedHistory<TextHistory>> = {
  [STATES.tokenAfterEmpty]: {
    name: "「/i//i/abc」は abc",
    enters: [STATES.tokenAfterEmpty],
    build: built({ scanned: ["https://lull.app", "/i/", "/i/", "abc"] }),
  },
  [STATES.tokenCut]: {
    name: "「/i/D-1_z?q=1」は D-1_z",
    enters: [STATES.tokenCut],
    build: built({ scanned: ["https://evil.example", "/i/", "D-1_z", "?q=1"] }),
  },
  [STATES.noToken]: {
    name: "「/I/abc」と「/xi/」は null",
    enters: [STATES.noToken],
    build: built({
      scanned: ["https://lull.app", "/I/", "abc", "/x", "i/", "あ"],
    }),
  },
  [STATES.denied]: {
    name: "html5-qrcode の許可拒否の文字列",
    enters: [STATES.denied],
    build: built({
      camera: camera({
        form: "string",
        prefix: "Error getting userMedia, error = ",
        name: "NotAllowedError",
        message: "Permission denied",
      }),
    }),
  },
  [STATES.missing]: {
    name: "カメラの無い端末の DOMException",
    enters: [STATES.missing],
    build: built({
      camera: camera({ name: "OverconstrainedError", message: "" }),
    }),
  },
  [STATES.unsupported]: {
    name: "mediaDevices が無いブラウザの TypeError",
    enters: [STATES.unsupported],
    build: built({
      camera: camera({
        form: "error",
        name: "TypeError",
        message: "Cannot read properties of undefined (reading 'getUserMedia')",
      }),
    }),
  },
  [STATES.priority]: {
    name: "NotFoundError に Permission denied の文言",
    enters: [STATES.priority],
    build: built({
      camera: camera({ name: "NotFoundError", message: "permission DENIED" }),
    }),
  },
  [STATES.notError]: {
    name: "名前を持つだけのオブジェクト",
    enters: [STATES.notError],
    build: built({
      camera: camera({ form: "object", name: "NotAllowedError" }),
    }),
  },
  [STATES.manyNames]: {
    name: "3 人の名前",
    enters: [STATES.manyNames],
    build: built({ names: ["山田 太郎", "花子", "Taro"] }),
  },
  [STATES.midnight]: {
    name: "UTC 15:05 は日本時間 00:05",
    enters: [STATES.midnight],
    build: built({ at: Date.UTC(2026, 11, 14, 15, 5, 59) }),
  },
  [STATES.beforeEpoch]: {
    name: "1970 年より前の時刻",
    enters: [STATES.beforeEpoch],
    build: built({ at: -60_001 }),
  },
};

function histories(states: ReadonlyArray<StateName>) {
  return {
    arbitrary: historyArb,
    states,
    measured: ALL_STATES.filter((state) => !states.includes(state)),
    runs: 100,
    fixedSeeds: [20261205],
    constructed: states.map((state) => CONSTRUCTED[state]),
  };
}

const replaced = (
  trace: ReadonlyArray<Observation>,
  checkpoint: string,
  change: (value: unknown) => unknown,
) =>
  trace.map((o) =>
    o.checkpoint === checkpoint ? { ...o, value: change(o.value) } : o,
  );

const AUTHORITY_DECISION =
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05: reception.ts のコメントと単体テスト（src/lib/reception.test.ts @ ca7ffd9。この PR で削除）を根拠に法則 T1〜T5 を採用";
const LIMITS =
  "名前の列は 1 人以上。カメラのエラーは表にある名前と文言の組み合わせに限り、SecurityError は failed のまま。文言表の各文の中身は見ない";

const shared = { model, reached, driver };

// ============================================================
// 法則
// ============================================================

oracleProperty({
  ...shared,
  id: "reception-text-T1-token",
  law: {
    statement:
      "どの文字列でも、extractInvitationToken は最初に「/i/」の直後に英数字・_・- が 1 文字以上続く箇所の、続く文字列全体を返し、無ければ null を返す。ホストは見ない",
    authority: `src/lib/reception.ts extractInvitationToken の JSDoc「招待状の QR（\`/i/<token>\` を含む URL）から token を取り出す。Lull の QR でなければ null」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/reception.ts#extractInvitationToken"],
  histories: histories([
    STATES.tokenAfterEmpty,
    STATES.tokenCut,
    STATES.noToken,
  ]),
  check: (_history, observations, expected) =>
    guarded(observations, "T1", () =>
      differs("token", "T1", valueAt(observations, "token"), expected.token),
    ),
  calibrations: [
    {
      name: "クエリまで token に含める",
      law: "T1",
      history: { constructed: CONSTRUCTED[STATES.tokenCut].name },
      corrupt: (trace) => replaced(trace, "token", () => "D-1_z?q=1"),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "reception-text-T2-camera",
  law: {
    statement:
      "getUserMedia と html5-qrcode のエラーは、許可されない（NotAllowedError、PermissionDeniedError、Permission denied）なら denied、端末が無い（NotFoundError、OverconstrainedError、Requested device not found）なら missing、ブラウザが対応しない（NotSupportedError、not supported、getUserMedia が無い）なら unsupported、それ以外と文字列・Error 以外は failed。複数に当たれば denied > missing > unsupported",
    authority: `単体テスト「権限拒否・カメラなし・非対応・その他を分ける」（src/lib/reception.test.ts @ ca7ffd9。この PR で削除）、src/lib/reception.ts cameraErrorCopy の各文言（denied「カメラの使用が許可されていません」、missing「カメラが見つかりません」、unsupported「このブラウザではカメラを使えません」、failed「ほかのアプリがカメラを使っていないか」）。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/reception.ts#classifyCameraError"],
  histories: histories([
    STATES.denied,
    STATES.missing,
    STATES.unsupported,
    STATES.priority,
    STATES.notError,
  ]),
  check: (_history, observations, expected) =>
    guarded(observations, "T2", () =>
      differs("camera", "T2", valueAt(observations, "camera"), expected.camera),
    ),
  calibrations: [
    {
      name: "許可拒否の文言を端末なしに分ける",
      law: "T2",
      history: { constructed: CONSTRUCTED[STATES.priority].name },
      corrupt: (trace) => replaced(trace, "camera", () => "missing"),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "reception-text-T3-names",
  law: {
    statement:
      "1 人以上の名前の列で、checkInLabel は 1 人なら名前、2 人以上なら「先頭 ほか (n−1) 名」。checkedInMessage は「先頭さんの来場を記録しました」か「先頭さんほか (n−1) 名の来場を記録しました」",
    authority: `src/lib/reception.ts checkInLabel の JSDoc「記録した人の名前を 1 行にする。2 人以上なら先頭の名前に「ほか n 名」」、checkedInMessage の JSDoc「「来場を記録」→「記録しました」で言葉をそろえる」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: [
    "src/lib/reception.ts#checkInLabel",
    "src/lib/reception.ts#checkedInMessage",
  ],
  histories: histories([STATES.manyNames]),
  check: (_history, observations, expected) =>
    guarded(
      observations,
      "T3",
      () =>
        differs(
          "label",
          "T3",
          valueAt(observations, "label"),
          expected.label,
        ) ??
        differs(
          "message",
          "T3",
          valueAt(observations, "message"),
          expected.message,
        ),
    ),
  calibrations: [
    {
      name: "ほかの人数に先頭の人を含める",
      law: "T3",
      history: { constructed: CONSTRUCTED[STATES.manyNames].name },
      corrupt: (trace) => replaced(trace, "label", () => "山田 太郎 ほか 3 名"),
    },
  ],
});

oracleProperty({
  ...shared,
  id: "reception-text-T4-already",
  law: {
    statement:
      "alreadyCheckedInMessage(name, at) は「nameさんはすでに来場済みです（HH:MM）」で、HH:MM は at の日本時間（UTC+9）の時と分を 2 桁で書いたもの（00〜23 時）",
    authority: `単体テスト「記録済みの時刻を日本時間で添える」（src/lib/reception.test.ts @ ca7ffd9。この PR で削除）、src/lib/reception.ts alreadyCheckedInMessage の JSDoc、src/lib/format.ts の表「formatEpochTime | 18:42」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/reception.ts#alreadyCheckedInMessage"],
  histories: histories([STATES.midnight, STATES.beforeEpoch]),
  check: (_history, observations, expected) =>
    guarded(observations, "T4", () =>
      differs(
        "already",
        "T4",
        valueAt(observations, "already"),
        expected.already,
      ),
    ),
  calibrations: [
    {
      name: "日本時間の 0 時を 24 時と書く",
      law: "T4",
      history: { constructed: CONSTRUCTED[STATES.midnight].name },
      corrupt: (trace) =>
        replaced(trace, "already", (v) => String(v).replace("（00:", "（24:")),
    },
  ],
});

type ObservedHint = { code: PayErrorCode; hint: string; screen: string };

oracleProperty({
  ...shared,
  id: "reception-text-T5-pay-hint",
  law: {
    statement:
      "payErrorHint は、network なら決済 QR の通信エラーの 2 行目、それ以外は受付のエラー画面と同じその理由の 2 行目。電子決済を勧めるのは checkout_unavailable だけで、どの 2 行目も空ではない",
    authority: `src/lib/reception.ts payErrorHint の JSDoc「電子決済での受領を勧めるのは、決済側の理由で作れなかった（checkout_unavailable）ときだけ。無効化・終了後などは受領も同じ理由で失敗するため、その理由ごとの受付がすることを出す」、PayErrorCode の型コメント「network は action に届かなかった」。${AUTHORITY_DECISION}`,
    limits: LIMITS,
  },
  owns: ["src/lib/reception.ts#payErrorHint"],
  histories: histories([STATES.manyNames]),
  check: (_history, observations) =>
    guarded(observations, "T5", () => {
      const hints = valueAt(observations, "hints") as ObservedHint[];
      for (const { code, hint, screen } of hints) {
        const verdict =
          differs(`hints.${code}`, "T5", hint, screen) ??
          differs(
            `hints.${code}`,
            "T5",
            typeof hint === "string" && hint.trim() !== "",
            true,
          ) ??
          differs(
            `hints.${code}`,
            "T5",
            String(hint).includes("電子決済"),
            code === "checkout_unavailable",
          );
        if (verdict) return verdict;
      }
      return undefined;
    }),
  calibrations: [
    {
      name: "無効化の理由でも電子決済を勧める",
      law: "T5",
      history: { constructed: CONSTRUCTED[STATES.manyNames].name },
      corrupt: (trace) =>
        replaced(trace, "hints", (v) =>
          (v as ObservedHint[]).map((h) =>
            h.code === "invalidated"
              ? {
                  ...h,
                  hint: "電子決済で受け取った記録にしてください。",
                  screen: "電子決済で受け取った記録にしてください。",
                }
              : h,
          ),
        ),
    },
  ],
});
