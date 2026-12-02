import { relations } from "drizzle-orm";
import {
  index,
  integer,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

// ============================================================
// 型定数
// ============================================================

// enum 値を定数として定義（スキーマとアプリ全体で共有）
export const EVENT_STATUSES = [
  "draft",
  "published",
  "ongoing",
  "finished",
] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

/** 有効なステータス遷移マップ */
export const VALID_TRANSITIONS: Record<EventStatus, readonly EventStatus[]> = {
  draft: ["published"],
  published: ["draft", "ongoing"],
  ongoing: ["finished"],
  finished: [],
} as const;

export const MEMBER_ROLES = ["organizer", "performer"] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

export const PROGRAM_TYPES = [
  "performance",
  "intermission",
  "greeting",
  "other",
] as const;
export type ProgramType = (typeof PROGRAM_TYPES)[number];

export const PROGRAM_TYPE_LABELS: Record<ProgramType, string> = {
  performance: "演奏",
  intermission: "休憩",
  greeting: "あいさつ",
  other: "その他",
};

export const PERFORMER_INVITATION_STATUSES = [
  "pending",
  "accepted",
  "invalidated",
] as const;
export type PerformerInvitationStatus =
  (typeof PERFORMER_INVITATION_STATUSES)[number];

// NOTE: 出演者招待用の PERFORMER_INVITATION_STATUSES / PerformerInvitationStatus とは別物
export const INVITATION_STATUSES = ["pending", "accepted", "declined"] as const;
export type InvitationStatus = (typeof INVITATION_STATUSES)[number];

export const AFTER_PARTY_ATTENDANCES = ["attending", "declined"] as const;
export type AfterPartyAttendance = (typeof AFTER_PARTY_ATTENDANCES)[number];

export const PAYMENT_METHODS = ["prepaid", "onsite"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

// 実際の受領手段（stripe = Checkout webhook の自動記録 / manual = 管理画面の手動マーク）
export const PAID_METHODS = ["stripe", "cash", "electronic", "manual"] as const;
export type PaidMethod = (typeof PAID_METHODS)[number];

// ============================================================
// テーブル定義
// ============================================================

/**
 * users — 管理者・出演者のアカウント（Better Auth 互換）
 */
export const users = sqliteTable(
  "users",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull().unique(),
    emailVerified: integer("email_verified", { mode: "boolean" }).notNull(),
    image: text("image"),
    createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp" }).notNull(),
  },
  (t) => [index("users_email_idx").on(t.email)],
);

/**
 * sessions — Better Auth セッション管理
 */
export const sessions = sqliteTable("sessions", {
  id: text("id").primaryKey(),
  expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
  token: text("token").notNull().unique(),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp" }).notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
});

/**
 * accounts — Better Auth OAuth アカウント
 */
export const accounts = sqliteTable("accounts", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: integer("access_token_expires_at", {
    mode: "timestamp",
  }),
  refreshTokenExpiresAt: integer("refresh_token_expires_at", {
    mode: "timestamp",
  }),
  scope: text("scope"),
  password: text("password"),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp" }).notNull(),
});

/**
 * verifications — Better Auth 検証トークン
 */
export const verifications = sqliteTable("verifications", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp" }),
  updatedAt: integer("updated_at", { mode: "timestamp" }),
});

/**
 * events — 発表会
 */
