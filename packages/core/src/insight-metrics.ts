import type { Goal, Habit, InsightFacts, WeeklyGoal } from "@habits/contracts";
import { addDays, eachDay, localDateAt, startOfWeek } from "./dates.ts";
import { completionPeriod, firstCompletions, deadlineOf } from "./deadline.ts";
import { exceptionAt } from "./exception.ts";
import { goalAt } from "./goal.ts";
import { goalProgress } from "./goal-progress.ts";
import { activeMerges } from "./organization.ts";
import { overdueOccurrence, type OverdueOptions } from "./overdue.ts";
import { moveFrom, moveTo, rescheduleIndex } from "./reschedule-index.ts";
import { countOn, matchesSchedule } from "./schedule.ts";
import { previousVersion, scheduleAt } from "./schedule-history.ts";
import { weeklyProgress } from "./weekly-progress.ts";
import { weeklyRate, type WeeklySummary } from "./weekly-summary.ts";

export interface InsightMetricOptions {
	from: string;
	to: string;
	today: string;
	timeZone: string;
	habitIds?: readonly string[];
}

export interface InsightOccurrence {
	habitId: string;
	sourceId: string;
	date: string;
	originDate: string;
	dueDate: string;
	movedTo: string | null;
	recoveredOn: string | null;
	counted: boolean;
	done: boolean;
	status:
		| "done"
		| "missed"
		| "pending"
		| "unfulfilled"
		| "recovered"
		| "excused"
		| "postponed"
		| "paused";
	actionable: boolean;
	goal: Goal;
	total: number | null;
	includesLaterProgress: boolean;
}

export interface InsightValue {
	habitId: string;
	basis: "daily" | "weekly";
	mode: WeeklyGoal["type"];
	unit: string | null;
	/** In the contract's units, including thousandths for quantities. */
	total: number;
	average: number;
	positive: number;
	possible: number;
	completed: number;
	ratio: number;
}

function indexBy<T>(rows: readonly T[], key: (row: T) => string) {
	const grouped = new Map<string, T[]>();
	for (const row of rows) {
		const id = key(row);
		const group = grouped.get(id) ?? [];
		group.push(row);
		grouped.set(id, group);
	}
	return grouped;
}

function rate(completed = 0, possible = 0) {
	return { completed, possible, ratio: possible ? completed / possible : null };
}
function include(result: ReturnType<typeof rate>, done: boolean) {
	result.possible++;
	if (done) result.completed++;
	result.ratio = result.completed / result.possible;
}

function accumulate(
	groups: Map<string, InsightValue>,
	habitId: string,
	basis: InsightValue["basis"],
	goal: WeeklyGoal,
	total: number,
	done: boolean
) {
	const mode = goal.type;
	const unit = mode === "quantity" ? goal.unit : null;
	const key = JSON.stringify([habitId, basis, mode, unit]);
	const group = groups.get(key) ?? {
		habitId,
		basis,
		mode,
		unit,
		total: 0,
		average: 0,
		positive: 0,
		possible: 0,
		completed: 0,
		ratio: 0,
	};
	group.total += total;
	if (!Number.isSafeInteger(group.total))
		throw new RangeError("Unsafe insight total");
	group.possible++;
	if (total > 0) group.positive++;
	if (done) group.completed++;
	group.average = group.total / group.possible;
	group.ratio = group.completed / group.possible;
	groups.set(key, group);
}

function paused(habit: Habit, date: string) {
	const previous = previousVersion(habit, date);
	const life = previous ? previous.lifecycle : habit.lifecycle;
	return (
		date >= habit.start_date &&
		life?.pauses.some((p) => p.start_date <= date && date < p.resume_date) &&
		matchesSchedule(scheduleAt(habit, date), date)
	);
}

