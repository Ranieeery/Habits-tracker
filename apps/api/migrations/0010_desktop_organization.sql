CREATE TABLE `desktop_organization` (
	`user_id` text PRIMARY KEY NOT NULL,
	`version` integer NOT NULL,
	`classifications` text NOT NULL,
	`groups` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
-- Soft deletion keeps desktop links available for restore. Once the habit
-- row is physically removed, prune them and invalidate any stale snapshot.
CREATE TRIGGER `desktop_organization_prune_habit`
AFTER DELETE ON `habits`
FOR EACH ROW
BEGIN
	UPDATE `desktop_organization`
	SET
		`version` = `version` + 1,
		`classifications` = json_remove(`classifications`, '$."' || OLD.`id` || '"'),
		`groups` = (
			SELECT json_group_array(json_set(task_group.value, '$.habitIds', json((
				SELECT json_group_array(member.value)
				FROM json_each(task_group.value, '$.habitIds') AS member
				WHERE member.value <> OLD.`id`
			))))
			FROM json_each(`groups`) AS task_group
		)
	WHERE `user_id` = OLD.`user_id`
		AND json_extract(`classifications`, '$."' || OLD.`id` || '"') IS NOT NULL;
END;
