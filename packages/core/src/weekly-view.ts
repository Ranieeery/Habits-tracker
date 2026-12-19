import {
	WeeklyProgressMutation,
	type WeeklyProgressEntry,
	type WeeklyRoutine,
} from "@habits/contracts";
import { addDays, isCalendarDate, startOfWeek } from "./dates.ts";
import { weeklyQuickStep } from "./weekly-period.ts";
import { weeklyProgress, applyWeeklyProgress } from "./weekly-progress.ts";
import { weeklyRate, type WeeklySummary } from "./weekly-summary.ts";

export function weeklyStatus(summary: WeeklySummary) {
	if (summary.excused) return "Semana dispensada";
	if (summary.kind === "inactive") return "Semana inativa";
	const partial = summary.kind === "partial" ? "Semana parcial · " : "";
	if (summary.phase === "future") return partial + "Prévia";
	if (summary.completedOn) return partial + "Meta atingida";
	if (summary.phase === "closed") return partial + "Abaixo da meta";
	if (summary.infeasible)
		return partial + "Não há dias suficientes para atingir a meta";
	return partial + "Em andamento";
}

/** Count each routine once, using only the accepted ledger for this local week. */
export function weeklyNotificationCounts(
	routines: readonly WeeklyRoutine[],
	entries: readonly WeeklyProgressEntry[],
	today: string
) {
	const start = startOfWeek(today);
	const byHabit = new Map<string, WeeklyProgressEntry[]>();
	for (const entry of entries) {
		const { habit_id, week_start } = entry.mutation;
		if (week_start !== start) continue;
		const group = byHabit.get(habit_id) ?? [];
		group.push(entry);
		byHabit.set(habit_id, group);
	}
	let inProgress = 0,
		urgent = 0;
	for (const habit of routines) {
		if (habit.archived_at !== null || habit.deleted_at !== null) continue;
		const summary = weeklyProgress(
			{ habit, history: habit.history, today },
			today,
			byHabit.get(habit.id) ?? []
		)?.summary;
		if (!summary?.canRegisterToday || !summary.remaining) continue;
		inProgress++;
		if (summary.reminderEligible) urgent++;
	}
	return { inProgress, urgent };
}

export function weeklyView(
	routine: WeeklyRoutine,
	all: readonly WeeklyProgressEntry[],
	date: string,
	today: string
) {
	const start = startOfWeek(date);
	const entries = all.filter(
		(e) => e.mutation.habit_id === routine.id && e.mutation.week_start === start
	);
	const progress = weeklyProgress(
		{ habit: routine, history: routine.history, today },
		date,
		entries
	);
	if (!progress) return null;
	const { version, summary } = progress;
	const override =
		routine.quick_step_version_id === version.id
			? (routine.quick_step ?? undefined)
			: undefined;
	const step =
		weeklyQuickStep(version.goal, override) ?? weeklyQuickStep(version.goal)!;
	return { ...progress, entries, step, status: weeklyStatus(summary) };
}

/** Supply the entire ledger, including the weeks before the displayed one.
 * Empty weeks still contribute to the denominator. */
export function weeklyHistory(
	routine: WeeklyRoutine,
	entries: readonly WeeklyProgressEntry[],
	today: string
) {
	const weeks = new Map<string, WeeklyProgressEntry[]>();
	for (const entry of entries) {
		const m = entry.mutation;
		if (m.habit_id !== routine.id) continue;
		const group = weeks.get(m.week_start) ?? [];
		group.push(entry);
		weeks.set(m.week_start, group);
	}
	const summaries: WeeklySummary[] = [];
	let lastMissed: WeeklySummary | null = null;
	const end = routine.lifecycle.end_date;
	const until = end && end < today ? end : today;
	for (
		let date = startOfWeek(routine.start_date);
		isCalendarDate(date) && date <= until;
		date = addDays(date, 7)
	) {
		const progress = weeklyProgress(
			{ habit: routine, history: routine.history, today },
			date,
			weeks.get(date) ?? []
		);
		if (!progress) continue;
		summaries.push(progress.summary);
		if (progress.summary.outcome === "missed") lastMissed = progress.summary;
	}
	return {
		summaries,
		rate: weeklyRate(summaries, routine.start_date, today),
		lastMissed,
	};
}

export type WeeklyAction =
	| "quick"
	| "remaining"
	| "excuse"
	| { add: number }
	| { correct: number }
	| { reverse: string };
export function weeklyAction(
	routine: WeeklyRoutine,
	entries: readonly WeeklyProgressEntry[],
	date: string,
	today: string,
	action: WeeklyAction,
	mutationId: string,
	now: number
) {
	const view = weeklyView(routine, entries, date, today);
	if (!view) return null;
	const { summary, revision: expected_revision, version } = view;
	const before = summary.days.find((d) => d.date === date)!.total;
	const base = {
		habit_id: routine.id,
		week_start: summary.start,
		goal_version_id: version.id,
		mutation_id: mutationId,
		created_at: now,
	};
	const dated = { ...base, date };
	let proposal: WeeklyProgressMutation;
	if (action === "excuse")
		proposal = {
			...base,
			type: "weekly.excuse",
			excused: !summary.excused,
			expected_revision,
		};
	else if (action === "quick" && version.goal.type === "days")
		proposal = {
			...dated,
			type: "weekly.mark",
			marked: !before,
			expected_revision,
		};
	else if (typeof action === "object" && "reverse" in action)
		proposal = { ...dated, type: "weekly.reverse", entry_id: action.reverse };
	else if (typeof action === "object" && "correct" in action)
		proposal = {
			...dated,
			type: "weekly.correct",
			total: action.correct,
			expected_total: before,
			expected_revision,
		};
	else
		proposal = {
			...dated,
			type: "weekly.add",
			amount:
				action === "quick"
					? view.step
					: action === "remaining"
						? summary.remaining
						: action.add,
		};
	const parsed = WeeklyProgressMutation.safeParse(proposal);
	if (!parsed.success) return null;
	const mutation = parsed.data;
	const result = applyWeeklyProgress(
		{ habit: routine, history: routine.history, today },
		view.entries,
		mutation
	);
	if (result.status !== "accepted") return null;
	const prompts = {
		extra_session:
			"Você já registrou " +
			before +
			(before === 1 ? " sessão" : " sessões") +
			(date === today ? " hoje." : " neste dia.") +
			" Registrar outra?",
		zero_day: "O saldo do dia será zerado.",
		reopen: "A semana deixará de contar como cumprida.",
		closed_result: "O resultado de uma semana encerrada será alterado.",
		excuse: "Os registros serão mantidos e a semana ficará fora da taxa.",
	};
	const warnings = result.review.map((key) => prompts[key]);
	return {
		mutation,
		summary: result.summary,
		warnings,
		before,
		after: before + result.entry.delta,
	};
}
