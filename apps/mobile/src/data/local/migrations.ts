// Versioned schema of the local database, tracked with `PRAGMA user_version`
// (the pattern the expo-sqlite docs show). Append new versions; never edit a
// shipped one.
//
// `habits` and `completions` mirror the server: only pulls write them. What
// the user does goes to `outbox` and is replayed over the mirror when reading
// (`materialize` in @habits/core), so a rejected change disappears from the
// screen on its own once it stops being pending.
import type { SqlDatabase } from "./sql.ts";

export const MIGRATIONS: readonly string[] = [
	// 1
	`
	CREATE TABLE habits (
		id TEXT PRIMARY KEY NOT NULL,
		name TEXT NOT NULL,
		schedule TEXT NOT NULL,
		start_date TEXT NOT NULL,
		archived_at INTEGER,
		created_at INTEGER NOT NULL,
		updated_at INTEGER NOT NULL,
		deleted_at INTEGER
	);
	CREATE TABLE completions (
		id TEXT PRIMARY KEY NOT NULL,
		habit_id TEXT NOT NULL,
		date TEXT NOT NULL,
		completed_at INTEGER NOT NULL,
		created_at INTEGER NOT NULL,
		updated_at INTEGER NOT NULL,
		deleted_at INTEGER,
		UNIQUE (habit_id, date)
	);
	CREATE INDEX completions_date_idx ON completions (date);
	CREATE TABLE outbox (
		seq INTEGER PRIMARY KEY AUTOINCREMENT,
		mutation_id TEXT NOT NULL UNIQUE,
		type TEXT NOT NULL,
		habit_id TEXT,
		payload TEXT NOT NULL,
		-- pending: to send. applied: accepted by the server, kept (and replayed)
		-- until a full pull brings the server's version. failed: rejected for
		-- good, shown to the user until retried or discarded.
		state TEXT NOT NULL DEFAULT 'pending'
			CHECK (state IN ('pending', 'applied', 'failed')),
		attempts INTEGER NOT NULL DEFAULT 0,
		last_error TEXT,
		created_at INTEGER NOT NULL
	);
	CREATE TABLE meta (
		key TEXT PRIMARY KEY NOT NULL,
		value TEXT NOT NULL
	);
	`,
	// 2 (2.4.0): the user's order of habits. Rows mirrored before it keep ''
	// (sorted last) until the next pull, which brings the keys the server
	// filled in (its migration 0006 moved every habit's sync cursor).
	`
	ALTER TABLE habits ADD COLUMN sort_key TEXT NOT NULL DEFAULT '';
	`,
	// 3 (2.12.0): the habit description. No habit had one before, so rows
	// mirrored earlier are right with '' (no pull needed).
	`
	ALTER TABLE habits ADD COLUMN description TEXT NOT NULL DEFAULT '';
	`,
	// 4 (2.16.0): postponed occurrences, mirrored like habits and completions.
	// Rows the server already had are behind the cursor: the engine pulls
	// everything again once (`mirror_version`).
	`
	CREATE TABLE reschedules (
		id TEXT PRIMARY KEY NOT NULL,
		habit_id TEXT NOT NULL,
		original_date TEXT NOT NULL,
		from_date TEXT NOT NULL,
		to_date TEXT NOT NULL,
		sequence INTEGER NOT NULL,
		created_at INTEGER NOT NULL,
		updated_at INTEGER NOT NULL,
		deleted_at INTEGER
	);
	CREATE INDEX reschedules_habit_idx ON reschedules (habit_id);
	`,
	// 5: cached desktop organization and composite completions index for
	// recurring overdue lookups.
	`
	CREATE TABLE IF NOT EXISTS desktop_organization (
		user_id TEXT PRIMARY KEY NOT NULL,
		version INTEGER NOT NULL,
		classifications TEXT NOT NULL,
		merges TEXT NOT NULL,
		snapshot_seq INTEGER NOT NULL DEFAULT 0
	);
	CREATE INDEX IF NOT EXISTS completions_habit_date_idx ON completions (habit_id, date);
	`,
	// 6: existing routines are open-ended and have no pauses.
	`ALTER TABLE habits ADD COLUMN lifecycle TEXT;`,
	// 7: NULL keeps the current schedule valid all the way back to start_date.
	`ALTER TABLE habits ADD COLUMN schedule_history TEXT;`,
	// 8: no exceptions until a client records one.
	`ALTER TABLE habits ADD COLUMN exceptions TEXT;`,
	// 9: independent incremental goal feed. No changes to the v8 mirror or queue.
	`
	CREATE TABLE goal_states (
		user_id TEXT NOT NULL,
		habit_id TEXT NOT NULL,
		revision INTEGER NOT NULL,
		history TEXT NOT NULL,
		PRIMARY KEY (user_id, habit_id)
	);
	CREATE TABLE goal_entries (
		seq INTEGER PRIMARY KEY,
		user_id TEXT NOT NULL,
		habit_id TEXT NOT NULL,
		mutation_id TEXT NOT NULL,
		payload TEXT NOT NULL,
		UNIQUE (user_id, mutation_id)
	);
	CREATE INDEX goal_entries_habit_idx ON goal_entries (user_id, habit_id, seq);
	CREATE TABLE goal_sync (
		user_id TEXT PRIMARY KEY NOT NULL,
		cursor TEXT NOT NULL,
		facts_seq INTEGER NOT NULL,
		has_more INTEGER NOT NULL
	);
	`,
	// 10: independent of server mirror resets, cleared on account changes.
	`
	CREATE TABLE goal_outbox (
		seq INTEGER PRIMARY KEY AUTOINCREMENT,
		user_id TEXT NOT NULL,
		mutation_id TEXT NOT NULL,
		payload TEXT NOT NULL,
		original_goal TEXT,
		habit_name TEXT,
		state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','applied','failed')),
		error TEXT,
		UNIQUE(user_id,mutation_id)
	);
	`,
	// 11: weekly history is separate from the daily mirror. Entries can arrive
	// before their owning routine in a paginated pull, so there is no local FK.
	`
	CREATE TABLE weekly_routines (
		user_id TEXT NOT NULL,
		habit_id TEXT NOT NULL,
		revision INTEGER NOT NULL,
		start_date TEXT NOT NULL,
		end_date TEXT,
		deleted_at INTEGER,
		payload TEXT NOT NULL,
		PRIMARY KEY(user_id,habit_id)
	);
	CREATE TABLE weekly_entries (
		seq INTEGER PRIMARY KEY,
		user_id TEXT NOT NULL,
		habit_id TEXT NOT NULL,
		week_start TEXT NOT NULL,
		mutation_id TEXT NOT NULL,
		payload TEXT NOT NULL,
		UNIQUE(user_id,mutation_id)
	);
	CREATE INDEX weekly_entries_range_idx ON weekly_entries(user_id,week_start,habit_id);
	CREATE TABLE weekly_sync (
		user_id TEXT PRIMARY KEY NOT NULL,
		cursor TEXT NOT NULL,
		facts_seq INTEGER NOT NULL,
		has_more INTEGER NOT NULL
	);
	`,
	// 12: acknowledgements survive restart until the corresponding snapshot arrives.
	`
	CREATE TABLE weekly_outbox (
		seq INTEGER PRIMARY KEY AUTOINCREMENT,
		user_id TEXT NOT NULL,
		mutation_id TEXT NOT NULL,
		habit_id TEXT NOT NULL,
		payload TEXT NOT NULL,
		original_goal TEXT,
		habit_name TEXT,
		state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','applied','failed')),
		revision INTEGER,
		error TEXT,
		UNIQUE(user_id,mutation_id)
	);
	`,
];

export async function migrate(db: SqlDatabase): Promise<number> {
	const row = await db.first<{ user_version: number }>("PRAGMA user_version");
	const current = row?.user_version ?? 0;
	for (let version = current + 1; version <= MIGRATIONS.length; version++) {
		try {
			await db.exec(
				`BEGIN; ${MIGRATIONS[version - 1]} PRAGMA user_version = ${version}; COMMIT;`
			);
		} catch (error) {
			await db.exec("ROLLBACK;").catch(() => undefined);
			throw error;
		}
	}
	return MIGRATIONS.length;
}
