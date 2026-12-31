CREATE TABLE `announcements` (
	`guild` text NOT NULL,
	`key` text NOT NULL,
	`milestone_title` text,
	`channel_id` text,
	`message_id` text,
	`log_id` text,
	PRIMARY KEY(`guild`, `key`),
	FOREIGN KEY (`guild`) REFERENCES `guilds`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`log_id`) REFERENCES `logs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
DROP INDEX `categories_guild_value_unique`;--> statement-breakpoint
ALTER TABLE `categories` ADD `archived` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `active_category` ON `categories` (`guild`,`value`) WHERE "categories"."archived" = 0;--> statement-breakpoint
DROP INDEX `subcategories_guild_category_value_unique`;--> statement-breakpoint
ALTER TABLE `subcategories` ADD `archived` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `subcategories` ADD `milestones` text;--> statement-breakpoint
CREATE UNIQUE INDEX `active_subcategory` ON `subcategories` (`guild`,`category`,`value`) WHERE "subcategories"."archived" = 0;--> statement-breakpoint
ALTER TABLE `guilds` ADD `recap_from` text;--> statement-breakpoint
ALTER TABLE `logs` ADD `log_channel` text;