import {
	GoalMutation,
	type GoalProgressEntry,
	type GoalHistory,
	type QuantitativeGoal,
} from "@habits/contracts";
import {
	applyGoalEdit,
	applyGoalProgress,
	goalProgress,
	goalValue,
	goalTouchedOrigins,
	goalVersionAt,
	completionKey,
	materialize,
	moveTo,
	rescheduleIndex,
	todayIn,
	type SyncState,
} from "@habits/core";
import type { LocalStore } from "./store.ts";
import type { GoalOutboxEntry } from "./goal-outbox.ts";
import { DataError } from "../errors.ts";

export interface GoalView {
	history: GoalHistory;
	entries: GoalProgressEntry[];
}
export function replayGoal(
	state: SyncState,
	view: GoalView,
	m: GoalMutation,
	timeZone: string,
	rollout: string | null,
	now: number
) {
	const habit = state.habits.get(m.habit_id);
	if (!habit || habit.deleted_at !== null) return false;
	const today = todayIn(timeZone, now);
	const completions = [...state.completions.values()].filter(
		(c) => c.habit_id === habit.id
	);
	const moves = [...state.reschedules.values()];
	const options = {
		timeZone,
		recurringOverdueFrom: rollout ?? undefined,
		reschedules: rescheduleIndex(moves, completions),
	};
	if (m.type === "goal.set") {
		if (view.history.some((v) => v.id === m.version.id)) return true;
		const touched = new Set(view.entries.map((e) => e.mutation.origin_date));
		for (const row of [...completions, ...(habit.exceptions ?? [])])
			touched.add(
				moveTo(habit, row.date, options.reschedules)?.original ?? row.date
			);
		const history = applyGoalEdit(
			habit,
			view.history,
			m,
			today,
			touched,
			options
		);
		if (!history) return false;
		view.history = history;
		return true;
	}
	const version = goalVersionAt(view.history, m.origin_date);
	if (
		!version ||
		version.goal.type === "binary" ||
		version.id !== m.goal_version_id
	)
		return false;
	const entries = view.entries.filter(
		(e) => e.mutation.origin_date === m.origin_date
	);
	const before = goalProgress(version.goal, entries);
	if (!before) return false;
	const others = completions.filter((c) => c.date !== before.completedOn);
	const result = applyGoalProgress(
		{
			habit,
			today,
			history: view.history,
			options: { ...options, reschedules: rescheduleIndex(moves, others) },
			otherCompletions: new Set(
				others.filter((c) => c.deleted_at === null).map((c) => c.date)
			),
		},
		entries,
		m
	);
	if (result.status !== "accepted") return result.status === "duplicate";
	view.entries.push(result.entry);
	const next = result.progress.completedOn;
	if (before.completedOn !== next) {
		if (before.completedOn)
			state.completions.delete(completionKey(habit.id, before.completedOn));
		if (next)
			state.completions.set(completionKey(habit.id, next), {
				id: m.mutation_id,
				habit_id: habit.id,
				date: next,
				created_at: m.created_at,
				updated_at: m.created_at,
				completed_at: m.created_at,
				deleted_at: null,
			});
	}
	return true;
}

/** Project only the unsynchronized prefix. A conflict pauses that habit, not the account. */
export async function projectGoals(
	store: LocalStore,
	user: string,
	state: SyncState,
	queue: GoalOutboxEntry[],
	now: number,
	selected?: string,
	candidate?: GoalMutation
) {
	const settings = await store.getSettings();
	if (!settings) return null;
	const rollout = await store.getRecurringOverdueFrom();
	const ids = selected
		? [selected]
		: new Set(queue.map((e) => e.mutation.habit_id));
	for (const id of ids) {
		const stored = await store.readGoals(user, id);
		const view = {
			history: stored?.history ?? [],
			entries: [...(stored?.entries ?? [])],
		};
		for (const item of queue) {
			if (item.mutation.habit_id !== id) continue;
			// Offline proposals keep their original account day while waiting for the server.
			if (
				item.state === "failed" ||
				!replayGoal(
					state,
					view,
					item.mutation,
					settings.timezone,
					rollout,
					item.mutation.created_at
				)
			) {
				if (candidate)
					throw new DataError(
						"conflict",
						"Resolva a alteração anterior em Sincronização."
					);
				break;
			}
		}
		if (selected) {
			if (
				candidate &&
				!replayGoal(state, view, candidate, settings.timezone, rollout, now)
			)
				throw new DataError(
					"conflict",
					"A meta ou o progresso mudou. Confira os dados."
				);
			return view;
		}
	}
	return null;
}