export const events = sqliteTable("events", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: text("name").notNull(),
  venue: text("venue").notNull(),
  address: text("address"),
  startDatetime: text("start_datetime").notNull(),
  openDatetime: text("open_datetime"),
  status: text("status", { enum: EVENT_STATUSES }).notNull().default("draft"),
  // 座席数。null = 無制限
  totalSeats: integer("total_seats"),
  showProgram: integer("show_program", { mode: "boolean" })
    .notNull()
    .default(true),
  // 参加費（円/人）: 出席者全員に発生。0 = 無料
  attendanceFee: integer("attendance_fee").notNull().default(0),
  afterPartyEnabled: integer("after_party_enabled", { mode: "boolean" })
    .notNull()
    .default(false),
  afterPartyVenue: text("after_party_venue"),
  afterPartyStartTime: text("after_party_start_time"),
  // 懇親会費（円/人）: 懇親会参加者にのみ参加費へ加算
  afterPartyFee: integer("after_party_fee").notNull().default(0),
  paymentNote: text("payment_note"),
  currentProgramId: text("current_program_id"),
  createdAt: integer("created_at")
    .notNull()
    .$defaultFn(() => Date.now()),
  updatedAt: integer("updated_at")
    .notNull()
    .$defaultFn(() => Date.now())
    .$onUpdateFn(() => Date.now()),
});

/**
 * event_members — イベントへの出演者・管理者の紐付け
 */
export const eventMembers = sqliteTable(
  "event_members",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role", { enum: MEMBER_ROLES }).notNull().default("performer"),
    displayName: text("display_name").notNull(),
    createdAt: integer("created_at")
      .notNull()
      .$defaultFn(() => Date.now()),
    updatedAt: integer("updated_at")
      .notNull()
      .$defaultFn(() => Date.now())
      .$onUpdateFn(() => Date.now()),
  },
  (t) => [
    unique("event_members_event_user_unique").on(t.eventId, t.userId),
    index("event_members_event_id_idx").on(t.eventId),
    index("event_members_user_id_idx").on(t.userId),
  ],
);

/**
 * invitations — 招待
 */
export const invitations = sqliteTable(
  "invitations",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    // nullable + set null: 出演者削除時にゲスト招待を維持するため
    memberId: text("member_id").references(() => eventMembers.id, {
      onDelete: "set null",
    }),
    token: text("token").notNull().unique(),
    // スナップショット: memberId が null になるケースがあるため、
    // 発行時点の表示名を保存
    inviterDisplayName: text("inviter_display_name").notNull(),
    // nullable: 発行時に任意入力。ゲストが回答時に入力
    guestName: text("guest_name"),
    guestEmail: text("guest_email"),
    status: text("status", { enum: INVITATION_STATUSES })
      .notNull()
      .default("pending"),
    checkedIn: integer("checked_in", { mode: "boolean" })
      .notNull()
      .default(false),
    checkedInAt: integer("checked_in_at"),
    // 本人の懇親会出欠（null = 未回答 or 懇親会なし）
    afterPartyAttendance: text("after_party_attendance", {
      enum: AFTER_PARTY_ATTENDANCES,
    }),
    // 支払いは参加費+懇親会費を合算し招待単位で一括管理（ゲストがまとめて支払う）
    paymentMethod: text("payment_method", { enum: PAYMENT_METHODS }),
    // 最新の Checkout セッション ID。未払い段階でも生成時に保存する（失効管理用）。
    // 受領の記録は payments に 1 回ずつ持つ
    stripeCheckoutSessionId: text("stripe_checkout_session_id"),
    invalidatedAt: integer("invalidated_at"),
    respondedAt: integer("responded_at"),
    createdAt: integer("created_at")
      .notNull()
      .$defaultFn(() => Date.now()),
    updatedAt: integer("updated_at")
      .notNull()
      .$defaultFn(() => Date.now())
      .$onUpdateFn(() => Date.now()),
  },
  (t) => [
    index("invitations_event_id_idx").on(t.eventId),
    index("invitations_member_id_idx").on(t.memberId),
    uniqueIndex("invitations_token_idx").on(t.token),
  ],
);

/**
 * payments — 受領の記録（招待に 0..n）。
 * 受領額の累計・受領日・方法は、取消されていない行から集計する（lib/payment の toPaymentRecord）
 */
