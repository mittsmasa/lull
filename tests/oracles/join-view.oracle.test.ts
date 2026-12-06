/*
 * この oracle は、出演者の参加ページ（/join/:token）がどの画面を出すかと、そのために
 * メンバーかどうかを DB に問い合わせるかが、join-view.ts のコメントどおりに決まる
 * ことを保証する。見るのは selectJoinView・needsMembership・selectJoinBandEyebrow の
 * 戻り値。対象は src/lib/join-view.ts。
 *
 * ```ts
 * selectJoinView({ invitation: 使用済み（受諾は別人）, userId: "me", isMember: true }) // → { kind: "home" }
 * selectJoinView({ invitation: 使用済み（受諾は別人）, userId: "me", isMember: false }) // → { kind: "used" }
 * needsMembership(使用済み（受諾は別人）, "me") // → true: isMember で画面が変わる
 * needsMembership(使用済み（受諾は本人）, "me") // → false: isMember に関わらずホーム
 * selectJoinBandEyebrow({ signedIn: false, inviterDisplayName: "森 由紀" })
 *   // → ["出演者としての招待", "森 由紀さんから"]
 * ```
 *
 * 間違えやすいのは、DB への問い合わせを省く条件。ページは needsMembership が false の
 * とき isMember を false として selectJoinView に渡す。省いてよいのは、isMember が
 * 何であっても画面が変わらないときだけで、それ以外で省くと、すでにメンバーの人に
 * 「使用済み」やフォームを見せてしまう。
 *
 * 動く部品は 3 つある。招待の状態（無し・無効・未使用・使用済み）と受諾した人、
 * 発表会の段階（終了かどうか）、開いた人（未ログイン・ログイン済み・メンバー）。
 *
 * 法則は 3 つ。
 * J1：到達できるすべての招待・利用者・メンバー状態について、画面は「無効 → 終了 →
 *     使用済み（本人・メンバーはホーム、それ以外は使用済み）→ 未使用（メンバーはホーム、
 *     それ以外はフォーム）」の順の最初に当たるもの。フォームにはログインしているかを添える。
 * J2：到達できるすべての招待と利用者について、needsMembership が true になるのは、
 *     isMember を true と false にしたとき selectJoinView の結果が変わるときに限る。
 * J3：すべてのログイン状態と発行者名について、発行者不明なら「出演者としての招待」だけ。
 *     発行者ありなら未ログインは「出演者としての招待」と「{名}さんから」、ログイン済みは
 *     「{名}さんから」だけ。
 *
 * 履歴は、J1・J2 が到達できる組み合わせのすべて（列挙）。J3 はログイン状態と発行者名
 * （無し・和文・空・任意の文字列）。J1 のモデルは判定順を上から当てる。J2 のモデルは
 * J1 のモデルを isMember の両方で呼び、結果が変わるかを出す（本番の selectJoinView は
 * 使わない）。
 *
 * 限界：「到達できる」は、受諾した人（acceptedByUserId）があるのは使用済みのときだけを
 * 指す（受諾は join/[token]/_actions.ts だけが書き、無効化は未使用だけに効く）。未使用なのに
 * 受諾した人がある招待は扱わない。未ログインならメンバーでない。
 */
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import fc from "fast-check";
import {
  type JoinView,
  type JoinViewInput,
  needsMembership,
  selectJoinBandEyebrow,
  selectJoinView,
} from "../../src/lib/join-view";

const DECISION =
  "Decision by masahiro mitsuhashi (GitHub mittsmasa), 2026-12-05";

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
// 到達できる組み合わせ
// ============================================================

const ME = "user-me";
const OTHER = "user-other";
type Invitation = JoinViewInput["invitation"];

