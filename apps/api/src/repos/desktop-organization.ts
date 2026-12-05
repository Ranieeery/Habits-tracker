import type {
	ApiErrorBody,
	CalendarDate,
	ConfirmDesktopTaskMergeRequest,
	DesktopOrganization,
	DesktopTaskMergePreview,
	DesktopTaskMergePreviewRequest,
	Habit,
	UpdateDesktopOrganizationRequest,
} from "@habits/contracts";
import {
	findMergeWriteConflict,
	rescheduleIndex,
	summarizeMergedYear,
	summarizeYear,
} from "@habits/core";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { fromHabitRow, fromRescheduleRow } from "../db/records.ts";
import {
	completions,
	desktopOrganization,
	habitReschedules,
	habits,
	syncState,
	userSettings,
} from "../db/schema.ts";
import { getHabit } from "./habits.ts";

const emptyOrganization: DesktopOrganization = {
	version: 0,
	classifications: {},
	merges: [],
};

function organizationQuery(db: Db, userId: string) {
	return db
		.select({
			version: desktopOrganization.version,
			classifications: desktopOrganization.classifications,
			merges: desktopOrganization.merges,
		})
		.from(desktopOrganization)
		.where(eq(desktopOrganization.user_id, userId));
}

export async function readDesktopOrganization(db: Db, userId: string) {
	const [row] = await organizationQuery(db, userId);
	return row ?? emptyOrganization;
}

/**
 * Checks whether writing a completion or postponement on `habit` for `dates`
 * conflicts with an active task merge (targeting a source task or a unified
 * historical date on its primary task). Returns a 409 `ApiErrorBody` or null.
 */
export async function checkHabitMergeWriteConflict(
	db: Db,
	userId: string,
	habit: Habit,
	dates: CalendarDate | readonly CalendarDate[],
	organization?: DesktopOrganization
): Promise<ApiErrorBody | null> {
	const org = organization ?? (await readDesktopOrganization(db, userId));
	if (!org.merges.length) return null;
	const candidatePrimaryIds = new Set(
		org.merges
			.filter(
				(merge) =>
					merge.primaryId !== habit.id && merge.sourceIds.includes(habit.id)
			)
			.map((merge) => merge.primaryId)
	);
	const extraHabits: Habit[] = [];
	for (const primaryId of candidatePrimaryIds) {
		const primary = await getHabit(db, userId, primaryId);
		if (primary) extraHabits.push(primary);
	}
	const conflict = findMergeWriteConflict(
		habit.id,
		dates,
		[habit, ...extraHabits],
		org.merges
	);
	if (!conflict) return null;
	return {
		code: "conflict",
		message:
			conflict.reason === "merged_source"
				? "Habit was merged into another task"
				: "Unified historical date cannot be edited while merge is active",
		details: conflict,
	};
}

function mergeIds({ primaryId, sourceIds }: DesktopTaskMergePreviewRequest) {
	return [primaryId, ...sourceIds];
}

function hasMatchingMerge(
	organization: DesktopOrganization,
	{ id, primaryId, sourceIds, effectiveDate }: ConfirmDesktopTaskMergeRequest
) {
	return organization.merges.some(
		(merge) =>
			merge.id === id &&
			merge.primaryId === primaryId &&
			merge.effectiveDate === effectiveDate &&
			merge.sourceIds.length === sourceIds.length &&
			merge.sourceIds.every((sourceId, index) => sourceId === sourceIds[index])
	);
}

export async function writeDesktopOrganization(
	db: Db,
	userId: string,
	{ version, classifications }: UpdateDesktopOrganizationRequest
): Promise<
	DesktopOrganization | "conflict" | "invalid_habit" | "merged_habit"
> {
	const current = await readDesktopOrganization(db, userId);
	if (current.version !== version) return "conflict";
	if (
		current.merges
			.flatMap(mergeIds)
			.some((id) => classifications[id] !== current.classifications[id])
	) {
		return "merged_habit";
	}

	const serialized = JSON.stringify(classifications);
	// Validate ownership and the version in the same statement that saves.
	// Soft-deleted habits may keep their existing classification for restore.
	const updated = await db.get<{ version: number }>(sql`
		WITH previous AS (
			SELECT version, classifications FROM ${desktopOrganization} WHERE user_id = ${userId}
		)
		INSERT INTO ${desktopOrganization} (user_id, version, classifications, groups)
		SELECT ${userId}, ${version} + 1, ${serialized}, '[]'
		WHERE ${version} = COALESCE((SELECT version FROM previous), 0)
		AND NOT EXISTS (
			SELECT 1 FROM json_each(${serialized}) AS entry
			LEFT JOIN ${habits} AS h ON h.id = entry.key AND h.user_id = ${userId}
			WHERE h.id IS NULL
				OR (h.deleted_at IS NOT NULL AND entry.value IS NOT (
					SELECT json_extract(classifications, '$."' || entry.key || '"') FROM previous
				))
		)
		ON CONFLICT(user_id) DO UPDATE SET
			version = excluded.version, classifications = excluded.classifications
		RETURNING version
	`);
	if (updated) return { ...current, classifications, version: updated.version };

	const latest = await readDesktopOrganization(db, userId);
	return latest.version === version ? "invalid_habit" : "conflict";
}

