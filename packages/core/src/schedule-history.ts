import type {
	CalendarDate,
	Habit,
	ScheduleEdit,
	ScheduleHistory,
	StoredSchedule,
	UpdateHabitRequest,
} from "@habits/contracts";

type Versioned = Pick<Habit, "schedule" | "schedule_history">;
type Editable = Versioned & Pick<Habit, "start_date" | "lifecycle">;

/** First exclusive boundary after this date, or the current schedule. */
export function previousVersion(
	habit: Pick<Habit, "schedule_history">,
	date: CalendarDate
) {
	const rows = habit.schedule_history;
	if (!rows?.length || date >= rows[rows.length - 1]!.before) return undefined;
	let low = 0,
		high = rows.length - 1;
	while (low < high) {
		const middle = (low + high) >>> 1;
		if (date < rows[middle]!.before) high = middle;
		else low = middle + 1;
	}
	return rows[low];
}
export function scheduleAt(
	habit: Versioned,
	date: CalendarDate
): StoredSchedule {
	return previousVersion(habit, date)?.schedule ?? habit.schedule;
}

/** Adjacent deadline edits are the same task. A previous routine is independent. */
export function deadlinePeriodKey(
	habit: Versioned,
	date: CalendarDate
): string | null {
	if (scheduleAt(habit, date).type !== "deadline") return null;
	const rows = habit.schedule_history ?? [];
	for (let i = rows.length - 1; i >= 0; i--) {
		const row = rows[i]!;
		if (row.before <= date && row.schedule.type !== "deadline")
			return row.before;
	}
	return "initial";
}
export function firstForSchedule(
	habit: Versioned,
	date: CalendarDate,
	completedDates: Iterable<CalendarDate>
) {
	const period = deadlinePeriodKey(habit, date);
	let first: CalendarDate | undefined;
	for (const done of completedDates) {
		if (
			(first === undefined || done < first) &&
			deadlinePeriodKey(habit, done) === period
		)
			first = done;
	}
	return first;
}

export function scheduleEdit(
	habit: Editable,
	today: CalendarDate,
	retroactive = false
): ScheduleEdit {
	return {
		effective_from:
			retroactive || today < habit.start_date ? habit.start_date : today,
		expected_schedule: habit.schedule,
		expected_history: habit.schedule_history ?? [],
	};
}

export function scheduleEditConflict(
	habit: Editable,
	changes: UpdateHabitRequest,
	today?: CalendarDate
) {
	const edit = changes.schedule_edit;
	if (!edit) return false;
	return (
		!changes.schedule ||
		edit.effective_from < habit.start_date ||
		(today !== undefined &&
			edit.effective_from > today &&
			edit.effective_from !== habit.start_date) ||
		JSON.stringify(edit.expected_schedule) !== JSON.stringify(habit.schedule) ||
		JSON.stringify(edit.expected_history) !==
			JSON.stringify(habit.schedule_history ?? [])
	);
}

/** Coalesce edits on the same day. A correction from the start resets the timeline. */
export function historyBeforeEdit(
	habit: Editable,
	from: CalendarDate
): ScheduleHistory {
	if (from <= habit.start_date) return [];
	const rows = habit.schedule_history ?? [];
	const history = rows.filter((row) => row.before < from);
	const previous = rows.find((row) => row.before >= from);
	const start = history.at(-1)?.before ?? habit.start_date;
	const life = previous ? previous.lifecycle : habit.lifecycle;
	const pauses =
		life?.pauses.filter((p) => p.start_date < from && p.resume_date > start) ??
		[];
	const end_date =
		life?.end_date && life.end_date < from ? life.end_date : null;
	history.push({
		before: from,
		schedule: previous?.schedule ?? habit.schedule,
		...((pauses.length || end_date) && { lifecycle: { end_date, pauses } }),
	});
	return history;
}
