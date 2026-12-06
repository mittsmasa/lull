/*
 * guards.oracle.db.test.ts のモデル。本番（src/）は import しない。
 * 会の世界（段階、メンバー、出演者招待、演目、ゲスト招待、消えた親の子の行）を持ち、ガード表から
 * 各操作が通るかを決め、通った操作だけが世界を変える（法則 G1〜G4）。
 * ガード表の各行の根拠は docs/requirements.md（行番号は行のコメント）。
 */

export const STAGES = ["draft", "published", "ongoing", "finished"] as const;
export type Stage = (typeof STAGES)[number];

/** 操作する人。anon は未ログイン。newcomer は最初はメンバーでない人 */
export const ACTORS = [
  "organizer",
  "performer",
  "issuer",
  "newcomer",
  "anon",
] as const;
export type Actor = (typeof ACTORS)[number];
/** ログインできる人。メンバーの鍵にもなる */
export type Person = Exclude<Actor, "anon">;
export const PEOPLE: ReadonlyArray<Person> = [
  "organizer",
  "performer",
  "issuer",
  "newcomer",
];

/**
 * 表示名の欄に送る値。null なら通る名前、文字列なら空か空白だけの名前
 * （requirements.md L22・L125-126: 表示名は 1〜50 文字）
 */
export type Blank = string | null;

export type Action =
  | { kind: "updateEvent" }
  | { kind: "deleteEvent" }
  | { kind: "setStatus"; to: Stage }
  | { kind: "createPerformerInvitation"; blank: Blank }
  | { kind: "updateDisplayName"; blank: Blank }
  | { kind: "removeMember"; target: Person }
  | { kind: "invalidatePerformerInvitation"; pick: number }
  | { kind: "deletePerformerInvitation"; pick: number }
  | { kind: "acceptPerformerInvitation"; pick: number; blank: Blank }
  | { kind: "createProgram" }
  | { kind: "updateProgram"; pick: number }
  | { kind: "deleteProgram"; pick: number }
  | { kind: "reorderPrograms" }
  | { kind: "toggleShowProgram"; show: boolean }
  | { kind: "createGuestInvitation" }
  | { kind: "invalidateInvitation"; pick: number }
  | { kind: "proxyChangeStatus"; pick: number; accept: boolean }
  | { kind: "deleteInvitation"; pick: number };

export type Step = { actor: Actor; action: Action };
export type GuardHistory = { stage: Stage; steps: ReadonlyArray<Step> };

export type Member = { role: "organizer" | "performer"; displayName: string };
export type PerformerInvitation = {
  status: "pending" | "accepted" | "invalidated";
  acceptedBy: Person | null;
  displayName: string;
  inviterDisplayName: string | null;
};
export type Program = { performers: Person[]; pieces: string[] };
export type GuestInvitation = {
  status: "pending" | "accepted" | "declined";
  invalidated: boolean;
  issuer: Person | null;
  inviterDisplayName: string;
  guestName: string | null;
  /** 本人の来場記録（checkedIn と checkedInAt がそろって立つ） */
  checkedIn: boolean;
  /** 同伴者の数 */
  companions: number;
  /** 取消されていない受領の合計 */
  paid: number;
};

/**
 * 会の世界。各一覧は作った順に並び、消した行は null で残す（添字が driver の
 * 追っている id と対応する）。order は消していない演目の添字を並び順に持つ
 */
export type World = {
  exists: boolean;
  status: Stage;
  name: string;
  showProgram: boolean;
  members: Partial<Record<Person, Member>>;
  performerInvitations: Array<PerformerInvitation | null>;
  programs: Array<Program | null>;
  order: number[];
  guestInvitations: Array<GuestInvitation | null>;
  /** 親（演目・ゲスト招待）が消えたのに残った子の行（曲・出演者・同伴者・受領）の数 */
  orphans: number;
};

/**
 * 操作の結果。ok は通った、refused は断った、login はログインページへ戻した、
 * login:join はログイン後にその出演者招待のページへ戻るようにして戻した
 */
export type Outcome = "ok" | "refused" | "login" | "login:join";

export type Expectation = { outcome: Outcome | null; world: World };

