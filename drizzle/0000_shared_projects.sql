CREATE TABLE `story_peers` (
	`room` text NOT NULL,
	`client` text NOT NULL,
	`name` text NOT NULL,
	`seen` integer NOT NULL,
	PRIMARY KEY(`room`, `client`),
	FOREIGN KEY (`room`) REFERENCES `story_rooms`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `story_rooms` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`key_hash` text NOT NULL,
	`revision` integer NOT NULL,
	`document` text NOT NULL
);
