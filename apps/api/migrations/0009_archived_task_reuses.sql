CREATE TABLE `archived_task_reuses` (
	`user_id` text NOT NULL,
	`habit_id` text NOT NULL,
	`source_id` text NOT NULL,
	`fingerprint` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `habit_id`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