/** 初期の世界。driver の setup と同じ行を、同じ順で持つ */
export function initialWorld(stage: Stage): World {
  const guest = (
    status: GuestInvitation["status"],
    invalidated: boolean,
    extra: Partial<GuestInvitation> = {},
  ): GuestInvitation => ({
    status,
    invalidated,
    issuer: "issuer",
    inviterDisplayName: "発行者",
    guestName: null,
    checkedIn: false,
    companions: 0,
    paid: 0,
    ...extra,
  });
  return {
    exists: true,
    status: stage,
    name: "発表会",
    showProgram: true,
    members: {
      organizer: { role: "organizer", displayName: "主催者" },
      performer: { role: "performer", displayName: "出演者" },
      issuer: { role: "performer", displayName: "発行者" },
    },
    performerInvitations: [
      {
        status: "pending",
        acceptedBy: null,
        displayName: "招待中",
        inviterDisplayName: null,
      },
      {
        status: "invalidated",
        acceptedBy: null,
        displayName: "無効",
        inviterDisplayName: null,
      },
      {
        status: "accepted",
        acceptedBy: "performer",
        displayName: "受諾済み",
        inviterDisplayName: null,
      },
    ],
    programs: [
      { performers: ["performer"], pieces: ["曲"] },
      { performers: [], pieces: [] },
    ],
    order: [0, 1],
    guestInvitations: [
      guest("declined", false),
      guest("pending", false),
      guest("pending", true),
      // 来場済みで同伴者 1 人、3000 円受領済みの出席
      guest("accepted", false, { checkedIn: true, companions: 1, paid: 3000 }),
      // 返金待ち（受領が残ったままの無効化済みの欠席）
      guest("declined", true, { paid: 3000 }),
    ],
    orphans: 0,
  };
}

/** 段階遷移（requirements.md L94-105） */
export const NEXT_STAGES: Record<Stage, ReadonlyArray<Stage>> = {
  draft: ["published"],
  published: ["draft", "ongoing"],
  ongoing: ["finished"],
  finished: [],
};

const ALL: ReadonlyArray<Stage> = STAGES;
const BEFORE_FINISH: ReadonlyArray<Stage> = ["draft", "published", "ongoing"];
const PREPARING: ReadonlyArray<Stage> = ["draft", "published"];
const INVITING: ReadonlyArray<Stage> = ["published", "ongoing"];

type Who = "organizer" | "member";
type GuardedKind = Exclude<
  Action["kind"],
  "setStatus" | "acceptPerformerInvitation"
>;

/**
 * ガード表: 操作ごとに通る段階と通る人。対象の状態は stepWorld の中で見る。
 * - updateEvent: L86-89（draft / published で編集。canEditEvent と同じ段階）
 * - deleteEvent: L116-117（draft / finished。canDeleteEvent と同じ段階）
 * - createPerformerInvitation・removeMember: L144、§4（主催者のみ）
 * - updateDisplayName: L127、§4（自分の表示名）
 * - invalidatePerformerInvitation: L138、§4（主催者のみ）
 * - deletePerformerInvitation・toggleShowProgram: 段階で断らない（文書なし。limits）
 * - 演目: L165、§4（主催者と出演者。finished は読み取り専用）
 * - createGuestInvitation: L208、§4
 * - invalidateInvitation: L209、§4 注 ○*（主催者か、発行した出演者）
 * - proxyChangeStatus: L302、§4（主催者のみ）
 * - deleteInvitation: L104（finished は読み取り専用）、§4 注 ○*
 */
export const GUARDS: Record<
  GuardedKind,
  { stages: ReadonlyArray<Stage>; who: Who }
> = {
  updateEvent: { stages: PREPARING, who: "organizer" },
  deleteEvent: { stages: ["draft", "finished"], who: "organizer" },
  createPerformerInvitation: { stages: PREPARING, who: "organizer" },
  updateDisplayName: { stages: BEFORE_FINISH, who: "member" },
  removeMember: { stages: PREPARING, who: "organizer" },
  invalidatePerformerInvitation: { stages: BEFORE_FINISH, who: "organizer" },
  deletePerformerInvitation: { stages: ALL, who: "organizer" },
  createProgram: { stages: BEFORE_FINISH, who: "member" },
  updateProgram: { stages: BEFORE_FINISH, who: "member" },
  deleteProgram: { stages: BEFORE_FINISH, who: "member" },
  reorderPrograms: { stages: BEFORE_FINISH, who: "member" },
  toggleShowProgram: { stages: ALL, who: "organizer" },
  createGuestInvitation: { stages: INVITING, who: "member" },
  invalidateInvitation: { stages: INVITING, who: "member" },
  proxyChangeStatus: { stages: INVITING, who: "organizer" },
  deleteInvitation: { stages: BEFORE_FINISH, who: "member" },
};

