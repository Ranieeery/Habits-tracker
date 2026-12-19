import {
	type CalendarDate,
	WeeklyPullResponse,
	WeeklyRoutine,
	WeeklyProgressEntry,
} from "@habits/contracts";
import { weeklyRange } from "@habits/core";
import type { SqlDatabase, SqlExecutor } from "./sql.ts";

type WeeklyCursor = Pick<
	WeeklyPullResponse,
	"cursor" | "has_more" | "facts_seq"
>;
type WeeklyRange = Pick<WeeklyPullResponse, "routines" | "entries">;

export interface WeeklyMirror {
	getWeeklyCursor(userId: string): Promise<WeeklyCursor | null>;
	applyWeeklyPullPage(
		userId: string,
		page: WeeklyPullResponse,
		expectedCursor: string | null
	): Promise<boolean>;
	/** A null result means that the account changed or a full ledger is not yet available. */
	readWeeklyRange(
		userId: string,
		from: CalendarDate,
		to: CalendarDate,
		habitId?: string
	): Promise<WeeklyRange | null>;
}

export async function clearWeeklyMirror(tx: SqlExecutor) {
	await tx.run("DELETE FROM weekly_entries");
	await tx.run("DELETE FROM weekly_routines");
	await tx.run("DELETE FROM weekly_sync");
	await tx.run("DELETE FROM meta WHERE key='weekly_version'");
}

export async function cursorIn(
	tx: SqlExecutor,
	userId: string
): Promise<WeeklyCursor | null> {
	const row = await tx.first<{
		cursor: string;
		facts_seq: number;
		has_more: number;
	}>("SELECT cursor,facts_seq,has_more FROM weekly_sync WHERE user_id=?", [
		userId,
	]);
	return row && { ...row, has_more: row.has_more === 1 };
}

export async function writeWeeklyPage(
	tx: SqlExecutor,
	userId: string,
	input: WeeklyPullResponse,
	expectedCursor: string | null
) {
	const current = await cursorIn(tx, userId);
	if ((current?.cursor ?? null) !== expectedCursor) return false;
	const page = WeeklyPullResponse.parse(input);
	if (page.range) return false;
	if (page.has_more && page.cursor === expectedCursor) return false;
	if (page.reset) await clearWeeklyMirror(tx);
	else if (current && current.facts_seq > page.facts_seq) return false;
	for (const routine of page.routines) {
		await tx.run(
			`INSERT INTO weekly_routines(user_id,habit_id,revision,start_date,end_date,deleted_at,payload)
 VALUES (?,?,?,?,?,?,?)
 ON CONFLICT(user_id,habit_id) DO UPDATE SET revision=excluded.revision,start_date=excluded.start_date,end_date=excluded.end_date,deleted_at=excluded.deleted_at,payload=excluded.payload
 WHERE excluded.revision>weekly_routines.revision`,
			[
				userId,
				routine.id,
				routine.revision,
				routine.start_date,
				routine.lifecycle.end_date,
				routine.deleted_at,
				JSON.stringify(routine),
			]
		);
	}
	// Server acceptance order is the sequence for day corrections, even if an
	// offline write has an older timestamp. A replay must not change this order.
	for (const entry of page.entries) {
		const m = entry.mutation;
		await tx.run(
			`INSERT INTO weekly_entries(user_id,habit_id,week_start,mutation_id,payload)
 VALUES (?,?,?,?,?) ON CONFLICT(user_id,mutation_id) DO NOTHING`,
			[userId, m.habit_id, m.week_start, m.mutation_id, JSON.stringify(entry)]
		);
	}
	await tx.run(
		"INSERT OR REPLACE INTO weekly_sync(user_id,cursor,facts_seq,has_more) VALUES (?,?,?,?)",
		[userId, page.cursor, page.facts_seq, page.has_more ? 1 : 0]
	);
	return true;
}
export function createWeeklyMirror(
	db: () => Promise<SqlDatabase>,
	currentUserIdIn: (tx: SqlExecutor) => Promise<string>
): WeeklyMirror {
	return {
		async getWeeklyCursor(userId) {
			return (await db()).transaction(async (tx) => {
				if (!userId || (await currentUserIdIn(tx)) !== userId) return null;
				return cursorIn(tx, userId);
			});
		},
		async applyWeeklyPullPage(userId, input, expectedCursor) {
			return (await db()).transaction(async (tx) => {
				if (!userId || (await currentUserIdIn(tx)) !== userId) return false;
				return writeWeeklyPage(tx, userId, input, expectedCursor);
			});
		},
		async readWeeklyRange(userId, from, to, habitId) {
			const range = weeklyRange(from, to);
			if (!range) throw new RangeError("Invalid weekly range");
			const { from: first, to: last, end } = range;
			return (await db()).transaction(async (tx) => {
				if (!userId || (await currentUserIdIn(tx)) !== userId) return null;
				const cursor = await cursorIn(tx, userId);
				// A page can carry entries before their routine or before the entry they reverse.
				if (!cursor || cursor.has_more) return null;
				const scope =
					`r.user_id=? AND r.deleted_at IS NULL AND r.start_date<=? AND (r.end_date IS NULL OR r.end_date>=?)` +
					(habitId === undefined ? "" : " AND r.habit_id=?");
				const params = [userId, end, first];
				if (habitId !== undefined) params.push(habitId);
				const routines = await tx.all<{ payload: string }>(
					`SELECT r.payload FROM weekly_routines r WHERE ${scope} ORDER BY json_extract(r.payload,'$.sort_key'),r.habit_id`,
					params
				);
				const rows = await tx.all<{ payload: string }>(
					`SELECT e.payload FROM weekly_entries e
 JOIN weekly_routines r ON r.user_id=e.user_id AND r.habit_id=e.habit_id
 WHERE ${scope} AND e.week_start BETWEEN ? AND ? ORDER BY e.seq`,
					[...params, first, last]
				);
				return {
					routines: routines.map((row) =>
						WeeklyRoutine.parse(JSON.parse(row.payload))
					),
					entries: rows.map((row) =>
						WeeklyProgressEntry.parse(JSON.parse(row.payload))
					),
				};
			});
		},
	};
}
