import {
	type DesktopHabitClassification,
	type DesktopOrganization,
	type Habit,
	isSupportedSchedule,
} from "@habits/contracts";

export function habitClassification(
	habit: Pick<Habit, "id" | "schedule">,
	organization?: DesktopOrganization
): DesktopHabitClassification | null {
	if (
		organization?.merges.some(
			({ primaryId, sourceIds }) =>
				primaryId === habit.id || sourceIds.includes(habit.id)
		)
	)
		return "task";
	const explicit = organization?.classifications[habit.id];
	if (explicit) return explicit;
	if (!isSupportedSchedule(habit.schedule)) return null;
	return habit.schedule.type === "once" || habit.schedule.type === "deadline"
		? "task"
		: "routine";
}

export function mergedSourceIds(
	habits: readonly Pick<Habit, "id">[],
	organization?: DesktopOrganization
) {
	const liveIds = new Set(habits.map(({ id }) => id));
	return new Set(
		organization?.merges.flatMap(({ primaryId, sourceIds }) =>
			liveIds.has(primaryId) ? sourceIds : []
		)
	);
}