export const payments = sqliteTable(
  "payments",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    invitationId: text("invitation_id")
      .notNull()
      .references(() => invitations.id, { onDelete: "cascade" }),
    // 円の整数
    amount: integer("amount").notNull(),
    method: text("method", { enum: PAID_METHODS }).notNull(),
    receivedAt: integer("received_at").notNull(),
    // method = stripe のときの冪等性キー。webhook 再送・成功ページからの確認との
    // 二重記録を一意制約で防ぐ。取消済みの行にも残し、解除後の再送で復活させない
    checkoutSessionId: text("checkout_session_id"),
    // 主催者が記録を解除した日時（null = 有効）。返金は決済サービス側で行う
    voidedAt: integer("voided_at"),
    createdAt: integer("created_at")
      .notNull()
      .$defaultFn(() => Date.now()),
  },
  (t) => [
    index("payments_invitation_id_idx").on(t.invitationId),
    uniqueIndex("payments_checkout_session_id_idx").on(t.checkoutSessionId),
  ],
);

/**
 * programs — プログラム（演目・休憩・あいさつ等）
 */
export const programs = sqliteTable(
  "programs",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull(),
    type: text("type", { enum: PROGRAM_TYPES }).notNull(),
    scheduledTime: text("scheduled_time"),
    estimatedDuration: integer("estimated_duration"),
    note: text("note"),
    createdAt: integer("created_at")
      .notNull()
      .$defaultFn(() => Date.now()),
    updatedAt: integer("updated_at")
      .notNull()
      .$defaultFn(() => Date.now())
      .$onUpdateFn(() => Date.now()),
  },
  (t) => [index("programs_event_id_idx").on(t.eventId)],
);

/**
 * companions — 同伴者
 */
export const companions = sqliteTable(
  "companions",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    invitationId: text("invitation_id")
      .notNull()
      .references(() => invitations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    checkedIn: integer("checked_in", { mode: "boolean" })
      .notNull()
      .default(false),
    checkedInAt: integer("checked_in_at"),
    afterPartyAttending: integer("after_party_attending", { mode: "boolean" })
      .notNull()
      .default(false),
    createdAt: integer("created_at")
      .notNull()
      .$defaultFn(() => Date.now()),
    updatedAt: integer("updated_at")
      .notNull()
      .$defaultFn(() => Date.now())
      .$onUpdateFn(() => Date.now()),
  },
  (t) => [index("companions_invitation_id_idx").on(t.invitationId)],
);

/**
 * performer_invitations — 出演者招待
 */
export const performerInvitations = sqliteTable(
  "performer_invitations",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    displayName: text("display_name").notNull(),
    // 発行した主催者。参加ページの「〜さんから」は invitations と同じく
    // resolveInviterDisplayName を通し、いまの表示名を出す。
    // nullable + set null: 主催者を外しても招待を残すため
    inviterMemberId: text("inviter_member_id").references(
      () => eventMembers.id,
      { onDelete: "set null" },
    ),
    // スナップショット: 主催者が外されたときに出す、発行時点の表示名。
    // 2 列とも、列を足す前に発行した招待は null（誰が発行したか分からないため埋めない）
    inviterDisplayName: text("inviter_display_name"),
    status: text("status", { enum: PERFORMER_INVITATION_STATUSES })
      .notNull()
      .default("pending"),
    acceptedByUserId: text("accepted_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    acceptedAt: integer("accepted_at"),
    createdAt: integer("created_at")
      .notNull()
      .$defaultFn(() => Date.now()),
    updatedAt: integer("updated_at")
      .notNull()
      .$defaultFn(() => Date.now())
      .$onUpdateFn(() => Date.now()),
  },
  (t) => [index("performer_invitations_event_id_idx").on(t.eventId)],
);

/**
 * program_performers — プログラムと出演者の中間テーブル
 */