/** pick 番目の行の添字（消した行も数える。一覧が空か、他の会の行を指すなら undefined） */
export function pickIndex(length: number, pick: number): number | undefined {
  // 負の pick は他の会の行を指す。この会の世界には無い
  return length === 0 || pick < 0 ? undefined : pick % length;
}

type Result = { outcome: Outcome; world: World };

/**
 * 出演者招待の受諾（L31・L137）。無効化済みと他人の受諾済みは断り、本人の受諾済みは
 * 何も変えずに通す（受諾済みは期限の影響を受けない）。finished の未受諾は期限切れ。
 * すでにメンバーなら何も変えずに通す。それ以外は出演者として加わる
 */
function accept(world: World, actor: Person, pick: number, index: number) {
  const refused: Result = { outcome: "refused", world };
  const same: Result = { outcome: "ok", world };
  const i = pickIndex(world.performerInvitations.length, pick);
  const inv = i === undefined ? null : world.performerInvitations[i];
  if (!inv || inv.status === "invalidated") return refused;
  if (inv.status === "accepted")
    return inv.acceptedBy === actor ? same : refused;
  if (world.status === "finished") return refused;
  if (world.members[actor]) return same;
  return {
    outcome: "ok" as const,
    world: {
      ...world,
      members: {
        ...world.members,
        [actor]: { role: "performer", displayName: `参加${index}` },
      },
      performerInvitations: world.performerInvitations.map((p, j) =>
        j === i
          ? { ...inv, status: "accepted" as const, acceptedBy: actor }
          : p,
      ),
    },
  };
}

/** 出席 → 欠席。同伴者と、本人と同伴者の来場記録を消す（L200・L221）。受領は残る */
function toDeclined(inv: GuestInvitation): GuestInvitation {
  return { ...inv, status: "declined", checkedIn: false, companions: 0 };
}

/** 返金待ち: 出席でないのに受領が残る（src/lib/payment.ts の isRefundPending の JSDoc） */
function refundPending(inv: GuestInvitation): boolean {
  return inv.status !== "accepted" && inv.paid > 0;
}

/** ゲスト招待への操作（無効化・代理変更・削除）。断るなら undefined */
function guestEffect(
  action: Extract<
    Action,
    { kind: "invalidateInvitation" | "proxyChangeStatus" | "deleteInvitation" }
  >,
  inv: GuestInvitation,
): GuestInvitation | null | undefined {
  switch (action.kind) {
    case "invalidateInvitation":
      // 出席の無効化は欠席にする（L34・L294）。欠席にするので来場記録と同伴者も消す（L221）
      if (inv.invalidated) return undefined;
      return inv.status === "accepted"
        ? { ...toDeclined(inv), invalidated: true }
        : { ...inv, invalidated: true };
    case "proxyChangeStatus":
      // pending と無効化済みは代理変更の対象外。出席 ⇄ 欠席（L302）
      if (
        inv.invalidated ||
        inv.status !== (action.accept ? "declined" : "accepted")
      )
        return undefined;
      return action.accept ? { ...inv, status: "accepted" } : toDeclined(inv);
    case "deleteInvitation":
      // 消せるのは無効化済みだけ。返金待ちの受領が残る招待は消さない
      return inv.invalidated && !refundPending(inv) ? null : undefined;
  }
}

