ALTER TABLE `atlas_admin` ADD `totp_secret` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `atlas_admin` ADD `totp_pending` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `atlas_admin` ADD `totp_last` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
CREATE TABLE `atlas_audit_log` (
 `id` text PRIMARY KEY NOT NULL,
 `at` integer NOT NULL,
 `actor_role` text NOT NULL,
 `actor_id` text DEFAULT '' NOT NULL,
 `actor_name` text DEFAULT '' NOT NULL,
 `ip` text DEFAULT '' NOT NULL,
 `action` text NOT NULL,
 `target` text DEFAULT '' NOT NULL,
 `outcome` text NOT NULL,
 `detail` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `atlas_audit_log_at` ON `atlas_audit_log` (`at`,`id`);
