import type {
	DayResponse,
	DesktopTaskMerge,
	Habit,
	SummaryDay,
} from "@habits/contracts";
import { activeMerges } from "./organization.ts";
import { summarizeYear, type YearSummaryOptions } from "./views.ts";

type Facts = Parameters<typeof summarizeYear>[1];

// Count original schedules first (including deadline and postponement rules).
// Only then coalesce same-day opportunities and completions by canonical ID.
export function summarizeMergedYear(
	habits: readonly Habit[],
	completions: Facts,
	options: YearSummaryOptions,
	merges: readonly DesktopTaskMerge[],
	scope?: ReadonlySet<string>
): SummaryDay[] {
	const active = activeMerges(habits, merges);
	const members = new Set(active.flatMap((m) => [m.primaryId, ...m.sourceIds]));
	const ordinary = habits.filter(
		(h) => !members.has(h.id) && (!scope || scope.has(h.id))
	);
	const days = summarizeYear(ordinary, completions, options);
	if (!active.length) return days;
	const byDate = new Map(days.map((day) => [day.date, day]));
	const byId = new Map(habits.map((h) => [h.id, h]));
	const records = new Map<string, Facts[number][]>();
	for (const row of completions) {
		if (!members.has(row.habit_id)) continue;
		const rows = records.get(row.habit_id) ?? [];
		rows.push(row);
		records.set(row.habit_id, rows);
	}
	for (const merge of active) {
		if (scope && !scope.has(merge.primaryId)) continue;
		const union = new Map<string, number>();
		for (const id of [merge.primaryId, ...merge.sourceIds]) {
			const h = byId.get(id);
			if (!h) continue;
			for (const day of summarizeYear([h], records.get(id) ?? [], options)) {
				if (id !== merge.primaryId && day.date >= merge.effectiveDate) continue;
				union.set(day.date, Math.max(day.completed, union.get(day.date) ?? 0));
			}
		}
		for (const [date, done] of union) {
			const total = byDate.get(date) ?? { date, possible: 0, completed: 0 };
			total.possible++;
			total.completed += done;
			byDate.set(date, total);
		}
	}
	return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function mergedDay(
	day: DayResponse,
	habits: readonly Habit[],
	merges: readonly DesktopTaskMerge[]
): DayResponse {
	const active = activeMerges(habits, merges);
	if (!active.length) return day;
	const byId = new Map(habits.map((h) => [h.id, h]));
	const aliases = new Map<string, string | null>();
	const locked = new Set<string>();
	for (const m of active) {
		const historical = day.date < m.effectiveDate;
		if (historical) locked.add(m.primaryId);
		for (const id of m.sourceIds)
			aliases.set(id, historical ? m.primaryId : null);
	}
	const canonical = (id: string) => (aliases.has(id) ? aliases.get(id) : id);
	const shown = (id: string) => !aliases.has(id) && !locked.has(id);
	const possible = new Map<string, Habit>();
	for (const habit of day.possible_habits) {
		const id = canonical(habit.id);
		if (id) possible.set(id, byId.get(id)!);
	}
	const exceptions = new Map<string, Habit>();
	for (const h of day.exceptions ?? []) {
		const id = canonical(h.id);
		if (!id || possible.has(id)) continue;
		const row = h.exceptions?.find((e) => e.date === day.date);
		if (!row || exceptions.get(id)?.exceptions?.[0]?.kind === "missed")
			continue;
		exceptions.set(id, { ...byId.get(id)!, exceptions: [row] });
	}
	const completed = new Set<string>();
	for (const original of day.completed_habit_ids) {
		const id = canonical(original);
		if (id) completed.add(id);
	}
	return {
		...day,
		...(day.exceptions && { exceptions: [...exceptions.values()] }),
		possible_habits: [...possible.values()],
		completed_habit_ids: [...completed],
		merged_history_ids: [...locked].filter(
			(id) => possible.has(id) || exceptions.has(id)
		),
		...(day.overdue && {
			overdue: day.overdue.filter((i) => shown(i.habit.id)),
		}),
		...(day.deadline && {
			deadline: day.deadline.filter((i) => shown(i.habit.id)),
		}),
		...(day.deadline_done && {
			deadline_done: day.deadline_done.filter((i) => shown(i.habit_id)),
		}),
		...(day.moved_in && {
			moved_in: day.moved_in.filter((i) => shown(i.habit_id)),
		}),
		...(day.moved_out && {
			moved_out: day.moved_out.filter((i) => shown(i.habit.id)),
		}),
	};
}