// Evaluate recovery on the original completion day. A later archive or
// completion must not retroactively make a valid recovery disappear.
function recoveriesFor(
	habit: Habit,
	dates: Set<string>,
	options: OverdueOptions
) {
	const byDate = new Map<string, string>();
	const byDue = new Map<string, string>();
	const archive =
		habit.archived_at === null
			? null
			: localDateAt(habit.archived_at, options.timeZone);
	const historical = archive ? { ...habit, archived_at: null } : habit;
	const seen = new Set<string>();
	for (const day of [...dates].sort()) {
		if (archive && day > archive) break;
		seen.add(day);
		const recovered = overdueOccurrence(historical, seen, day, options);
		if (!recovered?.completedToday) continue;
		byDate.set(day, recovered.since);
		byDue.set(recovered.since, day);
	}
	return { byDate, byDue };
}

function occurrenceStatus(
	done: boolean,
	counted: boolean,
	late: string | undefined,
	exception: ReturnType<typeof exceptionAt>,
	moved: boolean,
	today: boolean
): InsightOccurrence["status"] {
	if (late) return "recovered";
	if (done) return "done";
	if (exception) return exception.kind;
	if (moved) return "postponed";
	if (!counted) return "paused";
	return today ? "pending" : "unfulfilled";
}

function dailyContext(facts: InsightFacts, today: string, timeZone: string) {
	const completions = facts.completions.filter(
		(c) => c.date <= today && c.deleted_at === null
	);
	const reschedules = rescheduleIndex(facts.reschedules, completions);
	const options = {
		timeZone,
		reschedules,
		...(facts.recurringOverdueFrom && {
			recurringOverdueFrom: facts.recurringOverdueFrom,
		}),
	};
	const first = firstCompletions(completions, facts.habits);
	const records = indexBy(completions, (c) => c.habit_id);
	const goals = new Map(facts.goalStates.map((s) => [s.habit_id, s.history]));
	const progress = indexBy(
		facts.goalEntries.filter((e) => e.mutation.date <= today),
		(e) => e.mutation.habit_id + "|" + e.mutation.origin_date
	);
	// A quantitative completion carries its own origin. Preserve it even if
	// subsequent edits changed the window for recovering binary obligations.
	const quantitative = new Map<string, Map<string, string>>();
	const byId = new Map(facts.habits.map((h) => [h.id, h]));
	for (const entries of progress.values()) {
		const { habit_id, origin_date } = entries[0]!.mutation;
		const habit = byId.get(habit_id);
		const goal = goalAt(goals.get(habit_id), origin_date);
		if (!habit || goal.type === "binary") continue;
		const completedOn = goalProgress(goal, entries)?.completedOn;
		if (!completedOn) continue;
		const links = quantitative.get(habit_id) ?? new Map<string, string>();
		links.set(
			completedOn,
			moveFrom(habit, origin_date, reschedules)?.effective ?? origin_date
		);
		quantitative.set(habit_id, links);
	}
	function links(habit: Habit) {
		const completed = new Set(records.get(habit.id)?.map((c) => c.date));
		const { byDate, byDue } = recoveriesFor(habit, completed, options);
		for (const [day, due] of quantitative.get(habit.id) ?? []) {
			if (!completed.has(day)) continue;
			const inferred = byDate.get(day);
			if (inferred) {
				byDue.delete(inferred);
				byDate.delete(day);
			}
			if (day > due) {
				byDate.set(day, due);
				byDue.set(due, day);
			}
		}

		return { byDate, byDue, completed };
	}
	return { links, options, reschedules, first, goals, progress };
}

/** Same recovery evidence as Insights, without expanding a timeline or
 * collapsing distinct source IDs into a merged presentation. */
export function recoveryLinks(
	facts: InsightFacts,
	today: string,
	timeZone: string
) {
	const { links, reschedules } = dailyContext(facts, today, timeZone);
	const result = new Map<string, { origin_date: string; due_date: string }>();
	for (const habit of facts.habits) {
		for (const [date, due] of links(habit).byDate) {
			result.set(habit.id + "|" + date, {
				origin_date: moveTo(habit, due, reschedules)?.original ?? due,
				due_date: due,
			});
		}
	}
	return result;
}