type MergeProblem =
	"conflict" | "invalid_habit" | "merged_habit" | "unmatched_completion";

async function mergeSnapshot(
	db: Db,
	userId: string,
	selection: DesktopTaskMergePreviewRequest,
	effectiveDate: string,
	timeZone: string,
	expected?: ConfirmDesktopTaskMergeRequest
) {
	const ids = new Set(mergeIds(selection));
	const serialized = JSON.stringify([...ids]);
	const [organizations, sequences, candidates, completionRows, rescheduleRows] =
		await db.batch([
			organizationQuery(db, userId),
			db
				.select({ seq: syncState.seq })
				.from(syncState)
				.where(eq(syncState.user_id, userId)),
			db
				.select()
				.from(habits)
				.where(
					and(
						eq(habits.user_id, userId),
						isNull(habits.deleted_at),
						sql`${habits.id} IN (SELECT value FROM json_each(${serialized}))`
					)
				),
			db
				.select({
					date: completions.date,
					habit_id: completions.habit_id,
					deleted_at: completions.deleted_at,
				})
				.from(completions)
				.where(
					and(
						eq(completions.user_id, userId),
						isNull(completions.deleted_at),
						sql`${completions.habit_id} IN (SELECT value FROM json_each(${serialized}))`
					)
				)
				.orderBy(completions.date),
			db
				.select()
				.from(habitReschedules)
				.where(
					and(
						eq(habitReschedules.user_id, userId),
						isNull(habitReschedules.deleted_at),
						sql`${habitReschedules.habit_id} IN (SELECT value FROM json_each(${serialized}))`
					)
				),
		]);
	const organization = organizations[0] ?? emptyOrganization;
	const syncVersion = sequences[0]?.seq ?? 0;
	if (
		expected &&
		(expected.version !== organization.version ||
			expected.syncVersion !== syncVersion ||
			expected.effectiveDate !== effectiveDate)
	) {
		return { organization, problem: "conflict" as const };
	}
	const eligible =
		candidates.length === ids.size &&
		candidates.every(({ id, schedule }) => {
			const classification = organization.classifications[id];
			return (
				classification === "task" ||
				(classification === undefined &&
					(schedule.type === "once" || schedule.type === "deadline"))
			);
		});
	const memberInMerge = organization.merges.some((merge) =>
		mergeIds(merge).some((id) => ids.has(id))
	);
	// Only the first live completion of a deadline contributes to the map.
	const deadlines = new Set(
		candidates.filter((h) => h.schedule.type === "deadline").map((h) => h.id)
	);
	const seen = new Set<string>();
	const counted = completionRows.filter((row) => {
		if (!deadlines.has(row.habit_id)) return true;
		if (seen.has(row.habit_id)) return false;
		seen.add(row.habit_id);
		return true;
	});
	const primaryDays = new Set(
		counted
			.filter((row) => row.habit_id === selection.primaryId)
			.map(({ date }) => date)
	);
	const sourceDays = new Set(
		counted
			.filter((row) => row.habit_id !== selection.primaryId)
			.map(({ date }) => date)
	);
	const unmatched = [...sourceDays].some(
		(date) => date >= effectiveDate && !primaryDays.has(date)
	);
	const historicalCompletedDates = [...sourceDays].filter(
		(date) => date < effectiveDate
	);
	const historicalAddedDates = historicalCompletedDates.filter(
		(date) => !primaryDays.has(date)
	);
	const startDate = candidates.reduce(
		(earliest, { start_date }) =>
			start_date < earliest ? start_date : earliest,
		counted[0]?.date ?? candidates[0]?.start_date ?? effectiveDate
	);
	const problem: MergeProblem | null = !eligible
		? "invalid_habit"
		: memberInMerge
			? "merged_habit"
			: unmatched
				? "unmatched_completion"
				: null;
	if (problem) return { organization, problem };

	const throughYear = Number(effectiveDate.slice(0, 4));
	const fromYear = Math.min(
		throughYear,
		Math.max(throughYear - 24, Number(startDate.slice(0, 4)))
	);
	const records = candidates.map(fromHabitRow);
	const reschedules = rescheduleIndex(
		rescheduleRows.map(fromRescheduleRow),
		completionRows
	);
	const trialMerge = {
		...selection,
		id: selection.primaryId,
		effectiveDate,
		startDate,
	};
	const changedDays: NonNullable<
		DesktopTaskMergePreview["impact"]["changedDays"]
	> = [];
	const before = { possible: 0, completed: 0 };
	const after = { possible: 0, completed: 0 };
	for (let year = fromYear; year <= throughYear; year++) {
		const options = { year, today: effectiveDate, timeZone, reschedules };
		const originals = summarizeYear(records, completionRows, options);
		const unified = summarizeMergedYear(records, completionRows, options, [
			trialMerge,
		]);
		const result = new Map(unified.map((day) => [day.date, day]));
		for (const day of originals) {
			const merged = result.get(day.date);
			const afterPossible = merged?.possible ?? 0,
				afterCompleted = merged?.completed ?? 0;
			if (day.possible !== afterPossible || day.completed !== afterCompleted)
				changedDays.push({
					date: day.date,
					beforePossible: day.possible,
					beforeCompleted: day.completed,
					afterPossible,
					afterCompleted,
				});
			before.possible += day.possible;
			before.completed += day.completed;
		}
		for (const day of unified) {
			after.possible += day.possible;
			after.completed += day.completed;
		}
	}
	const preview: DesktopTaskMergePreview = {
		primaryId: selection.primaryId,
		sourceIds: selection.sourceIds,
		effectiveDate,
		startDate,
		version: organization.version,
		syncVersion,
		historicalCompletedDates,
		historicalAddedDates,
		impact: { fromYear, throughYear, before, after, changedDays },
	};
	return { organization, preview };
}

