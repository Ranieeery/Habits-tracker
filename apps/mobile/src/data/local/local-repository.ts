// `HabitsRepository` over the local database. Reads replay the outbox over
// the server mirror (`materialize`); writes add one mutation to the outbox and
// ask the sync engine to send it. Settings stay on the server (they need it to
// be useful: time zone, reminders) with a local copy for offline reads.
import {
	type CalendarDate,
	type Habit,
	ExceptionSetMutation,
	HabitCreateMutation,
	HabitUpdateMutation,
	LifecycleCreateMutation,
	LifecycleUpdateMutation,
	ScheduleUpdateMutation,
	isSupportedSchedule,
	type Mutation,
	type UserSettings,
} from "@habits/contracts";
import {
	activeMerges,
	addDays,
	applyHabitChanges,
	applyHabitDelete,
	applyHabitRestore,
	ARCHIVED_REQUIRED_ERROR,
	BACKFILL_DAYS,
	changeException,
	exceptionAt,
	checkReschedule,
	checkRescheduleUndo,
	completionKey,
	dayView,
	deadlineOf,
	findMergeWriteConflict,
	firstForSchedule,
	firstDayOfYear,
	habitClassification,
	insightPeriods,
	isCalendarDate,
	isValidLifecycle,
	lifecycleConflict,
	isWithinWriteWindow,
	keyAfterLast,
	lastDayOfYear,
	materialize,
	mergedDay,
	mergedSourceIds,
	newHabit,
	occurrenceState,
	overdueRange,
	parseCalendarDate,
	rescheduleBounds,
	rescheduleIndex,
	rescheduleProblemText,
	scheduleEdit,
	scheduleEditConflict,
	sortHabits,
	summarizeMergedYear,
	todayIn,
	todayView,
} from "@habits/core";
import { goalAt } from "@habits/core";
import { projectGoals, localGoals } from "./goal-projection.ts";
import { DataError } from "../errors.ts";
import type { HabitsRepository, InsightHabitRow } from "../repository.ts";
import type { DateRange, LocalStore } from "./store.ts";

export interface LocalRepositoryDeps {
	store: LocalStore;
	/** Where settings come from when there is no local copy, and where they go. */
	remoteSettings: Pick<HabitsRepository, "getSettings" | "updateSettings">;
	now: () => number;
	newId: () => string;
	/** Called after each local write (the sync engine schedules a push). */
	onWrite: () => void;
}

/** A refused postponement as the screens see it (pt-BR reason). */
function refused(problem: string, latest?: string, today?: string): DataError {
	const kind =
		problem === "limit_reached" || problem === "stale" || problem === "not_last"
			? "conflict"
			: problem === "too_far" ||
				  problem === "crosses_next" ||
				  problem === "occurrence_passed" ||
				  problem === "undo_passed"
				? "out_of_range"
				: "invalid";
	return new DataError(kind, rescheduleProblemText(problem, today, latest));
}

function invalid(error: unknown): DataError {
	return new DataError("invalid", "Invalid data", { cause: error });
}

function maxDate(a: CalendarDate, b: CalendarDate): CalendarDate {
	return a >= b ? a : b;
}

function mergeConflictError(
	conflict: NonNullable<ReturnType<typeof findMergeWriteConflict>>
): DataError {
	return new DataError(
		"conflict",
		conflict.reason === "merged_source"
			? "Esta tarefa foi unida a outra tarefa principal."
			: "Datas anteriores à união não podem ser alteradas enquanto ela estiver ativa.",
		{ code: "conflict", details: conflict }
	);
}

