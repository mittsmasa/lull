DROP INDEX "companions_invitation_id_idx";--> statement-breakpoint
DROP INDEX "event_members_event_id_idx";--> statement-breakpoint
DROP INDEX "event_members_user_id_idx";--> statement-breakpoint
DROP INDEX "event_members_event_user_unique";--> statement-breakpoint
DROP INDEX "invitations_token_unique";--> statement-breakpoint
DROP INDEX "invitations_event_id_idx";--> statement-breakpoint
DROP INDEX "invitations_member_id_idx";--> statement-breakpoint
DROP INDEX "invitations_token_idx";--> statement-breakpoint
DROP INDEX "payments_invitation_id_idx";--> statement-breakpoint
DROP INDEX "payments_checkout_session_id_idx";--> statement-breakpoint
DROP INDEX "performer_invitations_token_unique";--> statement-breakpoint
DROP INDEX "performer_invitations_event_id_idx";--> statement-breakpoint
DROP INDEX "program_performers_program_id_idx";--> statement-breakpoint
DROP INDEX "program_performers_member_id_idx";--> statement-breakpoint
DROP INDEX "program_performers_unique";--> statement-breakpoint
DROP INDEX "program_pieces_program_id_idx";--> statement-breakpoint
DROP INDEX "programs_event_id_idx";--> statement-breakpoint
DROP INDEX "sessions_token_unique";--> statement-breakpoint
DROP INDEX "users_email_unique";--> statement-breakpoint
DROP INDEX "users_email_idx";--> statement-breakpoint
ALTER TABLE `events` ALTER COLUMN "total_seats" TO "total_seats" integer;--> statement-breakpoint
CREATE INDEX `companions_invitation_id_idx` ON `companions` (`invitation_id`);--> statement-breakpoint
CREATE INDEX `event_members_event_id_idx` ON `event_members` (`event_id`);--> statement-breakpoint
CREATE INDEX `event_members_user_id_idx` ON `event_members` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `event_members_event_user_unique` ON `event_members` (`event_id`,`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `invitations_token_unique` ON `invitations` (`token`);--> statement-breakpoint
CREATE INDEX `invitations_event_id_idx` ON `invitations` (`event_id`);--> statement-breakpoint
CREATE INDEX `invitations_member_id_idx` ON `invitations` (`member_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `invitations_token_idx` ON `invitations` (`token`);--> statement-breakpoint
CREATE INDEX `payments_invitation_id_idx` ON `payments` (`invitation_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `payments_checkout_session_id_idx` ON `payments` (`checkout_session_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `performer_invitations_token_unique` ON `performer_invitations` (`token`);--> statement-breakpoint
CREATE INDEX `performer_invitations_event_id_idx` ON `performer_invitations` (`event_id`);--> statement-breakpoint
CREATE INDEX `program_performers_program_id_idx` ON `program_performers` (`program_id`);--> statement-breakpoint
CREATE INDEX `program_performers_member_id_idx` ON `program_performers` (`member_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `program_performers_unique` ON `program_performers` (`program_id`,`member_id`);--> statement-breakpoint
CREATE INDEX `program_pieces_program_id_idx` ON `program_pieces` (`program_id`);--> statement-breakpoint
CREATE INDEX `programs_event_id_idx` ON `programs` (`event_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_token_unique` ON `sessions` (`token`);--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);--> statement-breakpoint
CREATE INDEX `users_email_idx` ON `users` (`email`);--> statement-breakpoint
-- 座席の「無制限」を 0 から NULL に移す（以降は NULL = 無制限、0 は使わない）。
--
-- 0 の行だけを対象にしているため、この UPDATE は単体で再実行しても安全。
-- マイグレーションを本番に流してからデプロイするまでの間に旧コードが作った
-- 無制限のイベントは 0 のまま残る。デプロイ後にこの文だけをもう一度流すと、
-- その分も NULL に揃えられる
UPDATE `events` SET `total_seats` = NULL WHERE `total_seats` = 0;
