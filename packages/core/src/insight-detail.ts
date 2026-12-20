import {
	isSupportedSchedule,
	type Habit,
	type InsightFacts,
	type Goal,
	type WeeklyGoal,
	type WeeklyRoutine,
	type WeeklyProgressEntry,
} from "@habits/contracts";
import { weeklyProgress } from "./weekly-progress.ts";
import { weeklyRate } from "./weekly-summary.ts";
import { addDays, diffInDays, startOfWeek } from "./dates.ts";
import {
	formatDayMonthYear as dateText,
	formatSchedule,
} from "./schedule-text.ts";
import { scheduleAt, firstForSchedule } from "./schedule-history.ts";
import { habitClassification } from "./organization.ts";
import { managementLists, managementLabels } from "./management.ts";
import { routineStatus } from "./lifecycle.ts";
import { moveFrom, rescheduleIndex } from "./reschedule-index.ts";
import {
	insightMetrics,
	type InsightMetrics,
	type InsightOccurrence,
} from "./insight-metrics.ts";
import { rollingInsightPeriods, insightBounds } from "./insight-periods.ts";
import { percentagePointChange } from "./insights.ts";
import { weeklyStatus } from "./weekly-view.ts";
import { weeklyValue } from "./weekly-form.ts";
import { weeklyVersionAt } from "./weekly-period.ts";
import { goalAt, goalValue } from "./goal.ts";
import type { DateWindow } from "./window.ts";

import type { HeatmapPeriod } from "./heatmap.ts";
import { insightChart } from "./insight-chart.ts";

export type InsightDetailPeriod =
	4 | 12 | (DateWindow & { kind?: HeatmapPeriod });
export const insightDetailFilters = [
	{ id: "all", label: "Todas" },
	{ id: "done", label: "Cumpridas" },
	{ id: "missed", label: "Não cumpridas" },
	{ id: "recovered", label: "Recuperadas" },
	{ id: "excluded", label: "Fora da taxa" },
] as const;
export type InsightDetailFilter = (typeof insightDetailFilters)[number]["id"];
export interface InsightDetailRow {
	date: string;
	end: string;
	label: string;
	result: string;
	notes: string[];
	filter: InsightDetailFilter;
	weekly: boolean;
}
export function filterInsightRows(
	rows: readonly InsightDetailRow[],
	filter: InsightDetailFilter,
	selection?: DateWindow | null
) {
	if (!selection && filter === "all") return rows;
	return rows.filter(
		(row) =>
			(filter === "all" || row.filter === filter) &&
			(!selection || (row.end >= selection.from && row.end <= selection.to))
	);
}

function weeklyState(item: WeeklyRoutine, today: string) {
	return managementLabels[
		item.archived_at !== null
			? "archived"
			: (routineStatus(item, today) ?? "active")
	];
}

/** Index the ledger once for the whole list. Even empty eligible weeks count. */
export function insightWeeklyRows(
	routines: readonly WeeklyRoutine[],
	entries: readonly WeeklyProgressEntry[],
	today: string,
	weeks: 4 | 12
) {
	const { current, previous } = rollingInsightPeriods(today, weeks);
	const first = startOfWeek(previous.from);
	const ledger = new Map<string, WeeklyProgressEntry[]>();
	for (const entry of entries) {
		const { week_start, habit_id } = entry.mutation;
		if (week_start < first || week_start > current.to) continue;
		const key = habit_id + "|" + week_start;
		const group = ledger.get(key) ?? [];
		group.push(entry);
		ledger.set(key, group);
	}
	return routines
		.filter((h) => h.deleted_at === null)
		.map((habit) => {
			const summaries = [];
			const context = { habit, history: habit.history, today };
			for (
				let start = first;
				addDays(start, 6) <= current.to;
				start = addDays(start, 7)
			) {
				if (
					start < habit.start_date ||
					(habit.lifecycle.end_date &&
						addDays(start, 6) > habit.lifecycle.end_date)
				)
					continue;
				const snap = weeklyProgress(
					context,
					start,
					ledger.get(habit.id + "|" + start) ?? []
				);
				if (snap) summaries.push(snap.summary);
			}
			return {
				habit,
				status: weeklyState(habit, today),
				current: weeklyRate(summaries, current.from, current.to),
				previous: weeklyRate(summaries, previous.from, previous.to),
			};
		});
}
interface DetailOptions {
	habitId: string;
	today: string;
	timeZone: string;
	period: InsightDetailPeriod;
	classification?: "routine" | "task" | null;
}