/** 1 つの操作の結果と、そのあとの世界。断ったら世界は変えない（G2） */
export function stepWorld(
  world: World,
  { actor, action }: Step,
  index: number,
): Result {
  // 未ログインはログインへ。受諾はログイン後にその招待のページへ戻す（L61）
  if (actor === "anon")
    return {
      outcome:
        action.kind === "acceptPerformerInvitation" ? "login:join" : "login",
      world,
    };
  const refused: Result = { outcome: "refused", world };
  const ok = (next: Partial<World>): Result => ({
    outcome: "ok",
    world: { ...world, ...next },
  });
  if (!world.exists) return refused;
  // 空か空白だけの表示名は、誰がどの段階で送っても断る（L22・L125-126）
  if ("blank" in action && action.blank !== null) return refused;
  if (action.kind === "acceptPerformerInvitation")
    return accept(world, actor, action.pick, index);

  const me = world.members[actor];
  if (action.kind === "setStatus") {
    if (me?.role !== "organizer") return refused;
    return NEXT_STAGES[world.status].includes(action.to)
      ? ok({ status: action.to })
      : refused;
  }
  const guard = GUARDS[action.kind];
  if (!me) return refused;
  if (guard.who === "organizer" && me.role !== "organizer") return refused;
  if (!guard.stages.includes(world.status)) return refused;

  switch (action.kind) {
    case "updateEvent":
      return ok({ name: `改名${index}` });
    case "deleteEvent":
      // 会を消すと、メンバー・招待・演目も消える（L119）
      return ok({
        exists: false,
        members: {},
        performerInvitations: world.performerInvitations.map(() => null),
        programs: world.programs.map(() => null),
        order: [],
        guestInvitations: world.guestInvitations.map(() => null),
      });
    case "createPerformerInvitation":
      return ok({
        performerInvitations: [
          ...world.performerInvitations,
          {
            status: "pending",
            acceptedBy: null,
            displayName: `新人${index}`,
            inviterDisplayName: me.displayName,
          },
        ],
      });
    case "updateDisplayName":
      return ok({
        members: {
          ...world.members,
          [actor]: { ...me, displayName: `名${index}` },
        },
      });
    case "removeMember": {
      const target = world.members[action.target];
      if (!target || target.role === "organizer") return refused;
      // 演目に紐づく出演者は消せない（L128）
      if (world.programs.some((p) => p?.performers.includes(action.target)))
        return refused;
      const members = { ...world.members };
      delete members[action.target];
      return ok({
        members,
        // その人が受けた出演者招待も消す
        performerInvitations: world.performerInvitations.map((p) =>
          p?.acceptedBy === action.target ? null : p,
        ),
        // 発行したゲスト招待は残り、発行者は外れる（L145）
        guestInvitations: world.guestInvitations.map((g) =>
          g && g.issuer === action.target ? { ...g, issuer: null } : g,
        ),
      });
    }
    case "invalidatePerformerInvitation":
    case "deletePerformerInvitation": {
      const i = pickIndex(world.performerInvitations.length, action.pick);
      const inv = i === undefined ? null : world.performerInvitations[i];
      // 無効化は pending → invalidated だけ（L136）。削除は無効化済みだけ
      const invalidating = action.kind === "invalidatePerformerInvitation";
      if (inv?.status !== (invalidating ? "pending" : "invalidated"))
        return refused;
      return ok({
        performerInvitations: world.performerInvitations.map((p, j) =>
          j !== i ? p : invalidating ? { ...inv, status: "invalidated" } : null,
        ),
      });
    }
    case "createProgram":
      return ok({
        programs: [
          ...world.programs,
          { performers: ["organizer"], pieces: [`曲${index}`] },
        ],
        order: [...world.order, world.programs.length],
      });
    case "updateProgram": {
      const i = pickIndex(world.programs.length, action.pick);
      if (i === undefined || !world.programs[i]) return refused;
      return ok({
        programs: world.programs.map((p, j) =>
          j === i ? { performers: ["organizer"], pieces: [`曲${index}`] } : p,
        ),
      });
    }
    case "deleteProgram": {
      // 消した演目を指しても断らない（その会の演目だけを消す）
      const i = pickIndex(world.programs.length, action.pick);
      return ok({
        programs: world.programs.map((p, j) => (j === i ? null : p)),
        order: world.order.filter((j) => j !== i),
      });
    }
    case "reorderPrograms":
      // driver は今の並びを逆にして渡す
      return ok({ order: [...world.order].reverse() });
    case "toggleShowProgram":
      return ok({ showProgram: action.show });
    case "createGuestInvitation":
      return ok({
        guestInvitations: [
          ...world.guestInvitations,
          {
            status: "pending",
            invalidated: false,
            issuer: actor,
            inviterDisplayName: me.displayName,
            guestName: `ゲスト${index}`,
            checkedIn: false,
            companions: 0,
            paid: 0,
          },
        ],
      });
    case "invalidateInvitation":
    case "proxyChangeStatus":
    case "deleteInvitation": {
      const i = pickIndex(world.guestInvitations.length, action.pick);
      const inv = i === undefined ? null : world.guestInvitations[i];
      if (!inv) return refused;
      // 出演者は自分が発行した招待だけ（§4 注 ○*）
      if (me.role !== "organizer" && inv.issuer !== actor) return refused;
      const next = guestEffect(action, inv);
      if (next === undefined) return refused;
      return ok({
        guestInvitations: world.guestInvitations.map((g, j) =>
          j === i ? next : g,
        ),
      });
    }
  }
}

/** 各操作のあとの期待値。添字 0 は開始状態 */
export function expectedGuards(history: GuardHistory): Expectation[] {
  let world = initialWorld(history.stage);
  const out: Expectation[] = [{ outcome: null, world }];
  history.steps.forEach((s, i) => {
    const next = stepWorld(world, s, i + 1);
    world = next.world;
    out.push({ outcome: next.outcome, world });
  });
  return out;
}