const INVITATIONS: Invitation[] = [null];
for (const eventStatus of [
  "draft",
  "published",
  "ongoing",
  "finished",
] as const) {
  INVITATIONS.push({ status: "pending", eventStatus, acceptedByUserId: null });
  INVITATIONS.push({
    status: "invalidated",
    eventStatus,
    acceptedByUserId: null,
  });
  for (const acceptedByUserId of [ME, OTHER])
    INVITATIONS.push({ status: "accepted", eventStatus, acceptedByUserId });
}

const VIEW_INPUTS: JoinViewInput[] = [];
for (const invitation of INVITATIONS) {
  VIEW_INPUTS.push({ invitation, userId: null, isMember: false });
  for (const isMember of [false, true])
    VIEW_INPUTS.push({ invitation, userId: ME, isMember });
}

const labelOf = (invitation: Invitation) =>
  invitation === null
    ? "招待なし"
    : `${invitation.status}/${invitation.eventStatus}/受諾=${invitation.acceptedByUserId === ME ? "本人" : invitation.acceptedByUserId === OTHER ? "別人" : "なし"}`;

// ============================================================
// J1: 出し分け
// ============================================================

/** 判定順を上から当てる */
function expectedView({
  invitation,
  userId,
  isMember,
}: JoinViewInput): JoinView {
  if (invitation === null || invitation.status === "invalidated")
    return { kind: "invalid" };
  if (invitation.eventStatus === "finished") return { kind: "expired" };
  const signedIn = userId !== null;
  if (invitation.status === "accepted") {
    const self = signedIn && userId === invitation.acceptedByUserId;
    return self || (signedIn && isMember) ? { kind: "home" } : { kind: "used" };
  }
  if (signedIn && isMember) return { kind: "home" };
  return { kind: "form", signedIn };
}

const VIEW_STATES = {
  invalid: "無効",
  expired: "終了",
  used: "使用済み",
  usedSelf: "使用済みを本人が開く",
  usedMember: "使用済みをメンバーの別人が開く",
  pendingMember: "未使用をメンバーが開く",
  formSignedOut: "未ログインでフォーム",
  formSignedIn: "ログイン済みでフォーム",
  invalidFinished: "無効かつ終了",
  finishedSelf: "終了した使用済みを本人が開く",
} as const;

oracleProperty({
  id: "join-view-J1-view",
  law: {
    statement:
      "到達できるすべての招待・利用者・メンバー状態について、画面は『無効 → 終了 → 使用済み（本人・メンバーはホーム、それ以外は使用済み）→ 未使用（メンバーはホーム、それ以外はフォーム）』の順の最初に当たるもの。フォームにはログインしているかを添える",
    authority: `src/lib/join-view.ts 冒頭の JSDoc「判定順は既存のページと同じ（無効 → 終了 → 使用済み → 未使用）。違いは 1 点だけ: 使用済みのリンクでも、開いた人がすでにメンバーならエラーではなくホームへ移す」と JoinView の各型のコメント。${DECISION}: J1 を採用`,
    limits:
      "未使用なのに受諾した人がある招待は扱わない。未ログインならメンバーでない",
  },
  owns: ["src/lib/join-view.ts#selectJoinView"],
  histories: { enumerated: VIEW_INPUTS, states: Object.values(VIEW_STATES) },
  label: (h) =>
    `${labelOf(h.invitation)} user=${h.userId === null ? "なし" : "本人"} member=${h.isMember}`,
  model: (h) => [["view", expectedView(h)] as const],
  reached: (h) => {
    const view = expectedView(h);
    const inv = h.invitation;
    const states: string[] = [];
    if (view.kind === "invalid") states.push(VIEW_STATES.invalid);
    if (view.kind === "expired") states.push(VIEW_STATES.expired);
    if (view.kind === "used") states.push(VIEW_STATES.used);
    if (view.kind === "form")
      states.push(
        view.signedIn ? VIEW_STATES.formSignedIn : VIEW_STATES.formSignedOut,
      );
    if (inv?.status === "accepted" && view.kind === "home")
      states.push(
        inv.acceptedByUserId === h.userId
          ? VIEW_STATES.usedSelf
          : VIEW_STATES.usedMember,
      );
    if (inv?.status === "pending" && view.kind === "home")
      states.push(VIEW_STATES.pendingMember);
    if (inv?.status === "invalidated" && inv.eventStatus === "finished")
      states.push(VIEW_STATES.invalidFinished);
    if (
      inv?.status === "accepted" &&
      inv.eventStatus === "finished" &&
      inv.acceptedByUserId === h.userId
    )
      states.push(VIEW_STATES.finishedSelf);
    return states;
  },
  driver: (h, observe) =>
    guard(observe, () => observe("view", selectJoinView(h))),
  check: (_h, observations, expected) => checkAll("J1", observations, expected),
  calibrations: [
    {
      name: "使用済みをメンバーの別人が開いても使用済みと出す",
      law: "J1",
      history: {
        enumerated: "accepted/ongoing/受諾=別人 user=本人 member=true",
      },
      corrupt: (trace) => corrupt(trace, "view", { kind: "used" }),
    },
  ],
});

