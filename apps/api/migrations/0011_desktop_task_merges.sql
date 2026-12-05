ALTER TABLE `desktop_organization` ADD `merges` text DEFAULT '[]' NOT NULL;
--> statement-breakpoint
-- A permanently removed primary no longer represents surviving members.
-- A permanently removed source cannot reappear through future id reuse.
CREATE TRIGGER `desktop_task_merge_prune_habit`
AFTER DELETE ON `habits`
FOR EACH ROW
BEGIN
	UPDATE `desktop_organization`
	SET
		`version` = `version` + 1,
		`merges` = (
			SELECT json_group_array(json_set(merge.value,
				'$.sourceIds', json((
					SELECT json_group_array(source.value)
					FROM json_each(merge.value, '$.sourceIds') AS source
					WHERE source.value <> OLD.`id`
				)),
				'$.startDate', (
					SELECT min(member.start_date)
					FROM habits AS member
					WHERE member.user_id = OLD.`user_id`
						AND (member.id = json_extract(merge.value, '$.primaryId')
							OR member.id IN (SELECT value FROM json_each(merge.value, '$.sourceIds')))
				)
			))
			FROM json_each(`merges`) AS merge
			WHERE json_extract(merge.value, '$.primaryId') <> OLD.`id`
				AND EXISTS (
					SELECT 1 FROM json_each(merge.value, '$.sourceIds') AS remaining
					WHERE remaining.value <> OLD.`id`
				)
		)
	WHERE `user_id` = OLD.`user_id`
		AND EXISTS (
			SELECT 1 FROM json_each(`merges`) AS merge
			WHERE json_extract(merge.value, '$.primaryId') = OLD.`id`
				OR EXISTS (
					SELECT 1 FROM json_each(merge.value, '$.sourceIds') AS source
					WHERE source.value = OLD.`id`
				)
		);
END;
