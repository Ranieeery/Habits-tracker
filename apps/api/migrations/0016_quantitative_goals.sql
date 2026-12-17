CREATE TABLE `goal_entries` (
	`user_id` text NOT NULL,
	`habit_id` text NOT NULL,
	`mutation_id` text NOT NULL,
	`origin_date` text NOT NULL,
	`mutation` text NOT NULL,
	`delta` integer,
	`write_token` text NOT NULL,
	`server_seq` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`user_id`, `mutation_id`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`habit_id`) REFERENCES `habits`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "goal_entries_date_check" CHECK(date("goal_entries"."origin_date") IS "goal_entries"."origin_date")
);
--> statement-breakpoint
CREATE INDEX `goal_entries_user_seq_idx` ON `goal_entries` (`user_id`,`server_seq`);--> statement-breakpoint
CREATE INDEX `goal_entries_occurrence_idx` ON `goal_entries` (`user_id`,`habit_id`,`origin_date`);--> statement-breakpoint
CREATE TABLE `goal_states` (
	`user_id` text NOT NULL,
	`habit_id` text NOT NULL,
	`history` text NOT NULL,
	`revision` integer NOT NULL,
	`server_seq` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`user_id`, `habit_id`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`habit_id`) REFERENCES `habits`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `goal_states_user_seq_idx` ON `goal_states` (`user_id`,`server_seq`);--> statement-breakpoint
CREATE TRIGGER goal_entries_server_seq_insert AFTER INSERT ON goal_entries
BEGIN
 INSERT INTO sync_state (user_id) SELECT NEW.user_id WHERE NOT EXISTS (SELECT 1 FROM sync_state WHERE user_id=NEW.user_id);
 UPDATE sync_state SET seq=seq+1 WHERE user_id=NEW.user_id;
 UPDATE goal_entries SET server_seq=(SELECT seq FROM sync_state WHERE user_id=NEW.user_id) WHERE rowid=NEW.rowid;
END;--> statement-breakpoint
CREATE TRIGGER goal_states_server_seq_insert AFTER INSERT ON goal_states
BEGIN
 INSERT INTO sync_state (user_id) SELECT NEW.user_id WHERE NOT EXISTS (SELECT 1 FROM sync_state WHERE user_id=NEW.user_id);
 UPDATE sync_state SET seq=seq+1 WHERE user_id=NEW.user_id;
 UPDATE goal_states SET server_seq=(SELECT seq FROM sync_state WHERE user_id=NEW.user_id) WHERE rowid=NEW.rowid;
END;--> statement-breakpoint
CREATE TRIGGER goal_states_server_seq_update AFTER UPDATE OF history,revision ON goal_states
BEGIN
 INSERT INTO sync_state (user_id) SELECT NEW.user_id WHERE NOT EXISTS (SELECT 1 FROM sync_state WHERE user_id=NEW.user_id);
 UPDATE sync_state SET seq=seq+1 WHERE user_id=NEW.user_id;
 UPDATE goal_states SET server_seq=(SELECT seq FROM sync_state WHERE user_id=NEW.user_id) WHERE rowid=NEW.rowid;
END;--> statement-breakpoint
-- Republish this habit so clients without goal support receive its tombstone.
CREATE TRIGGER goal_entries_refresh_habit AFTER INSERT ON goal_entries WHEN NEW.delta IS NULL
BEGIN
 UPDATE habits SET updated_at=updated_at WHERE id=NEW.habit_id AND user_id=NEW.user_id;
END;