// ============================================================
// J2: メンバーかどうかを問い合わせるか
// ============================================================

type MembershipHistory = { invitation: Invitation; userId: string | null };

const MEMBERSHIP_INPUTS: MembershipHistory[] = [];
for (const invitation of INVITATIONS)
  for (const userId of [null, ME])
    MEMBERSHIP_INPUTS.push({ invitation, userId });

/** isMember で画面が変わるか。J1 のモデルを両方で呼ぶ */
function membershipMatters({ invitation, userId }: MembershipHistory): boolean {
  const asMember = expectedView({ invitation, userId, isMember: true });
  const asGuest = expectedView({ invitation, userId, isMember: false });
  return JSON.stringify(asMember) !== JSON.stringify(asGuest);
}

const MEMBERSHIP_STATES = {
  matters: "isMember で画面が変わる",
  selfAccepted: "受諾した本人",
  signedOut: "未ログイン",
  closed: "無効か終了",
} as const;

oracleProperty({
  id: "join-view-J2-needs-membership",
  law: {
    statement:
      "到達できるすべての招待と利用者について、needsMembership が true になるのは、isMember を true と false にしたとき selectJoinView の結果が変わるときに限る",
    authority: `src/lib/join-view.ts needsMembership の JSDoc「メンバーかどうかを DB に問い合わせる必要があるか。調べても判定が変わらない状態（未ログイン・無効・終了・受諾した本人）では引かない」。${DECISION}: J2 を採用`,
    limits:
      "未使用なのに受諾した人がある招待は扱わない（そこでは needsMembership が false でも画面が変わる）",
  },
  owns: ["src/lib/join-view.ts#needsMembership"],
  histories: {
    enumerated: MEMBERSHIP_INPUTS,
    states: Object.values(MEMBERSHIP_STATES),
  },
  label: (h) =>
    `${labelOf(h.invitation)} user=${h.userId === null ? "なし" : "本人"}`,
  model: (h) => [["needsMembership", membershipMatters(h)] as const],
  reached: (h) => {
    const inv = h.invitation;
    const states: string[] = [];
    if (membershipMatters(h)) states.push(MEMBERSHIP_STATES.matters);
    if (h.userId !== null && inv?.acceptedByUserId === h.userId)
      states.push(MEMBERSHIP_STATES.selfAccepted);
    if (h.userId === null) states.push(MEMBERSHIP_STATES.signedOut);
    if (
      inv === null ||
      inv.status === "invalidated" ||
      inv.eventStatus === "finished"
    )
      states.push(MEMBERSHIP_STATES.closed);
    return states;
  },
  driver: (h, observe) =>
    guard(observe, () =>
      observe("needsMembership", needsMembership(h.invitation, h.userId)),
    ),
  check: (_h, observations, expected) => checkAll("J2", observations, expected),
  calibrations: [
    {
      name: "受諾した本人のためにも DB を引く",
      law: "J2",
      history: { enumerated: "accepted/published/受諾=本人 user=本人" },
      corrupt: (trace) => corrupt(trace, "needsMembership", true),
    },
  ],
});

