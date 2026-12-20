import {
	DEFAULT_TIME_ZONE,
	ExportGroup,
	type ExportMetadata,
} from "@habits/contracts";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import {
	archivedTaskReuses,
	desktopOrganization,
	habits,
	historyArchive,
	syncState,
	userSettings,
	weeklyRoutines,
} from "../db/schema.ts";
import { readInsightPage } from "./insight-range.ts";

/** Read all seven streams, including old and future rules. The second D1
 * snapshot binds the metadata and reuse receipts to the same facts. Never
 * combine batches across a write, even on the final page. */
export async function readExportPage(
	db: Db,
	userId: string,
	after: number,
	limit: number
) {
	const page = await readInsightPage(db, userId, null, after, limit);
	const ids = page.facts.habits.map((h) => h.id);
	const active = and(eq(habits.user_id, userId), isNull(habits.deleted_at));
	const liveIds = db.select({ id: habits.id }).from(habits).where(active);
	const first = after === 0;
	const [seq, org, archive, settings, reuses, daily, weekly] = await db.batch([
		db
			.select({ seq: syncState.seq })
			.from(syncState)
			.where(eq(syncState.user_id, userId)),
		db
			.select({
				version: desktopOrganization.version,
				groups: desktopOrganization.groups,
				classifications: desktopOrganization.classifications,
			})
			.from(desktopOrganization)
			.where(eq(desktopOrganization.user_id, userId)),
		db
			.select({
				version: historyArchive.version,
				placements: historyArchive.placements,
			})
			.from(historyArchive)
			.where(eq(historyArchive.user_id, userId)),
		db
			.select({ timezone: userSettings.timezone })
			.from(userSettings)
			.where(eq(userSettings.user_id, userId)),
		// A page can contain 100 habits. Bind one JSON value to stay below D1's limit.
		db
			.select({
				habit_id: archivedTaskReuses.habit_id,
				source_id: archivedTaskReuses.source_id,
				created_at: archivedTaskReuses.created_at,
			})
			.from(archivedTaskReuses)
			.where(
				and(
					eq(archivedTaskReuses.user_id, userId),
					inArray(archivedTaskReuses.source_id, liveIds),
					sql`${archivedTaskReuses.habit_id} IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`
				)
			)
			.orderBy(archivedTaskReuses.habit_id),
		db
			.select({ id: habits.id })
			.from(habits)
			.where(and(active, first ? undefined : sql`0`)),
		db
			.select({ id: weeklyRoutines.id })
			.from(weeklyRoutines)
			.where(
				and(
					eq(weeklyRoutines.user_id, userId),
					sql`json_extract(${weeklyRoutines.routine}, '$.deleted_at') IS NULL`,
					first ? undefined : sql`0`
				)
			),
	]);
	if (
		(seq[0]?.seq ?? 0) !== page.facts_seq ||
		(org[0]?.version ?? 0) !== page.organization_version
	)
		return null;
	let metadata: ExportMetadata | undefined;
	if (first) {
		const visible = new Set(daily.map((h) => h.id));
		const all = new Set([...visible, ...weekly.map((w) => w.id)]);
		const live = (ids: string[]) => ids.filter((id) => visible.has(id));
		page.facts.merges = page.facts.merges
			.filter((m) => visible.has(m.primaryId))
			.map((m) => ({ ...m, sourceIds: live(m.sourceIds) }))
			.filter((m) => m.sourceIds.length);
		const groups = ExportGroup.array().parse(
			JSON.parse(org[0]?.groups ?? "[]")
		);
		metadata = {
			classifications: Object.fromEntries(
				Object.entries(org[0]?.classifications ?? {}).filter(([id]) =>
					visible.has(id)
				)
			),
			placements: Object.fromEntries(
				Object.entries(archive[0]?.placements ?? {}).filter(([id]) =>
					all.has(id)
				)
			),
			groups: groups
				.map((g) => ({ ...g, habitIds: live(g.habitIds) }))
				.filter((g) => g.habitIds.length),
		};
	}
	return {
		facts: { ...page.facts, completions: page.fullCompletions },
		next: page.next,
		metadata,
		reuses,
		timezone: settings[0]?.timezone ?? DEFAULT_TIME_ZONE,
		revisions: [
			page.facts_seq,
			page.organization_version,
			archive[0]?.version ?? 0,
		],
	};
}
