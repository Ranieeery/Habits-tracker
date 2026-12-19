import type {
	HistoryArchive,
	UpdateHistoryArchiveRequest,
} from "@habits/contracts";
import { eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { fromHistoryArchiveRow, toHistoryArchiveRow } from "../db/records.ts";
import { historyArchive, habits, weeklyRoutines } from "../db/schema.ts";

export async function readHistoryArchive(
	db: Db,
	userId: string
): Promise<HistoryArchive> {
	const [row] = await db
		.select()
		.from(historyArchive)
		.where(eq(historyArchive.user_id, userId));
	return row ? fromHistoryArchiveRow(row) : { version: 0, placements: {} };
}

export async function writeHistoryArchive(
	db: Db,
	userId: string,
	{ version, habitId, archived }: UpdateHistoryArchiveRequest
): Promise<HistoryArchive | "conflict" | "not_found"> {
	const current = await readHistoryArchive(db, userId);
	if (current.version !== version) return "conflict";
	const next = toHistoryArchiveRow(userId, {
		version: version + 1,
		placements: { ...current.placements, [habitId]: archived },
	});
	// Test both ownership and the original snapshot version in the write,
	// including two devices racing to create the very first snapshot.
	const updated = await db.get<{ version: number }>(sql`
 INSERT INTO ${historyArchive} (user_id,version,placements)
 SELECT ${userId},${next.version},${JSON.stringify(next.placements)}
 WHERE EXISTS(SELECT 1 FROM ${habits} WHERE user_id=${userId} AND id=${habitId} AND deleted_at IS NULL
 UNION ALL SELECT 1 FROM ${weeklyRoutines} WHERE user_id=${userId} AND id=${habitId} AND json_extract(routine,'$.deleted_at') IS NULL)
 AND ${version}=COALESCE((SELECT version FROM ${historyArchive} WHERE user_id=${userId}),0)
 ON CONFLICT(user_id) DO UPDATE SET version=excluded.version,placements=excluded.placements
 RETURNING version
 `);
	if (updated) return fromHistoryArchiveRow(next);
	return (await readHistoryArchive(db, userId)).version === version
		? "not_found"
		: "conflict";
}
