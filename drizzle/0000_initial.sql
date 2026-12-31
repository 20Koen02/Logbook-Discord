CREATE TABLE `categories` (
	`id` text PRIMARY KEY NOT NULL,
	`guild` text NOT NULL,
	`name` text NOT NULL,
	`value` text NOT NULL,
	FOREIGN KEY (`guild`) REFERENCES `guilds`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `categories_guild_value_unique` ON `categories` (`guild`,`value`);--> statement-breakpoint
CREATE TABLE `guilds` (
	`id` text PRIMARY KEY NOT NULL,
	`log_channel` text,
	`scoreboard_message` text
);
--> statement-breakpoint
CREATE TABLE `logs` (
	`id` text PRIMARY KEY NOT NULL,
	`guild` text NOT NULL,
	`category` text NOT NULL,
	`subcategory` text NOT NULL,
	`amount` integer NOT NULL,
	`reason` text NOT NULL,
	`log_message` text NOT NULL,
	`added_by` text NOT NULL,
	`timestamp` text DEFAULT (current_timestamp) NOT NULL,
	FOREIGN KEY (`guild`) REFERENCES `guilds`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`subcategory`) REFERENCES `subcategories`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `logs_log_message_unique` ON `logs` (`log_message`);--> statement-breakpoint
CREATE INDEX `guild_added_by_idx` ON `logs` (`guild`,`added_by`);--> statement-breakpoint
CREATE TABLE `subcategories` (
	`id` text PRIMARY KEY NOT NULL,
	`guild` text NOT NULL,
	`category` text NOT NULL,
	`name` text NOT NULL,
	`value` text NOT NULL,
	`unit` text,
	FOREIGN KEY (`guild`) REFERENCES `guilds`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `subcategories_guild_category_value_unique` ON `subcategories` (`guild`,`category`,`value`);