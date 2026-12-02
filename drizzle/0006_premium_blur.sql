CREATE TABLE `payments` (
	`id` text PRIMARY KEY NOT NULL,
	`invitation_id` text NOT NULL,
	`amount` integer NOT NULL,
	`method` text NOT NULL,
	`received_at` integer NOT NULL,
	`checkout_session_id` text,
	`voided_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`invitation_id`) REFERENCES `invitations`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `payments_invitation_id_idx` ON `payments` (`invitation_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `payments_checkout_session_id_idx` ON `payments` (`checkout_session_id`);--> statement-breakpoint
-- 既存の受領を payments に移す（手書き。drizzle-kit generate の出力ではない）
-- 1. 受領の累計を招待ごとに 1 行にする。回ごとの額は残っていないため 1 行にまとまる
INSERT INTO `payments` (`id`, `invitation_id`, `amount`, `method`, `received_at`, `checkout_session_id`, `voided_at`, `created_at`)
SELECT
	lower(hex(randomblob(16))),
	`id`,
	`paid_amount`,
	coalesce(`paid_method`, 'manual'),
	`paid_at`,
	CASE
		WHEN `paid_method` = 'stripe'
			AND `stripe_checkout_session_id` IS NOT NULL
			AND instr(coalesce(`settled_checkout_session_ids`, ','), ',' || `stripe_checkout_session_id` || ',') > 0
		THEN `stripe_checkout_session_id`
		ELSE NULL
	END,
	NULL,
	`paid_at`
FROM `invitations`
WHERE `paid_at` IS NOT NULL AND `paid_amount` > 0;
--> statement-breakpoint
-- 2. 記録済みの Checkout セッション ID のうち 1 で使わなかったものを、額 0・取消済みの行にする。
-- 解除済みの招待や古いセッションの webhook 再送・成功 URL の再訪で受領が復活しないための冪等性キー
WITH RECURSIVE `split` (`invitation_id`, `rest`, `sid`) AS (
	SELECT `id`, substr(`settled_checkout_session_ids`, 2), NULL
	FROM `invitations`
	WHERE `settled_checkout_session_ids` IS NOT NULL
	UNION ALL
	SELECT `invitation_id`, substr(`rest`, instr(`rest`, ',') + 1), substr(`rest`, 1, instr(`rest`, ',') - 1)
	FROM `split`
	WHERE instr(`rest`, ',') > 0
)
INSERT INTO `payments` (`id`, `invitation_id`, `amount`, `method`, `received_at`, `checkout_session_id`, `voided_at`, `created_at`)
SELECT
	lower(hex(randomblob(16))),
	`t`.`invitation_id`,
	0,
	'stripe',
	coalesce(`i`.`paid_at`, `i`.`updated_at`),
	`t`.`sid`,
	`i`.`updated_at`,
	coalesce(`i`.`paid_at`, `i`.`updated_at`)
FROM (SELECT DISTINCT `invitation_id`, `sid` FROM `split` WHERE `sid` IS NOT NULL AND `sid` <> '') AS `t`
JOIN `invitations` AS `i` ON `i`.`id` = `t`.`invitation_id`
WHERE NOT EXISTS (SELECT 1 FROM `payments` AS `p` WHERE `p`.`checkout_session_id` = `t`.`sid`);
--> statement-breakpoint
ALTER TABLE `invitations` DROP COLUMN `paid_at`;--> statement-breakpoint
ALTER TABLE `invitations` DROP COLUMN `paid_method`;--> statement-breakpoint
ALTER TABLE `invitations` DROP COLUMN `paid_amount`;--> statement-breakpoint
ALTER TABLE `invitations` DROP COLUMN `settled_checkout_session_ids`;