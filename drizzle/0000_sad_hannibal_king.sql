CREATE TABLE `inventory` (
	`owner_id` text NOT NULL,
	`polish_id` text NOT NULL,
	`polish_json` text NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`wear_count` integer DEFAULT 0 NOT NULL,
	`last_worn` text,
	`added_at` text NOT NULL,
	PRIMARY KEY(`owner_id`, `polish_id`)
);