function dailyRows(
	facts: InsightFacts,
	range: InsightMetricOptions,
	dates: string[],
	selected: (id: string) => boolean,
	aliases: Map<string, { primaryId: string; effectiveDate: string }>
) {
	const { today, timeZone, to } = range;
	const { links, options, reschedules, first, goals, progress } = dailyContext(
		facts,
		today,
		timeZone
	);
	const rows = new Map<string, InsightOccurrence>();
	for (const habit of facts.habits) {
		const alias = aliases.get(habit.id);
		const habitId = alias?.primaryId ?? habit.id;
		if (habit.deleted_at !== null || !selected(habitId)) continue;

		const { byDate, byDue, completed } = links(habit);
		const overdue = overdueOccurrence(habit, completed, today, options);
		for (const date of dates) {
			if (alias && date >= alias.effectiveDate) break;
			const { counted, done } = countOn(
				habit,
				date,
				completed.has(date),
				options,
				first.get(completionPeriod(habit, date)) ?? null
			);
			const moved = moveFrom(habit, date, reschedules);
			const exception = exceptionAt(habit, date);
			if (!counted && !moved && !exception && !paused(habit, date)) continue;
			const late = done ? byDate.get(date) : undefined;
			const deadline = deadlineOf(scheduleAt(habit, date));
			const dueDate =
				late ??
				(deadline
					? (moveFrom(habit, deadline.due_date, reschedules)?.effective ??
						deadline.due_date)
					: date);
			const originDate =
				moveTo(habit, dueDate, reschedules)?.original ?? dueDate;
			const goal = goalAt(goals.get(habit.id), originDate);
			const entries = progress.get(habit.id + "|" + originDate) ?? [];
			const balance =
				goal.type === "binary" ? null : goalProgress(goal, entries);
			if (goal.type !== "binary" && !balance)
				throw new RangeError("Invalid insight ledger");
			const row: InsightOccurrence = {
				habitId,
				sourceId: habit.id,
				date,
				originDate,
				dueDate,
				movedTo: moved?.effective ?? null,
				recoveredOn: late ? date : (byDue.get(date) ?? null),
				counted,
				done,
				status: occurrenceStatus(
					done,
					counted,
					late,
					exception,
					!!moved,
					date === today
				),
				actionable:
					counted &&
					!done &&
					!exception &&
					(date === today ||
						(overdue?.since === date && !overdue.completedToday)),
				goal,
				total: balance?.total ?? null,
				includesLaterProgress: entries.some((e) => e.mutation.date > to),
			};
			// Collapse a merged task only after resolving each original schedule.
			// A same-day planned success outranks a recovered success.
			const key = habitId + "|" + date;
			const existing = rows.get(key);
			if (!existing || rank(row) > rank(existing)) rows.set(key, row);
		}
	}
	return [...rows.values()].sort(
		(a, b) => b.date.localeCompare(a.date) || a.habitId.localeCompare(b.habitId)
	);
}
function rank(row: InsightOccurrence) {
	return row.status === "done" ? 4 : row.done ? 3 : row.counted ? 2 : 1;
}

/** Consume only complete account snapshots. Totals stop yesterday. Today's
 * separate daily row and open week remain available for the live review. */
