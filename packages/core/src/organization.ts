import {
	type CalendarDate,
	type DesktopHabitClassification,
	type DesktopOrganization,
	type DesktopTaskMerge,
	type Habit,
	isSupportedSchedule,
} from "@habits/contracts";

type HabitIdentity = Pick<Habit, "id"> & { deleted_at?: number | null };

/**
 * Merges whose primary task is still live (`deleted_at === null`).
 * Soft-deleting the primary suspends the merge; restoring reactivates it.
 */
export function activeMerges(
	habits: readonly HabitIdentity[],
	merges: readonly DesktopTaskMerge[],
	extraLiveIds?: ReadonlySet<string>
): DesktopTaskMerge[] {
	const known = new Map<string, boolean>();
	for (const habit of habits) {
		known.set(habit.id, habit.deleted_at == null);
	}
	return merges.filter((merge) => {
		const inHabits = known.get(merge.primaryId);
		return inHabits !== undefined
			? inHabits
			: (extraLiveIds?.has(merge.primaryId) ?? false);
	});
}

/** Source habit IDs hidden by active merges. */
export function mergedSourceIds(
	habits: readonly HabitIdentity[],
	organization?: { merges: readonly DesktopTaskMerge[] }
): Set<string> {
	if (!organization?.merges.length) return new Set();
	return new Set(
		activeMerges(habits, organization.merges).flatMap(
			({ sourceIds }) => sourceIds
		)
	);
}

/**
 * Effective category (`routine` or `task`) for a habit:
 * merge participants are always `task`, then explicit account overrides,
 * then schedule defaults (`once`/`deadline` -> `task`, others -> `routine`).
 */
export function habitClassification(
	habit: Pick<Habit, "id" | "schedule">,
	organization?: {
		classifications: DesktopOrganization["classifications"];
		merges: readonly DesktopTaskMerge[];
	}
): DesktopHabitClassification | null {
	if (
		organization?.merges.some(
			({ primaryId, sourceIds }) =>
				primaryId === habit.id || sourceIds.includes(habit.id)
		)
	) {
		return "task";
	}
	const explicit = organization?.classifications[habit.id];
	if (explicit) return explicit;
	if (!isSupportedSchedule(habit.schedule)) return null;
	return habit.schedule.type === "once" || habit.schedule.type === "deadline"
		? "task"
		: "routine";
}

function normalizeForSearch(text: string): string {
	return text
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.toLocaleLowerCase("pt-BR");
}

/** Accent-insensitive pt-BR substring match for habit search fields. */
export function matchesHabitName(name: string, query: string): boolean {
	return normalizeForSearch(name).includes(normalizeForSearch(query.trim()));
}

export interface MergeWriteConflict {
	reason: "merged_source" | "merged_history";
	merge_id: string;
	primary_id: string;
	effective_date: CalendarDate;
}

/**
 * Detects whether a write (completion or postponement) targets a merged
 * source task or a unified historical date (`date < effectiveDate`) on an
 * active merge's primary task.
 */
export function findMergeWriteConflict(
	habitId: string,
	dates: CalendarDate | readonly CalendarDate[],
	habits: readonly HabitIdentity[],
	merges: readonly DesktopTaskMerge[],
	extraLiveIds?: ReadonlySet<string>
): MergeWriteConflict | null {
	if (!merges.length) return null;
	const active = activeMerges(habits, merges, extraLiveIds);
	const list = typeof dates === "string" ? [dates] : dates;
	for (const merge of active) {
		if (merge.sourceIds.includes(habitId)) {
			return {
				reason: "merged_source",
				merge_id: merge.id,
				primary_id: merge.primaryId,
				effective_date: merge.effectiveDate,
			};
		}
		if (
			habitId === merge.primaryId &&
			list.some((date) => date < merge.effectiveDate)
		) {
			return {
				reason: "merged_history",
				merge_id: merge.id,
				primary_id: merge.primaryId,
				effective_date: merge.effectiveDate,
			};
		}
	}
	return null;
}

/** Available actions for a non-merged item. Pinning keeps the current category after schedule edits. */
export function classificationMenuState(
	current: DesktopHabitClassification | null,
	explicit: DesktopHabitClassification | undefined
) {
	const actions: { value: DesktopHabitClassification | null; label: string }[] =
		[];
	if (current !== "task")
		actions.push({ value: "task", label: "Classificar como tarefa" });
	if (current !== "routine")
		actions.push({ value: "routine", label: "Classificar como rotina" });
	if (explicit)
		actions.push({ value: null, label: "Restaurar classificação automática" });
	else if (current)
		actions.push({ value: current, label: "Fixar classificação atual" });
	const category = current === "task" ? "Tarefa" : "Rotina";
	return {
		description: current
			? category + (explicit ? " · Manual" : " · Automática")
			: "Sem classificação",
		actions,
	};
}