/** Fetch today for live rows only. Compare equal numbers of closed days. */
export function insightDetailWindows(
	period: InsightDetailPeriod,
	today: string
): { current: DateWindow; previous: DateWindow | null } {
	if (typeof period === "number") {
		const { current, previous } = rollingInsightPeriods(today, period);
		return {
			current: { from: current.from, to: today },
			previous: { from: previous.from, to: previous.to },
		};
	}
	const current = {
		from: period.from,
		to: period.to > today ? today : period.to,
	};
	if (!insightBounds(current, today))
		throw new RangeError("Invalid insight detail range");
	const closed =
		diffInDays(current.from, current.to) + Number(current.to < today);
	const from = addDays(current.from, -closed);
	return {
		current,
		previous:
			closed && from >= "1970-01-01"
				? { from, to: addDays(current.from, -1) }
				: null,
	};
}

const resultText: Record<InsightOccurrence["status"], string> = {
	done: "Cumprida",
	missed: "Falta registrada",
	pending: "Pendente",
	unfulfilled: "Não cumprida",
	recovered: "Recuperada",
	excused: "Dispensada",
	postponed: "Adiada",
	paused: "Pausada",
};

export function dailyInsightRow(
	row: InsightOccurrence,
	today: string
): InsightDetailRow {
	const notes: string[] = [];
	if (row.goal.type !== "binary" && row.total !== null) {
		notes.push(
			goalValue(row.total, row.goal) +
				" de " +
				goalValue(row.goal.target, row.goal)
		);
		if (row.includesLaterProgress)
			notes.push("Inclui valor registrado depois do período");
	}
	if (row.movedTo) notes.push("Adiada para " + dateText(row.movedTo));
	else if (row.originDate !== row.dueDate)
		notes.push(
			"Adiada de " + dateText(row.originDate) + " para " + dateText(row.dueDate)
		);
	if (row.status === "recovered")
		notes.push("Devida em " + dateText(row.dueDate));
	else if (row.recoveredOn)
		notes.push("Recuperada em " + dateText(row.recoveredOn));
	else if (row.done && row.date < row.dueDate)
		notes.push("Prazo em " + dateText(row.dueDate));
	if (row.date === today) notes.push("Hoje · fora do resumo até amanhã");
	else if (row.actionable) notes.push("Ainda pode ser recuperada");
	return {
		date: row.date,
		end: row.date,
		label: dateText(row.date),
		result: resultText[row.status],
		notes,
		filter:
			row.status === "recovered"
				? "recovered"
				: !row.counted
					? "excluded"
					: row.done
						? "done"
						: "missed",
		weekly: false,
	};
}

export function weeklyInsightRow({
	summary,
	goal,
}: InsightMetrics["weeks"][number]): InsightDetailRow {
	const notes = [
		weeklyValue(summary.total, goal) + " de " + weeklyValue(goal.target, goal),
	];
	if (summary.outcome === null)
		notes.push(
			summary.phase === "open"
				? "Semana em andamento · fora da taxa"
				: "Fora da taxa"
		);
	return {
		date: summary.start,
		end: summary.end,
		label: dateText(summary.start) + " a " + dateText(summary.end),
		result: weeklyStatus(summary),
		notes,
		weekly: true,
		filter:
			summary.outcome === "met"
				? "done"
				: summary.outcome === "missed"
					? "missed"
					: "excluded",
	};
}

function target(goal: Goal | WeeklyGoal) {
	if (goal.type === "binary") return "Concluído ou não";
	return weeklyValue(goal.target, goal);
}

/** Include the rule in force at the start, followed by effective changes. */
function versions(
	facts: InsightFacts,
	item: Habit | WeeklyRoutine,
	{ from, to }: DateWindow
) {
	const weekly = "history" in item;
	const dailyHistory = weekly
		? undefined
		: facts.goalStates.find((g) => g.habit_id === item.id)?.history;
	const history = weekly ? item.history : (dailyHistory ?? []);
	const start = from > item.start_date ? from : item.start_date;
	const at = (date: string) => {
		if (weekly) {
			const v = weeklyVersionAt(item.history, date);
			return v ? target(v.goal) + " por semana" : "Meta semanal";
		}
		const goal = goalAt(dailyHistory, date);
		return [
			formatSchedule(scheduleAt(item, date)),
			goal.type !== "binary" ? target(goal) : "",
		]
			.filter(Boolean)
			.join(" · ");
	};
	const dates = new Set(history.map((v) => v.effective_date));
	if (!weekly) for (const v of item.schedule_history ?? []) dates.add(v.before);
	const initial = at(start);
	let rule = initial;
	const changes: string[] = [];
	for (const date of [...dates].sort()) {
		if (date <= start || date > to) continue;
		const next = at(date);
		if (next === rule) continue;
		if (!changes.length)
			changes.push(
				"Meta alterada no período",
				dateText(start) + " · " + initial
			);
		changes.push(dateText(date) + " · " + next);
		rule = next;
	}
	return { rule, changes };
}