export async function previewDesktopTaskMerge(
	db: Db,
	userId: string,
	selection: DesktopTaskMergePreviewRequest,
	effectiveDate: string,
	timeZone: string
): Promise<DesktopTaskMergePreview | MergeProblem> {
	const { preview, problem } = await mergeSnapshot(
		db,
		userId,
		selection,
		effectiveDate,
		timeZone
	);
	return problem ?? preview;
}

export async function confirmDesktopTaskMerge(
	db: Db,
	userId: string,
	request: ConfirmDesktopTaskMergeRequest,
	effectiveDate: string,
	timeZone: string
): Promise<DesktopOrganization | MergeProblem> {
	const { id, primaryId, sourceIds, version, syncVersion } = request;
	const snapshot = await mergeSnapshot(
		db,
		userId,
		request,
		effectiveDate,
		timeZone,
		request
	);
	const { organization, preview, problem } = snapshot;
	if (organization.merges.some((merge) => merge.id === id)) {
		return hasMatchingMerge(organization, request) ? organization : "conflict";
	}
	if (problem) return problem;
	if (
		request.startDate !== preview.startDate ||
		JSON.stringify(request.historicalCompletedDates) !==
			JSON.stringify(preview.historicalCompletedDates) ||
		JSON.stringify(request.historicalAddedDates) !==
			JSON.stringify(preview.historicalAddedDates) ||
		request.impact.fromYear !== preview.impact.fromYear ||
		request.impact.throughYear !== preview.impact.throughYear ||
		request.impact.before.possible !== preview.impact.before.possible ||
		request.impact.before.completed !== preview.impact.before.completed ||
		request.impact.after.possible !== preview.impact.after.possible ||
		request.impact.after.completed !== preview.impact.after.completed
	) {
		return "conflict";
	}

	const merges = [
		...organization.merges,
		{ id, primaryId, sourceIds, effectiveDate, startDate: preview.startDate },
	];
	// Preview validation depends only on organization, the sync sequence and
	// account today. Recheck all persisted inputs in the SQLite write itself.
	const updated = await db.get<{ version: number }>(sql`
		INSERT INTO ${desktopOrganization} (user_id, version, classifications, groups, merges)
		SELECT ${userId}, ${version} + 1, '{}', '[]', ${JSON.stringify(merges)}
		WHERE ${version} = COALESCE((SELECT version FROM ${desktopOrganization} WHERE user_id = ${userId}), 0)
		AND ${syncVersion} = COALESCE((SELECT seq FROM ${syncState} WHERE user_id = ${userId}), 0)
		AND EXISTS (SELECT 1 FROM ${userSettings} WHERE user_id = ${userId} AND timezone = ${timeZone})
		ON CONFLICT(user_id) DO UPDATE SET version = excluded.version, merges = excluded.merges
		RETURNING version
	`);
	if (updated) return { ...organization, merges, version: updated.version };
	const latest = await readDesktopOrganization(db, userId);
	return hasMatchingMerge(latest, request) ? latest : "conflict";
}

export async function undoDesktopTaskMerge(
	db: Db,
	userId: string,
	id: string,
	version: number
): Promise<DesktopOrganization | "conflict" | "not_found"> {
	const current = await readDesktopOrganization(db, userId);
	if (current.version !== version) return "conflict";
	const merges = current.merges.filter((merge) => merge.id !== id);
	if (merges.length === current.merges.length) return "not_found";
	const [updated] = await db
		.update(desktopOrganization)
		.set({ merges, version: version + 1 })
		.where(
			and(
				eq(desktopOrganization.user_id, userId),
				eq(desktopOrganization.version, version)
			)
		)
		.returning({ version: desktopOrganization.version });
	return updated
		? { ...current, merges, version: updated.version }
		: "conflict";
}