export function createLocalRepository({
	store,
	remoteSettings,
	now,
	newId,
	onWrite,
}: LocalRepositoryDeps): HabitsRepository {
	async function tracking(habitId: string) {
		const user = await store.getMeta("user_id");
		if (!user) return [];
		if (
			(await store.readGoalOutbox(user)).some(
				(e) => e.mutation.habit_id === habitId && e.mutation.type === "goal.set"
			)
		)
			return (await localGoals(store, user, habitId, now(), newId)).history;
		return (await store.readGoals(user, habitId))?.history ?? [];
	}
	async function settings(): Promise<UserSettings> {
		const cached = await store.getSettings();
		if (cached) return cached;
		const fresh = await remoteSettings.getSettings();
		await store.setSettings(fresh);
		return fresh;
	}

	/** Server records plus the changes not yet confirmed by a full pull. */
	async function view(
		range: DateRange | "habits" | "tasks" | "all",
		recurringOverdueFrom?: CalendarDate
	) {
		const user = await store.getMeta("user_id");
		const goals = user ? await store.readGoalOutbox(user) : [];
		const [mirror, outbox] = await Promise.all([
			store.readMirror(
				range === "all" || (goals.length && typeof range === "object")
					? undefined
					: range,
				recurringOverdueFrom ? { recurringOverdueFrom } : undefined
			),
			store.readOutbox(),
		]);
		const replay = outbox
			.filter((entry) => entry.state !== "failed")
			.map((entry) => entry.mutation);
		// Earlier builds did not capture the intended boundary. Mirror the
		// server's account day for these changes without rewriting the queue or
		// enabling server-side date window checks during offline replay.
		const legacySchedule = replay.some(
			(mutation) =>
				(mutation.type === "habit.update" ||
					mutation.type === "lifecycle.update") &&
				mutation.changes.schedule !== undefined
		);
		const at = now();
		const hasMove = replay.some(
			(m) => m.type === "reschedule.create" || m.type === "reschedule.undo"
		);
		const rollout = hasMove ? await store.getRecurringOverdueFrom() : undefined;
		const state = materialize(mirror, replay, {
			...(hasMove && {
				timeZone: (await settings()).timezone,
				recurringOverdueFrom:
					rollout && isCalendarDate(rollout) ? rollout : undefined,
			}),
			now: at,
			newId,
			...(legacySchedule && {
				legacyScheduleDate: todayIn((await settings()).timezone, at),
			}),
		});
		if (user && goals.length && range !== "habits" && range !== "tasks")
			await projectGoals(store, user, state, goals, at);
		const habits = [...state.habits.values()];
		// Include deadlines from earlier versions: a completion before the
		// selected period can fulfill an old deadline inside that period.
		// Postponed occurrences too (2.16.0): one from the nominal date on
		// fulfills it.
		const reschedules = [...state.reschedules.values()];
		const keptIds = new Set([
			...habits
				.filter(
					(habit) =>
						deadlineOf(habit.schedule) ||
						habit.schedule_history?.some((row) => deadlineOf(row.schedule))
				)
				.map((h) => h.id),
			...reschedules
				.filter((row) => row.deleted_at === null)
				.map((row) => row.habit_id),
		]);
		const hasRecurringExtra =
			recurringOverdueFrom !== undefined && typeof range === "object";
		const monthlyMin = hasRecurringExtra
			? maxDate(recurringOverdueFrom, addDays(range.to, -32))
			: null;
		const yearlyMin = hasRecurringExtra
			? maxDate(recurringOverdueFrom, addDays(range.to, -367))
			: null;
		const monthlyIds = new Set(
			hasRecurringExtra
				? habits
						.filter(
							(h) =>
								h.deleted_at === null &&
								h.archived_at === null &&
								isSupportedSchedule(h.schedule) &&
								h.schedule.type === "monthly_days"
						)
						.map((h) => h.id)
				: []
		);
		const yearlyIds = new Set(
			hasRecurringExtra
				? habits
						.filter(
							(h) =>
								h.deleted_at === null &&
								h.archived_at === null &&
								isSupportedSchedule(h.schedule) &&
								h.schedule.type === "yearly"
						)
						.map((h) => h.id)
				: []
		);
		const completions = [...state.completions.values()].filter(
			(completion) =>
				range !== "habits" &&
				(range === "all" ||
					range === "tasks" ||
					(completion.date >= range.from && completion.date <= range.to) ||
					keptIds.has(completion.habit_id) ||
					(monthlyMin !== null &&
						monthlyIds.has(completion.habit_id) &&
						completion.date >= monthlyMin &&
						completion.date <= range.to) ||
					(yearlyMin !== null &&
						yearlyIds.has(completion.habit_id) &&
						completion.date >= yearlyMin &&
						completion.date <= range.to))
		);
		const live = completions.filter((c) => c.deleted_at === null);
		return {
			habits,
			completions,
			reschedules,
			state,
			index: rescheduleIndex(reschedules, live),
		};
	}

	async function write(mutation: Mutation) {
		await store.enqueue(mutation, now());
		onWrite();
	}

	async function taskFirsts(onlyDeadlines: boolean) {
		const { habits, completions } = await view("tasks");
		const dates = new Map<string, CalendarDate[]>();
		for (const row of completions) {
			if (row.deleted_at !== null) continue;
			const list = dates.get(row.habit_id) ?? [];
			list.push(row.date);
			dates.set(row.habit_id, list);
		}
		const firsts: Record<string, CalendarDate> = {};
		for (const habit of habits) {
			const { schedule } = habit;
			if (habit.deleted_at !== null || !isSupportedSchedule(schedule)) continue;
			if (
				schedule.type !== "deadline" &&
				(onlyDeadlines || schedule.type !== "once")
			)
				continue;
			const completed = dates.get(habit.id);
			if (!completed) continue;
			const currentStart =
				habit.schedule_history?.at(-1)?.before ?? habit.start_date;
			const first = firstForSchedule(
				habit,
				currentStart,
				schedule.type === "once"
					? completed.filter((date) => date >= schedule.date)
					: completed
			);
			if (first) firsts[habit.id] = first;
		}
		return firsts;
	}

	return {
		getSettings: settings,
		async updateSettings(changes) {
			const updated = await remoteSettings.updateSettings(changes);
			await store.setSettings(updated);
			return updated;
		},

		async listHabits() {
			const [{ habits }, org] = await Promise.all([
				view("habits"),
				store.getDesktopOrganization(),
			]);
			// The user's order (2.4.0), the same as the API's.
			const live = sortHabits(
				habits.filter((habit) => habit.deleted_at === null)
			);
			const hidden = mergedSourceIds(live, org);
			return live.filter((habit) => !hidden.has(habit.id));
		},
		async listAllHabits() {
			const { habits } = await view("habits");
			return sortHabits(habits.filter((habit) => habit.deleted_at === null));
		},
		getDesktopOrganization() {
			return store.getDesktopOrganization();
		},
		async createHabit(input) {
			const { timezone } = await settings();
			const at = now();
			const earliest = addDays(todayIn(timezone, at), -BACKFILL_DAYS);
			if (input.start_date < earliest) {
				throw new DataError("out_of_range", "start_date is too old");
			}
			// Last in the list, already before it syncs.
			const { habits } = await view("habits");
			const schema = input.lifecycle
				? LifecycleCreateMutation
				: HabitCreateMutation;
			const parsed = schema.safeParse({
				mutation_id: newId(),
				created_at: at,
				type: schema.shape.type.value,
				id: input.id ?? newId(),
				name: input.name,
				...(input.description && { description: input.description }),
				...(input.lifecycle && { lifecycle: input.lifecycle }),
				schedule: input.schedule,
				start_date: input.start_date,
				sort_key: input.sort_key ?? keyAfterLast(habits),
			});
			if (!parsed.success) throw invalid(parsed.error);
			if (!isValidLifecycle(parsed.data))
				throw new DataError("invalid", "Período inválido.");
			await write(parsed.data);
			return newHabit(
				{
					...parsed.data,
					sort_key: parsed.data.sort_key ?? keyAfterLast(habits),
				},
				at
			);
		},
		async updateHabit(habitId, changes): Promise<Habit> {
			const { state } = await view("habits");
			const habit = state.habits.get(habitId);
			if (!habit || habit.deleted_at !== null) {
				throw new DataError("not_found", "Habit not found");
			}
			const at = now();
			if (changes.schedule) {
				if ((await tracking(habitId)).some((v) => v.goal.type !== "binary"))
					throw new DataError(
						"conflict",
						"Não é possível mudar a frequência desta meta."
					);
			}
			const period = changes.lifecycle !== undefined;
			const today = changes.schedule
				? todayIn((await settings()).timezone, at)
				: undefined;
			const schema = changes.schedule
				? ScheduleUpdateMutation
				: period
					? LifecycleUpdateMutation
					: HabitUpdateMutation;
			const parsed = schema.safeParse({
				mutation_id: newId(),
				created_at: at,
				type: schema.shape.type.value,
				habit_id: habitId,
				changes: {
					...(period && { expected_lifecycle: habit.lifecycle ?? null }),
					...changes,
					...(today && {
						schedule_edit:
							changes.schedule_edit ?? scheduleEdit(habit, today, false),
					}),
				},
			});
			if (!parsed.success) throw invalid(parsed.error);
			if (today && scheduleEditConflict(habit, parsed.data.changes, today))
				throw new DataError(
					"conflict",
					"A repetição mudou. Confira e tente novamente."
				);
			const result = applyHabitChanges(habit, parsed.data.changes, at, today);
			if (lifecycleConflict(habit, parsed.data.changes))
				throw new DataError(
					"conflict",
					"O período mudou. Confira e tente novamente."
				);
			if (!isValidLifecycle(result.habit))
				throw new DataError("invalid", "Período inválido.");
			if (result.changed) {
				// Cancelling/reopening a task also changes its lifecycle, even
				// when the UI supplied only the archive flag.
				const mutation = parsed.data;
				const lifecycle = result.habit.lifecycle;
				if (
					mutation.type === "habit.update" &&
					lifecycle &&
					lifecycle !== habit.lifecycle
				) {
					await write({
						...mutation,
						type: "lifecycle.update",
						changes: {
							...mutation.changes,
							lifecycle,
							expected_lifecycle: habit.lifecycle ?? null,
						},
					});
				} else await write(mutation);
			}
			return result.habit;
		},

		async deleteHabit(habitId): Promise<Habit> {
			const { state } = await view("habits");
			const habit = state.habits.get(habitId);
			if (!habit) throw new DataError("not_found", "Habit not found");
			const at = now();
			const result = applyHabitDelete(habit, at);
			if (result === "archived_required") {
				throw new DataError("conflict", ARCHIVED_REQUIRED_ERROR.message);
			}
			if (result.changed) {
				await write({
					mutation_id: newId(),
					created_at: at,
					type: "habit.delete",
					habit_id: habitId,
				});
			}
			return result.habit;
		},
		async restoreHabit(habitId): Promise<Habit> {
			const { state } = await view("habits");
			const habit = state.habits.get(habitId);
			if (!habit) throw new DataError("not_found", "Habit not found");
			const at = now();
			const result = applyHabitRestore(habit, at);
			if (result.changed) {
				await write({
					mutation_id: newId(),
					created_at: at,
					type: "habit.restore",
					habit_id: habitId,
				});
			}
			return result.habit;
		},

		getTaskFirsts: () => taskFirsts(false),
		getDeadlineFirsts: () => taskFirsts(true),

		async getReschedules() {
			const { reschedules, completions } = await view({
				from: "0000-01-01",
				to: "0000-01-01",
			});
			return {
				reschedules: reschedules.filter((row) => row.deleted_at === null),
				completions: completions
					.filter((c) => c.deleted_at === null)
					.map(({ habit_id, date }) => ({
						habit_id,
						date,
						deleted_at: null,
					})),
			};
		},
		async rescheduleHabit(habitId, request) {
			const { timezone } = await settings();
			const at = now();
			const today = todayIn(timezone, at);
			const [{ state }, org] = await Promise.all([
				view("all"),
				store.getDesktopOrganization(),
			]);
			const habit = state.habits.get(habitId);
			if (!habit || habit.deleted_at !== null) {
				throw new DataError("not_found", "Habit not found");
			}
			const conflict = findMergeWriteConflict(
				habitId,
				[request.original_date, request.from_date],
				[...state.habits.values()],
				org.merges
			);
			if (conflict) throw mergeConflictError(conflict);
			const rows = [...state.reschedules.values()].filter(
				(row) => row.habit_id === habitId
			);
			const completedDates = [...state.completions.values()]
				.filter((c) => c.habit_id === habitId && c.deleted_at === null)
				.map((c) => c.date);
			// The same rule the server runs, with today's local date (the
			// mutation carries it: an offline postponement is judged by it).
			const rollout = await store.getRecurringOverdueFrom();
			const problem = checkReschedule({
				options: {
					timeZone: timezone,
					reschedules: rescheduleIndex(rows, state.completions.values()),
					recurringOverdueFrom:
						rollout && isCalendarDate(rollout) && rollout <= today
							? rollout
							: undefined,
				},
				habit,
				rows,
				completedDates,
				request,
				today,
			});
			if (problem) {
				const bounds = rescheduleBounds(
					habit,
					occurrenceState(rows, habitId, request.original_date),
					today
				);
				throw refused(problem, bounds?.max, today);
			}
			await write({
				mutation_id: newId(),
				created_at: at,
				type: "reschedule.create",
				habit_id: habitId,
				...request,
				action_date: today,
			});
			return {
				...request,
				habit_id: habitId,
				created_at: at,
				updated_at: at,
				deleted_at: null,
			};
		},
		async undoReschedule(habitId, rescheduleId) {
			const { timezone } = await settings();
			const at = now();
			const today = todayIn(timezone, at);
			const [{ state }, org] = await Promise.all([
				view("habits"),
				store.getDesktopOrganization(),
			]);
			const habit = state.habits.get(habitId);
			const row = state.reschedules.get(rescheduleId);
			if (!habit || !row || row.habit_id !== habitId) {
				throw new DataError("not_found", "Reschedule not found");
			}
			if (row.deleted_at !== null) return;
			const conflict = findMergeWriteConflict(
				habitId,
				[row.original_date, row.from_date],
				[...state.habits.values()],
				org.merges
			);
			if (conflict) throw mergeConflictError(conflict);
			const problem = checkRescheduleUndo({
				timeZone: timezone,
				habit,
				rows: [...state.reschedules.values()],
				row,
				today,
			});
			if (problem) throw refused(problem, undefined, today);
			await write({
				mutation_id: newId(),
				created_at: at,
				type: "reschedule.undo",
				habit_id: habitId,
				reschedule_id: rescheduleId,
				action_date: today,
			});
		},

		async getDay(date) {
			const [{ timezone }, org] = await Promise.all([
				settings(),
				store.getDesktopOrganization(),
			]);
			const today = todayIn(timezone, now());
			// Today also lists the overdue fixed-day habits (2.8.0), from the
			// local completions of the last OVERDUE_DAYS (or wider recurring
			// window when rollout is active), like the API does.
			if (date === today) {
				const storedRollout = await store.getRecurringOverdueFrom();
				const recurringOverdueFrom =
					storedRollout &&
					isCalendarDate(storedRollout) &&
					storedRollout <= today
						? storedRollout
						: undefined;
				const { habits, completions, index } = await view(
					overdueRange(date),
					recurringOverdueFrom
				);
				const sorted = sortHabits(habits);
				const day = todayView(sorted, completions, date, {
					timeZone: timezone,
					...(recurringOverdueFrom && { recurringOverdueFrom }),
					reschedules: index,
				});
				return mergedDay(day, sorted, org.merges);
			}
			const { habits, completions, index } = await view({
				from: date,
				to: date,
			});
			const sorted = sortHabits(habits);
			const day = dayView(sorted, completions, date, {
				timeZone: timezone,
				reschedules: index,
			});
			return mergedDay(day, sorted, org.merges);
		},
		async getYearSummary(year, { habitId, habitIds } = {}) {
			const [{ timezone }, org, all] = await Promise.all([
				settings(),
				store.getDesktopOrganization(),
				view({
					from: firstDayOfYear(year),
					to: lastDayOfYear(year),
				}),
			]);
			const today = todayIn(timezone, now());
			const scope =
				habitIds !== undefined
					? new Set(habitIds)
					: habitId !== undefined
						? new Set([habitId])
						: undefined;
			return summarizeMergedYear(
				all.habits,
				all.completions,
				{
					year,
					today,
					timeZone: timezone,
					reschedules: all.index,
				},
				org.merges,
				scope
			);
		},
		async getInsightsSummary(today, weeks) {
			const yesterday = addDays(today, -1);
			const from = addDays(today, -168);
			const [{ timezone }, org, data] = await Promise.all([
				settings(),
				store.getDesktopOrganization(),
				view({ from, to: yesterday }),
			]);
			const liveHabits = sortHabits(
				data.habits.filter((habit) => habit.deleted_at === null)
			);
			const hidden = mergedSourceIds(liveHabits, org);
			const byId = new Map(liveHabits.map((habit) => [habit.id, habit]));
			const mergesByPrimary = new Map(
				activeMerges(liveHabits, org.merges).map((merge) => [
					merge.primaryId,
					merge,
				])
			);
			const byHabit = new Map<string, typeof data.completions>();
			for (const completion of data.completions) {
				const list = byHabit.get(completion.habit_id) ?? [];
				list.push(completion);
				byHabit.set(completion.habit_id, list);
			}
			const years = Array.from(
				new Set([
					parseCalendarDate(from).year,
					parseCalendarDate(yesterday).year,
				])
			);
			const rows: InsightHabitRow[] = [];
			const routines: InsightHabitRow[] = [];
			const tasks: InsightHabitRow[] = [];
			const unknown: InsightHabitRow[] = [];
			for (const habit of liveHabits) {
				if (hidden.has(habit.id)) continue;
				const merge = mergesByPrimary.get(habit.id);
				const participants = [
					habit,
					...(merge?.sourceIds ?? []).flatMap((id) => byId.get(id) ?? []),
				];
				const records = participants.flatMap(
					(participant) => byHabit.get(participant.id) ?? []
				);
				const summaryDays = years.flatMap((year) =>
					summarizeMergedYear(
						participants,
						records,
						{
							year,
							today: yesterday,
							timeZone: timezone,
							reschedules: data.index,
						},
						merge ? [merge] : []
					)
				);
				const classification = habitClassification(habit, org);
				const row: InsightHabitRow = {
					habit,
					classification,
					...insightPeriods(summaryDays, today, weeks),
				};
				rows.push(row);
				if (classification === "routine") routines.push(row);
				else if (classification === "task") tasks.push(row);
				else unknown.push(row);
			}
			return {
				weeks,
				today,
				period: insightPeriods([], today, weeks),
				rows,
				routines,
				tasks,
				unknown,
			};
		},
		async setException(habitId, change) {
			const [{ timezone }, org, { state, index, completions }] =
				await Promise.all([
					settings(),
					store.getDesktopOrganization(),
					view("all"),
				]);
			const at = now();
			const mutation = ExceptionSetMutation.safeParse({
				type: "exception.set",
				habit_id: habitId,
				change,
				created_at: at,
				mutation_id: newId(),
			});
			if (!mutation.success) throw invalid(mutation.error);
			const habit = state.habits.get(habitId);
			if (!habit || habit.deleted_at !== null)
				throw new DataError("not_found", "Habit not found");
			const conflict = findMergeWriteConflict(
				habitId,
				change.date,
				[...state.habits.values()],
				org.merges
			);
			if (conflict) throw mergeConflictError(conflict);
			const completedDates = completions
				.filter((row) => row.habit_id === habitId && row.deleted_at === null)
				.map((row) => row.date);
			if (
				!changeException(
					habit,
					mutation.data.change,
					todayIn(timezone, at),
					{ timeZone: timezone, reschedules: index },
					completedDates,
					at
				)
			)
				throw new DataError(
					"conflict",
					"Esta ocorrência mudou ou não pode mais ser alterada."
				);
			await write(mutation.data);
		},
		async setCompletion(habitId, date, completed) {
			if (goalAt(await tracking(habitId), date).type !== "binary")
				throw new DataError(
					"conflict",
					"Esta rotina exige registro de progresso."
				);
			const { timezone } = await settings();
			const at = now();
			if (!isWithinWriteWindow(date, todayIn(timezone, at))) {
				throw new DataError("out_of_range", "Date outside the write window");
			}
			const [{ state }, org] = await Promise.all([
				view({ from: date, to: date }),
				store.getDesktopOrganization(),
			]);
			const habit = state.habits.get(habitId);
			if (!habit || habit.deleted_at !== null) {
				throw new DataError("not_found", "Habit not found");
			}
			const conflict = findMergeWriteConflict(
				habitId,
				date,
				[...state.habits.values()],
				org.merges
			);
			if (conflict) throw mergeConflictError(conflict);
			if (completed && exceptionAt(habit, date))
				throw new DataError("conflict", "Desfaça a exceção antes de concluir.");
			const current = state.completions.get(completionKey(habitId, date));
			// Already in that state: nothing to send.
			if (current && (current.deleted_at === null) === completed) return;
			await write({
				mutation_id: newId(),
				created_at: at,
				type: "completion.set",
				id: current?.id ?? newId(),
				habit_id: habitId,
				date,
				completed,
			});
		},
	};
}