function describeDaily(
	habit: Habit,
	facts: InsightFacts,
	{ today, timeZone }: DetailOptions
) {
	const schedule = habit.schedule;
	const completions = facts.completions.filter(
		(c) => c.habit_id === habit.id && c.date <= today
	);
	const reschedules = rescheduleIndex(facts.reschedules, facts.completions);
	const task =
		isSupportedSchedule(schedule) &&
		(schedule.type === "once" || schedule.type === "deadline")
			? schedule
			: null;
	const completed = firstForSchedule(
		habit,
		today,
		completions
			.map((c) => c.date)
			.filter((date) => task?.type !== "once" || date >= task.date)
	);
	const { active, history } = managementLists({
		habits: [habit],
		firsts: { [habit.id]: completed },
		today,
		options: { timeZone, reschedules },
	});
	const status = managementLabels[(active[0] ?? history[0])!.status];
	const timeline: string[] = [];
	if (task) {
		const due = task.type === "once" ? task.date : task.due_date;
		timeline.push(
			"Início · " + dateText(habit.start_date),
			(task.type === "once" ? "Data · " : "Prazo · ") + dateText(due)
		);
		if (moveFrom(habit, due, reschedules)) {
			for (const m of facts.reschedules
				.filter(
					(r) =>
						r.habit_id === habit.id &&
						r.deleted_at === null &&
						r.original_date === due
				)
				.sort((a, b) => a.sequence - b.sequence))
				timeline.push(
					"Adiada de " + dateText(m.from_date) + " para " + dateText(m.to_date)
				);
		}
		timeline.push(completed ? "Concluída em " + dateText(completed) : status);
	}
	return { status, timeline };
}

function percent(rate: InsightMetrics["activity"] | undefined) {
	return rate?.ratio == null ? null : Math.round(rate.ratio * 100);
}
function rateText(rate: InsightMetrics["activity"] | undefined) {
	if (!rate || rate.ratio === null) return "Sem dados";
	return percent(rate) + "% · " + rate.completed + "/" + rate.possible;
}

export function insightDetail(
	facts: { current: InsightFacts; previous: InsightFacts | null },
	options: DetailOptions
) {
	const { habitId, today, timeZone, period, classification } = options;
	const { current, previous } = insightDetailWindows(period, today);
	const scope = { today, timeZone, habitIds: [habitId] };
	const item =
		facts.current.habits.find(
			(h) => h.id === habitId && h.deleted_at === null
		) ??
		facts.current.weeklyRoutines.find(
			(h) => h.id === habitId && h.deleted_at === null
		);
	if (!item) return null;
	const metrics = insightMetrics(facts.current, { ...scope, ...current });
	if (metrics.unavailableIds.length) return null;
	const prior =
		previous && facts.previous
			? insightMetrics(facts.previous, { ...scope, ...previous })
			: null;
	const weekly = "history" in item;
	const now = weekly ? metrics.weekly : metrics.activity;
	const before = weekly ? prior?.weekly : prior?.activity;
	const points = percentagePointChange(percent(now), percent(before));
	const kind = weekly
		? ("weekly" as const)
		: (classification ?? habitClassification(item) ?? "routine");
	const description = weekly
		? { status: weeklyState(item, today), timeline: [] as string[] }
		: describeDaily(item, facts.current, options);
	const pending: InsightDetailRow[] = [],
		rows: InsightDetailRow[] = [];
	if (weekly) {
		for (const week of metrics.weeks) {
			const open =
				week.summary.phase === "open" &&
				!week.summary.excused &&
				week.summary.canRegisterToday &&
				week.summary.remaining > 0;
			(open ? pending : rows).push(weeklyInsightRow(week));
		}
	} else {
		for (const row of metrics.occurrences)
			(row.status === "pending" ? pending : rows).push(
				dailyInsightRow(row, today)
			);
	}
	return {
		name: item.name,
		kind,
		...description,
		chart: insightChart(
			metrics,
			current,
			period,
			today,
			weekly,
			description.timeline.length > 0
		),
		...versions(facts.current, item, current),
		summaryLabel: weekly ? "Semanas cumpridas" : "Atividade no mapa",
		current: rateText(now),
		previous: rateText(before),
		change: points === null ? null : (points > 0 ? "+" : "") + points + " p.p.",
		pending,
		rows,
	};
}
export type InsightDetail = NonNullable<ReturnType<typeof insightDetail>>;
