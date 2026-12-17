CREATE TABLE `schedule_changes` (
	`owner` text NOT NULL,
	`revision` integer NOT NULL,
	`mutation` text NOT NULL,
	`fingerprint` text NOT NULL,
	`created` integer NOT NULL,
	`changes` text NOT NULL,
	PRIMARY KEY(`owner`, `revision`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_schedule_retry` ON `schedule_changes` (`owner`,`mutation`);--> statement-breakpoint
ALTER TABLE `sessions` ADD `intervals` text;