export async function localGoals(
	store: LocalStore,
	user: string,
	id: string,
	now: number,
	newId: () => string,
	candidate?: GoalMutation
) {
	if (candidate && candidate.habit_id !== id)
		throw new DataError("invalid", "Rotina inválida.");
	if (!user || (await store.getMeta("user_id")) !== user)
		throw new DataError("invalid", "Conta indisponível.");
	const [mirror, regular, queue, settings, rollout] = await Promise.all([
		store.readMirror(),
		store.readOutbox(),
		store.readGoalOutbox(user),
		store.getSettings(),
		store.getRecurringOverdueFrom(),
	]);
	if (!settings) throw new DataError("invalid", "Sincronize a conta primeiro.");
	const state = materialize(
		mirror,
		regular.filter((e) => e.state !== "failed").map((e) => e.mutation),
		{
			now,
			newId,
			timeZone: settings.timezone,
			recurringOverdueFrom: rollout ?? undefined,
			legacyScheduleDate: todayIn(settings.timezone, now),
		}
	);
	const result = await projectGoals(
		store,
		user,
		state,
		queue,
		now,
		id,
		candidate
	);
	const supported = !!(await store.getGoalCursor(user));
	if ((!result && id) || (await store.getMeta("user_id")) !== user)
		throw new DataError("invalid", "Conta indisponível.");
	if (candidate && result) {
		// Keep the unit for review even if another device replaces this version.
		const goal =
			candidate.type === "goal.set"
				? candidate.version.goal
				: goalVersionAt(result.history, candidate.origin_date)?.goal;
		await store.enqueueGoal(
			user,
			GoalMutation.parse(candidate),
			goal?.type === "binary" ? undefined : goal,
			state.habits.get(id)?.name
		);
	}
	const touchedOrigins = [
		...new Set([
			...goalTouchedOrigins(
				state.habits.get(id),
				state.completions.values(),
				state.reschedules.values()
			),
			...(result?.entries.map((e) => e.mutation.origin_date) ?? []),
		]),
	];
	return {
		touchedOrigins,
		history: result?.history ?? [],
		entries: result?.entries ?? [],
		user,
		supported,
		pending: queue.filter((row) => row.mutation.habit_id === id),
	};
}

export interface DayGoal {
	user: string;
	origin: string;
	version: string;
	goal: QuantitativeGoal;
	progress: NonNullable<ReturnType<typeof goalProgress>>;
	label: string;
	recoveredLater?: boolean;
}

export async function readDayGoals(
	local: LocalStore,
	date: string,
	occurrences: { id: string; origin: string }[],
	now: () => number,
	newId: () => string
) {
	const user = await local.getMeta("user_id");
	const labels: Record<string, DayGoal> = {};
	if (!user) return labels;
	const ids = new Set(await local.goalHabitIds(user));
	const rows = await local.readGoalOutbox(user);
	for (const row of rows) ids.add(row.mutation.habit_id);
	for (const { id, origin } of occurrences) {
		if (!ids.has(id)) continue;
		const view = rows.some((e) => e.mutation.habit_id === id)
			? await localGoals(local, user, id, now(), newId)
			: await local.readGoals(user, id, origin);
		if (!view) continue;
		const version = goalVersionAt(view.history, origin);
		if (!version) continue;
		const goal = version.goal;
		if (goal.type === "binary") continue;
		const entries = view.entries.filter(
			(e) => e.mutation.origin_date === origin
		);
		const current = goalProgress(goal, entries);
		const balance = goalProgress(
			goal,
			entries.filter((e) => e.mutation.date <= date)
		);
		const progress = current &&
			balance && { ...balance, revision: current.revision };

		if (!progress) throw new Error("Saldo inválido.");
		const label =
			goalValue(progress.total, goal) +
			" de " +
			goalValue(goal.target, goal) +
			" · " +
			(progress.remaining
				? "Faltam " + goalValue(progress.remaining, goal)
				: "Meta atingida");
		labels[id] = {
			user,
			origin,
			version: version.id,
			goal,
			progress,
			recoveredLater: !!current?.completedOn && current.completedOn > date,
			label,
		};
	}
	if ((await local.getMeta("user_id")) !== user)
		return {} as Record<string, DayGoal>;
	return labels;
}