export const programPerformers = sqliteTable(
  "program_performers",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    programId: text("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "cascade" }),
    memberId: text("member_id")
      .notNull()
      .references(() => eventMembers.id, { onDelete: "restrict" }),
    createdAt: integer("created_at")
      .notNull()
      .$defaultFn(() => Date.now()),
  },
  (t) => [
    unique("program_performers_unique").on(t.programId, t.memberId),
    index("program_performers_program_id_idx").on(t.programId),
    index("program_performers_member_id_idx").on(t.memberId),
  ],
);

/**
 * program_pieces — プログラムの曲目
 */
export const programPieces = sqliteTable(
  "program_pieces",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    programId: text("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull(),
    title: text("title").notNull(),
    composer: text("composer"),
    createdAt: integer("created_at")
      .notNull()
      .$defaultFn(() => Date.now()),
  },
  (t) => [index("program_pieces_program_id_idx").on(t.programId)],
);

// ============================================================
// リレーション定義
// ============================================================

export const usersRelations = relations(users, ({ many }) => ({
  eventMembers: many(eventMembers),
  sessions: many(sessions),
  accounts: many(accounts),
  performerInvitations: many(performerInvitations),
}));

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, {
    fields: [sessions.userId],
    references: [users.id],
  }),
}));

export const accountsRelations = relations(accounts, ({ one }) => ({
  user: one(users, {
    fields: [accounts.userId],
    references: [users.id],
  }),
}));

export const eventsRelations = relations(events, ({ many, one }) => ({
  eventMembers: many(eventMembers),
  invitations: many(invitations),
  programs: many(programs),
  performerInvitations: many(performerInvitations),
  currentProgram: one(programs, {
    fields: [events.currentProgramId],
    references: [programs.id],
    relationName: "currentProgram",
  }),
}));

export const eventMembersRelations = relations(
  eventMembers,
  ({ one, many }) => ({
    event: one(events, {
      fields: [eventMembers.eventId],
      references: [events.id],
    }),
    user: one(users, {
      fields: [eventMembers.userId],
      references: [users.id],
    }),
    invitations: many(invitations),
    programPerformers: many(programPerformers),
  }),
);

export const invitationsRelations = relations(invitations, ({ one, many }) => ({
  event: one(events, {
    fields: [invitations.eventId],
    references: [events.id],
  }),
  member: one(eventMembers, {
    fields: [invitations.memberId],
    references: [eventMembers.id],
  }),
  companions: many(companions),
  payments: many(payments),
}));

export const programsRelations = relations(programs, ({ one, many }) => ({
  event: one(events, {
    fields: [programs.eventId],
    references: [events.id],
    relationName: "programs",
  }),
  performers: many(programPerformers),
  pieces: many(programPieces),
}));

export const programPerformersRelations = relations(
  programPerformers,
  ({ one }) => ({
    program: one(programs, {
      fields: [programPerformers.programId],
      references: [programs.id],
    }),
    member: one(eventMembers, {
      fields: [programPerformers.memberId],
      references: [eventMembers.id],
    }),
  }),
);

export const programPiecesRelations = relations(programPieces, ({ one }) => ({
  program: one(programs, {
    fields: [programPieces.programId],
    references: [programs.id],
  }),
}));

export const companionsRelations = relations(companions, ({ one }) => ({
  invitation: one(invitations, {
    fields: [companions.invitationId],
    references: [invitations.id],
  }),
}));

export const paymentsRelations = relations(payments, ({ one }) => ({
  invitation: one(invitations, {
    fields: [payments.invitationId],
    references: [invitations.id],
  }),
}));

export const performerInvitationsRelations = relations(
  performerInvitations,
  ({ one }) => ({
    event: one(events, {
      fields: [performerInvitations.eventId],
      references: [events.id],
    }),
    acceptedByUser: one(users, {
      fields: [performerInvitations.acceptedByUserId],
      references: [users.id],
    }),
    inviterMember: one(eventMembers, {
      fields: [performerInvitations.inviterMemberId],
      references: [eventMembers.id],
    }),
  }),
);
