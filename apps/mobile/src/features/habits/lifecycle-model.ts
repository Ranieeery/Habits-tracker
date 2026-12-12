import type {
	CalendarDate,
	Habit,
	UpdateHabitRequest,
} from "@habits/contracts";
import { pauseRoutine } from "@habits/core";

/** Each update is durable separately. Never retry a local write that succeeded. */
export async function savePauses(
	habits: readonly Habit[],
	today: CalendarDate,
	resume: CalendarDate,
	update: (input: {
		habitId: string;
		changes: UpdateHabitRequest;
	}) => Promise<unknown>
) {
	const failed: Habit[] = [];
	for (const habit of habits) {
		try {
			await update({
				habitId: habit.id,
				changes: {
					lifecycle: pauseRoutine(habit, today, resume),
					expected_lifecycle: habit.lifecycle ?? null,
				},
			});
		} catch {
			failed.push(habit);
		}
	}
	return failed;
}