// ============================================================
// J3: 帯の小さな行
// ============================================================

type EyebrowHistory = { signedIn: boolean; inviterDisplayName: string | null };

const eyebrowArb: fc.Arbitrary<EyebrowHistory> = fc.record({
  signedIn: fc.boolean(),
  inviterDisplayName: fc.oneof(
    fc.constantFrom<string | null>(null, "森 由紀", ""),
    fc.string({ maxLength: 10 }),
  ),
});

const INVITATION_LABEL = "出演者としての招待";

const EYEBROW_STATES = {
  noInviter: "発行者不明",
  signedOutInviter: "未ログインで発行者あり",
  signedInInviter: "ログイン済みで発行者あり",
  signedInNoInviter: "ログイン済みで発行者不明",
} as const;

oracleProperty({
  id: "join-view-J3-band-eyebrow",
  law: {
    statement:
      "すべてのログイン状態と発行者名について、発行者不明なら「出演者としての招待」だけ。発行者ありなら未ログインは「出演者としての招待」と「{名}さんから」、ログイン済みは「{名}さんから」だけ",
    authority: `src/lib/join-view.ts selectJoinBandEyebrow の JSDoc「未ログインは『出演者としての招待 ・ 〜さんから』、ログイン済みは『〜さんから』だけ。発行した人が分からない招待は『出演者としての招待』に戻す」。${DECISION}: J3 を採用`,
    limits: "発行者名は 10 文字までの文字列",
  },
  owns: ["src/lib/join-view.ts#selectJoinBandEyebrow"],
  histories: {
    arbitrary: eyebrowArb,
    states: Object.values(EYEBROW_STATES),
    runs: 100,
    fixedSeeds: [20261205],
    constructed: [
      {
        name: "未ログインで森 由紀",
        enters: [EYEBROW_STATES.signedOutInviter],
        build: (): EyebrowHistory => ({
          signedIn: false,
          inviterDisplayName: "森 由紀",
        }),
      },
      {
        name: "ログイン済みで森 由紀",
        enters: [EYEBROW_STATES.signedInInviter],
        build: (): EyebrowHistory => ({
          signedIn: true,
          inviterDisplayName: "森 由紀",
        }),
      },
      {
        name: "ログイン済みで発行者不明",
        enters: [EYEBROW_STATES.noInviter, EYEBROW_STATES.signedInNoInviter],
        build: (): EyebrowHistory => ({
          signedIn: true,
          inviterDisplayName: null,
        }),
      },
    ],
  },
  model: (h) => {
    if (h.inviterDisplayName === null)
      return [["eyebrow", [INVITATION_LABEL]]] as const;
    const from = `${h.inviterDisplayName}さんから`;
    return [
      ["eyebrow", h.signedIn ? [from] : [INVITATION_LABEL, from]],
    ] as const;
  },
  reached: (h) => {
    if (h.inviterDisplayName === null)
      return h.signedIn
        ? [EYEBROW_STATES.noInviter, EYEBROW_STATES.signedInNoInviter]
        : [EYEBROW_STATES.noInviter];
    return [
      h.signedIn
        ? EYEBROW_STATES.signedInInviter
        : EYEBROW_STATES.signedOutInviter,
    ];
  },
  driver: (h, observe) =>
    guard(observe, () => observe("eyebrow", [...selectJoinBandEyebrow(h)])),
  check: (_h, observations, expected) => checkAll("J3", observations, expected),
  calibrations: [
    {
      name: "ログイン済みでも招待の種類を重ねる",
      law: "J3",
      history: { constructed: "ログイン済みで森 由紀" },
      corrupt: (trace) =>
        corrupt(trace, "eyebrow", [INVITATION_LABEL, "森 由紀さんから"]),
    },
  ],
});
