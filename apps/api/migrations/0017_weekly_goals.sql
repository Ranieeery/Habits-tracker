CREATE TABLE `weekly_entries` (
	`user_id` text NOT NULL,
	`habit_id` text NOT NULL,
	`mutation_id` text NOT NULL,
	`week_start` text,
	`revision` integer NOT NULL,
	`mutation` text NOT NULL,
	`delta` integer,
	`server_seq` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`user_id`, `mutation_id`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`,`habit_id`) REFERENCES `weekly_routines`(`user_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "weekly_entries_week_check" CHECK(("weekly_entries"."week_start" IS NULL AND "weekly_entries"."delta" IS NULL) OR ("weekly_entries"."week_start" IS NOT NULL AND "weekly_entries"."delta" IS NOT NULL AND date("weekly_entries"."week_start") IS "weekly_entries"."week_start"))
);
--> statement-breakpoint
CREATE INDEX `weekly_entries_user_seq_idx` ON `weekly_entries` (`user_id`,`server_seq`);--> statement-breakpoint
CREATE INDEX `weekly_entries_week_idx` ON `weekly_entries` (`user_id`,`habit_id`,`week_start`,`server_seq`);--> statement-breakpoint
CREATE TABLE `weekly_routines` (
	`user_id` text NOT NULL,
	`id` text NOT NULL,
	`revision` integer NOT NULL,
	`routine` text NOT NULL,
	`write_token` text NOT NULL,
	`server_seq` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`user_id`, `id`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "weekly_routines_revision_check" CHECK("weekly_routines"."revision" > 0)
);
--> statement-breakpoint
CREATE INDEX `weekly_routines_user_seq_idx` ON `weekly_routines` (`user_id`,`server_seq`);
--> statement-breakpoint
CREATE TRIGGER weekly_routines_server_seq_insert AFTER INSERT ON weekly_routines
BEGIN
 INSERT INTO sync_state (user_id) SELECT NEW.user_id WHERE NOT EXISTS (SELECT 1 FROM sync_state WHERE user_id=NEW.user_id);
 UPDATE sync_state SET seq=seq+1 WHERE user_id=NEW.user_id;
 UPDATE weekly_routines SET server_seq=(SELECT seq FROM sync_state WHERE user_id=NEW.user_id) WHERE user_id=NEW.user_id AND rowid=NEW.rowid;
END;
--> statement-breakpoint
CREATE TRIGGER weekly_routines_server_seq_update AFTER UPDATE OF revision,routine ON weekly_routines
BEGIN
 INSERT INTO sync_state (user_id) SELECT NEW.user_id WHERE NOT EXISTS (SELECT 1 FROM sync_state WHERE user_id=NEW.user_id);
 UPDATE sync_state SET seq=seq+1 WHERE user_id=NEW.user_id;
 UPDATE weekly_routines SET server_seq=(SELECT seq FROM sync_state WHERE user_id=NEW.user_id) WHERE user_id=NEW.user_id AND rowid=NEW.rowid;
END;
--> statement-breakpoint
CREATE TRIGGER weekly_entries_server_seq_insert AFTER INSERT ON weekly_entries
BEGIN
 INSERT INTO sync_state (user_id) SELECT NEW.user_id WHERE NOT EXISTS (SELECT 1 FROM sync_state WHERE user_id=NEW.user_id);
 UPDATE sync_state SET seq=seq+1 WHERE user_id=NEW.user_id;
 UPDATE weekly_entries SET server_seq=(SELECT seq FROM sync_state WHERE user_id=NEW.user_id) WHERE user_id=NEW.user_id AND rowid=NEW.rowid;
END;