export function insightMetrics(
	facts: InsightFacts,
	range: InsightMetricOptions
) {
	const { today, from, habitIds } = range;
	const to = range.to < today ? range.to : today;
	const dates = eachDay(from, to);
	const scope = new Set(habitIds);
	const selected = (id: string) => !scope.size || scope.has(id);
	const aliases = new Map(
		activeMerges(facts.habits, facts.merges).flatMap((m) =>
			m.sourceIds.map((id) => [id, m] as const)
		)
	);
	const known = new Set(
		[...facts.habits, ...facts.weeklyRoutines]
			.filter((h) => h.deleted_at === null && !aliases.has(h.id))
			.map((h) => h.id)
	);
	const unavailableIds = [...scope].filter((id) => !known.has(id));
	const activity = rate(),
		planned = rate();
	const dailyIds = new Set<string>(),
		weeklyIds = new Set<string>();
	const values = new Map<string, InsightValue>();
	const days = dates.map((date) => ({
		date,
		activity: rate(),
		planned: rate(),
		recovered: 0,
	}));
	const byDate = new Map(days.map((d) => [d.date, d]));
	const occurrences = dailyRows(facts, range, dates, selected, aliases);
	const recoveries: InsightOccurrence[] = [];
	for (const row of occurrences) {
		if (!row.counted) continue;
		const day = byDate.get(row.date)!;
		include(day.activity, row.done);
		if (row.status === "recovered") day.recovered++;
		else include(day.planned, row.done);
		if (row.date >= today) continue;
		dailyIds.add(row.habitId);
		include(activity, row.done);
		if (row.status === "recovered") {
			recoveries.push(row);
			continue;
		}
		include(planned, row.done);
		if (row.goal.type !== "binary")
			accumulate(values, row.habitId, "daily", row.goal, row.total!, row.done);
	}

	const weeks: { habitId: string; summary: WeeklySummary; goal: WeeklyGoal }[] =
		[];
	const recorded = new Set<string>(),
		tracked = new Set<string>();
	const ledger = indexBy(
		facts.weeklyEntries,
		(e) => e.mutation.habit_id + "|" + e.mutation.week_start
	);
	for (const habit of facts.weeklyRoutines) {
		if (
			habit.deleted_at !== null ||
			!selected(habit.id) ||
			habit.start_date > to ||
			!dates.length
		)
			continue;
		const end = habit.lifecycle.end_date;
		for (
			let start = startOfWeek(from);
			start <= to && (!end || start <= end);
			start = addDays(start, 7)
		) {
			if (addDays(start, 6) < habit.start_date) continue;
			const snapshot = weeklyProgress(
				{ habit, history: habit.history, today },
				start,
				ledger.get(habit.id + "|" + start) ?? []
			);
			if (!snapshot) throw new RangeError("Invalid weekly insight snapshot");
			const {
				summary,
				version: { goal },
			} = snapshot;
			for (const day of summary.days) {
				if (day.date < from || day.date > to) continue;
				if (day.active || day.total > 0) tracked.add(day.date);
				if (day.total > 0) recorded.add(day.date);
			}
			// Edge weeks contribute recorded days, but only the closing Saturday
			// selects a result. The current week remains visible on live review.
			if (summary.end > to && !(summary.phase === "open" && to === today))
				continue;
			weeks.push({ habitId: habit.id, summary, goal });
			if (summary.outcome === null) continue;
			weeklyIds.add(habit.id);
			accumulate(
				values,
				habit.id,
				"weekly",
				goal,
				summary.total,
				summary.outcome === "met"
			);
		}
	}
	weeks.sort(
		(a, b) =>
			b.summary.start.localeCompare(a.summary.start) ||
			a.habitId.localeCompare(b.habitId)
	);
	return {
		activity,
		planned,
		weekly: weeklyRate(
			weeks.map((w) => w.summary),
			from,
			to
		),
		days,
		occurrences,
		recoveries,
		weeks,
		values: [...values.values()],
		weeklyDaysWithProgress: recorded.size,
		weeklyRecordedDates: [...recorded].sort(),
		weeklyTrackedDays: tracked.size,
		dailyIds: [...dailyIds].sort(),
		weeklyIds: [...weeklyIds].sort(),
		unavailableIds,
	};
}
export type InsightMetrics = ReturnType<typeof insightMetrics>;
