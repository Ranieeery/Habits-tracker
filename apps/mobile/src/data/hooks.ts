// The data hooks the screens use. They only know the repository interface
// (local-first since Phase 7: the device database plus sync), so screens never
// know where data comes from or whether it is synced yet.
import type {
	CalendarDate,
	ConfirmDesktopTaskMergeRequest,
	CreateHabitRequest,
	CreateRescheduleRequest,
	DesktopHabitClassification,
	DesktopTaskMergePreviewRequest,
	ExceptionChange,
	Habit,
	ReschedulesResponse,
	ReuseArchivedTaskRequest,
	SummaryDay,
	UpdateHabitRequest,
} from "@habits/contracts";
import {
	moveHabit,
	NO_RESCHEDULES,
	parseCalendarDate,
	type RescheduleIndex,
	rescheduleIndex,
	type ScheduleOptions,
	type SortKeyChange,
	withSortKeys,
} from "@habits/core";
import {
	type QueryClient,
	useMutation,
	usePrefetchQuery,
	useQueries,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import type { SessionState } from "./auth.ts";
import {
	type CompletionChange,
	withCompletion,
	withSummaryDay,
} from "./optimistic.ts";
import {
	confirmTaskMergeAction,
	daySyncStatesFromOutbox,
	previewTaskMergeAction,
	reuseArchivedTaskAction,
	undoTaskMergeAction,
	updateClassificationAction,
} from "./organization-actions.ts";
import {
	invalidatePushRegistration,
	unregisterThisDevice,
} from "./push-registration.ts";
import { invalidateHabitData, queryKeys } from "./query-keys.ts";
import type { DayData } from "./repository.ts";
import { prepareLocalData, useServices } from "./services.ts";
import { useSyncStatus } from "./sync/hooks.ts";
import { useToday, useUserTimeZone } from "./today.ts";
import { unregisterBackgroundSync } from "./sync/background.ts";

export {
	confirmTaskMergeAction,
	type DayHabitSyncState,
	daySyncStatesFromOutbox,
	type OnlineOrgDeps,
	previewTaskMergeAction,
	reuseArchivedTaskAction,
	undoTaskMergeAction,
	updateClassificationAction,
} from "./organization-actions.ts";
export {
	useDayGoals,
	useGoalProgress,
	useGoalQueue,
	useRecordGoal,
} from "./sync/goal-hooks.ts";
export type { GoalReview } from "./sync/goal-review.ts";
export { invalidateHabitData, queryKeys } from "./query-keys.ts";
export {
	useDiscardFailures,
	useResolveMergedCompletion,
	useRetryFailures,
	useRunBackgroundSync,
	useSyncAndCountUnsynced,
	useSyncFailures,
	useSyncNow,
	useSyncStatus,
} from "./sync/hooks.ts";

/**
 * Pull-to-refresh on the home screen: the year, the habits and every cached
 * day, including the ones no screen shows right now (e.g. today, prefetched
 * for the "Hoje" button), so opening a day afterwards shows fresh data.
 */
export function useRefreshAll() {
	const { sync } = useServices();
	const queryClient = useQueryClient();
	const [refreshing, setRefreshing] = useState(false);
	const refresh = async () => {
		setRefreshing(true);
		try {
			// Bring the device database up to date first (no-op offline).
			await sync.sync("manual");
			await Promise.all([
				queryClient.invalidateQueries({ queryKey: queryKeys.summaries }),
				queryClient.invalidateQueries({ queryKey: queryKeys.insights }),
				queryClient.invalidateQueries({ queryKey: queryKeys.habits }),
				queryClient.invalidateQueries({ queryKey: queryKeys.allHabits }),
				queryClient.invalidateQueries({ queryKey: queryKeys.organization }),
				queryClient.invalidateQueries({ queryKey: queryKeys.archivedTasks }),
				queryClient.invalidateQueries({ queryKey: queryKeys.reschedules }),
				queryClient.invalidateQueries({
					queryKey: queryKeys.days,
					refetchType: "all",
				}),
			]);
		} finally {
			setRefreshing(false);
		}
	};
	return { refresh, refreshing };
}

/** Whether a query has an answer to show (data, error, or paused offline). */
export function isSettled(query: {
	isPending: boolean;
	fetchStatus: string;
}): boolean {
	return !query.isPending || query.fetchStatus === "paused";
}

// Session

export function useSession() {
	const services = useServices();
	return useQuery({
		queryKey: queryKeys.session,
		queryFn: async () => {
			const session = await services.auth.restoreSession();
			if (session.status === "signed_in") {
				if (session.user) {
					await prepareLocalData(services, session.user.id);
				} else {
					const localUser = await services.local.getMeta("user_id");
					if (!localUser) {
						services.widget.clear();
						return session;
					}
					services.widget.start(localUser);
					// Offline with a stored session: the data on the device is
					// that session's user's (sign-in checked it).
					await services.sync.refresh();
					services.sync.start();
				}
			} else {
				services.widget.clear();
				await invalidatePushRegistration(services.local);
			}
			return session;
		},
		// Checked once per launch; any 401 afterwards signs out.
		staleTime: Infinity,
		gcTime: Infinity,
		retry: false,
		networkMode: "always",
	});
}

/** Forgets every cached record and marks the session as signed out. */
export function resetToSignedOut(queryClient: QueryClient) {
	const session: SessionState = { status: "signed_out" };
	queryClient.setQueryData(queryKeys.session, session);
	queryClient.removeQueries({
		predicate: (query) => query.queryKey[0] !== queryKeys.session[0],
	});
}

export function useSignIn() {
	const services = useServices();
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async (
			credentials: Parameters<typeof services.auth.signIn>[0]
		) => {
			await invalidatePushRegistration(services.local);
			const user = await services.auth.signIn(credentials);
			// Another user's data on this device is wiped before anything shows.
			await prepareLocalData(services, user.id);
			return user;
		},
		networkMode: "always",
		onSuccess: (user) => {
			const session: SessionState = { status: "signed_in", user };
			queryClient.setQueryData(queryKeys.session, session);
		},
	});
}

export function useSignOut() {
	const services = useServices();
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async () => {
			services.cancelExports();
			services.widget.clear();
			await Promise.all([
				invalidatePushRegistration(services.local),
				services.sync.stop(),
			]);
			await unregisterBackgroundSync();
			// While the session exists: this device stops receiving reminders.
			await unregisterThisDevice(services);
			await services.auth.signOut();
			// Pending changes are lost here: the settings screen warns first.
			await services.local.wipe();
		},
		networkMode: "always",
		onSettled: () => {
			services.widget.clear();
			resetToSignedOut(queryClient);
		},
	});
}

// Settings

export function useSettings() {
	const { repository } = useServices();
	return useQuery({
		queryKey: queryKeys.settings,
		queryFn: () => repository.getSettings(),
	});
}

export function useUpdateTimeZone() {
	const { repository } = useServices();
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (timezone: string) => repository.updateSettings({ timezone }),
		onSuccess: (settings) => {
			queryClient.setQueryData(queryKeys.settings, settings);
			return invalidateHabitData(queryClient);
		},
	});
}

// Habits

export function useTaskFirsts() {
	const { repository } = useServices();
	return useQuery({
		queryKey: [...queryKeys.habits, "task-firsts"],
		queryFn: () => repository.getTaskFirsts(),
	});
}
export function useHabits() {
	const { repository } = useServices();
	return useQuery({
		queryKey: queryKeys.habits,
		queryFn: () => repository.listHabits(),
	});
}

export function useAllHabits() {
	const { repository } = useServices();
	return useQuery({
		queryKey: queryKeys.allHabits,
		queryFn: () => repository.listAllHabits(),
	});
}

export function useDesktopOrganization() {
	const { repository } = useServices();
	return useQuery({
		queryKey: queryKeys.organization,
		queryFn: () => repository.getDesktopOrganization(),
	});
}

export function useInsights(weeks: 4 | 12) {
	const { repository } = useServices();
	const today = useToday();
	return useQuery({
		queryKey: [...queryKeys.insights, today, weeks] as const,
		queryFn: () => repository.getInsightsSummary(today, weeks),
	});
}

/**
 * First completion of each deadline task (2.13.0, local): done tasks go to
 * "Histórico". Under the habits key, so any habit or completion change that
 * refreshes the habits refreshes it too.
 */
export function useDeadlineFirsts() {
	const { repository } = useServices();
	return useQuery({
		queryKey: [...queryKeys.habits, "deadline-firsts"],
		queryFn: () => repository.getDeadlineFirsts(),
	});
}

/**
 * The id generator (UUID v7) for records a screen creates: a form takes one
 * id per opening, so submitting twice never creates two records.
 */
export function useNewId(): () => string {
	return useServices().newId;
}

export function useCreateHabit() {
	const { repository } = useServices();
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (input: CreateHabitRequest) => repository.createHabit(input),
		onSuccess: () => invalidateHabitData(queryClient),
	});
}

export function useSetException() {
	const { repository } = useServices();
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: ({
			habitId,
			change,
		}: {
			habitId: string;
			change: ExceptionChange;
		}) => repository.setException(habitId, change),
		onSuccess: () => invalidateHabitData(queryClient),
	});
}
export function useUpdateHabit() {
	const { repository } = useServices();
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: ({
			habitId,
			changes,
		}: {
			habitId: string;
			changes: UpdateHabitRequest;
		}) => repository.updateHabit(habitId, changes),
		onSuccess: () => invalidateHabitData(queryClient),
	});
}

// One index per loaded response, shared by every card that reads it.
const indexes = new WeakMap<ReschedulesResponse, RescheduleIndex>();
function indexFor(data: ReschedulesResponse): RescheduleIndex {
	let index = indexes.get(data);
	if (!index) {
		index = rescheduleIndex(data.reschedules, data.completions);
		indexes.set(data, index);
	}
	return index;
}

/**
 * The postponed occurrences (2.16.0) as core's index, with the time zone: what
 * the screens that compute from the habits list pass to core (cards,
 * "Próximos", the habit form). None until they load.
 */
export function useScheduleOptions(): ScheduleOptions {
	const { repository } = useServices();
	const timeZone = useUserTimeZone();
	const query = useQuery({
		queryKey: queryKeys.reschedules,
		queryFn: () => repository.getReschedules(),
	});
	const { data } = query;
	return useMemo(
		() => ({
			timeZone,
			reschedules: data ? indexFor(data) : NO_RESCHEDULES,
		}),
		[timeZone, data]
	);
}

/** Postpones one occurrence (2.16.0), through the outbox (offline too). */
export function useRescheduleHabit() {
	const { repository } = useServices();
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: ({
			habitId,
			request,
		}: {
			habitId: string;
			request: CreateRescheduleRequest;
		}) => repository.rescheduleHabit(habitId, request),
		onSuccess: () => invalidateHabitData(queryClient),
	});
}

/** Undoes the last postponement of an occurrence ("Desfazer"). */
export function useUndoReschedule() {
	const { repository } = useServices();
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: ({
			habitId,
			rescheduleId,
		}: {
			habitId: string;
			rescheduleId: string;
		}) => repository.undoReschedule(habitId, rescheduleId),
		onSuccess: () => invalidateHabitData(queryClient),
	});
}

/** Deletes an archived habit (2.11.0), through the outbox (offline too). */
export function useDeleteHabit() {
	const { repository } = useServices();
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (habitId: string) => repository.deleteHabit(habitId),
		// Not awaited: the edit screen closes first, so it never shows the
		// habit as missing while the lists refetch.
		onSuccess: () => {
			void invalidateHabitData(queryClient);
		},
	});
}

/** Undoes a deletion ("Desfazer"): the habit comes back archived. */
export function useRestoreHabit() {
	const { repository } = useServices();
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (habitId: string) => repository.restoreHabit(habitId),
		onSuccess: () => invalidateHabitData(queryClient),
	});
}

/**
 * Moves a habit in the user's order (core `moveHabit`: normally one
 * `habit.update` with a key between the new neighbors, through the outbox,
 * offline too). The list is reordered before the write so the move shows at
 * once; a failure puts the previous order back and calls `onError`.
 */
export function useReorderHabit(onError?: (error: Error) => void) {
	const { repository } = useServices();
	const queryClient = useQueryClient();
	const mutation = useMutation({
		mutationKey: ["habit", "reorder"],
		// One write after another: a renumbering (keys missing, e.g. from an
		// API before 2.4.0) changes every habit, in the order shown.
		mutationFn: async ({
			changes,
		}: {
			changes: SortKeyChange[];
			previous?: Habit[];
		}) => {
			for (const change of changes) {
				await repository.updateHabit(change.habit_id, {
					sort_key: change.sort_key,
				});
			}
		},
		onError: (error, { previous }) => {
			if (previous) queryClient.setQueryData(queryKeys.allHabits, previous);
			onError?.(error);
		},
		onSettled: () => invalidateHabitData(queryClient),
	});

	/** Moves `habitId` to `toIndex` within `ordered` (the list as shown). */
	const move = (
		ordered: readonly Pick<Habit, "id" | "sort_key">[],
		habitId: string,
		toIndex: number
	) => {
		const changes = moveHabit(ordered, habitId, toIndex);
		if (changes.length === 0) return;
		const previous = queryClient.getQueryData<Habit[]>(queryKeys.allHabits);
		if (previous) {
			queryClient.setQueryData(
				queryKeys.allHabits,
				withSortKeys(previous, changes)
			);
		}
		return mutation.mutateAsync({ changes, previous });
	};

	return { move };
}

// Days and heatmap

export function useDay(date: CalendarDate) {
	const { repository } = useServices();
	return useQuery({
		queryKey: queryKeys.day(date),
		queryFn: () => repository.getDay(date),
	});
}

/** Loads a day in the background (e.g. today, while the heatmap is open). */
export function usePrefetchDay(date: CalendarDate) {
	const { repository } = useServices();
	usePrefetchQuery({
		queryKey: queryKeys.day(date),
		queryFn: () => repository.getDay(date),
	});
}

export function useYearSummary(
	year: number,
	{
		enabled = true,
		habitId,
		habitIds,
	}: {
		enabled?: boolean;
		habitId?: string;
		habitIds?: readonly string[];
	} = {}
) {
	const { repository } = useServices();
	const filter = habitIds ?? habitId;
	return useQuery({
		queryKey: queryKeys.summary(year, filter),
		queryFn: () => repository.getYearSummary(year, { habitId, habitIds }),
		enabled,
	});
}

/** One summary per habit (the history's per-habit rows), across one or more years. */
export function useHabitYearSummaries(
	years: number | readonly number[],
	habitIds: readonly string[]
) {
	const { repository } = useServices();
	const yearList = typeof years === "number" ? [years] : years;
	return useQueries({
		queries: habitIds.map((habitId) =>
			yearList.length === 1
				? {
						queryKey: queryKeys.summary(yearList[0]!, habitId),
						queryFn: () => repository.getYearSummary(yearList[0]!, { habitId }),
					}
				: {
						queryKey: ["summary", [...yearList], habitId] as const,
						queryFn: async () =>
							(
								await Promise.all(
									yearList.map((year) =>
										repository.getYearSummary(year, { habitId })
									)
								)
							).flat(),
					}
		),
	});
}

/** Outbox `pending` / `failed` completion states per habit for `date`. */
export function useDaySyncStates(date: CalendarDate) {
	const { local } = useServices();
	const { pending, failed } = useSyncStatus();
	const queryClient = useQueryClient();
	useEffect(() => {
		void queryClient.invalidateQueries({
			queryKey: queryKeys.daySyncStates(date),
		});
	}, [pending, failed, date, queryClient]);
	return useQuery({
		queryKey: queryKeys.daySyncStates(date),
		queryFn: async () => {
			const states = daySyncStatesFromOutbox(await local.readOutbox(), date);
			const user = await local.getMeta("user_id");
			if (user)
				for (const { mutation: m, state } of await local.readGoalOutbox(user)) {
					if (
						m.type === "goal.set"
							? m.version.effective_date !== date
							: m.date !== date
					)
						continue;
					if (states[m.habit_id] !== "failed")
						states[m.habit_id] = state === "failed" ? "failed" : "pending";
				}
			return states;
		},
	});
}

// Online-only desktop organization and archived-task reuse hooks

export function useUpdateClassification() {
	const { remote, local } = useServices();
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (input: {
			habitId: string;
			classification: DesktopHabitClassification | null;
		}) => updateClassificationAction({ remote, local, queryClient }, input),
	});
}

export function usePreviewTaskMerge() {
	const { remote, local, sync } = useServices();
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (selection: DesktopTaskMergePreviewRequest) =>
			previewTaskMergeAction({ remote, local, sync, queryClient }, selection),
	});
}

export function useConfirmTaskMerge() {
	const { remote, local } = useServices();
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (request: ConfirmDesktopTaskMergeRequest) =>
			confirmTaskMergeAction({ remote, local, queryClient }, request),
	});
}

export function useUndoTaskMerge() {
	const { remote, local } = useServices();
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (input: { mergeId: string; version?: number }) =>
			undoTaskMergeAction({ remote, local, queryClient }, input),
	});
}

export function useArchivedTasks() {
	const { remote } = useServices();
	return useQuery({
		queryKey: queryKeys.archivedTasks,
		queryFn: () => remote.listArchivedTasks(),
	});
}

export function useReuseArchivedTask() {
	const { remote, local, sync } = useServices();
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (body: ReuseArchivedTaskRequest) =>
			reuseArchivedTaskAction({ remote, local, sync, queryClient }, body),
	});
}

/**
 * Marks a habit done/undone on `date`. The day updates at once and rolls back
 * if the write fails; the heatmap refetches afterwards. `onError` lets the
 * screen show feedback (401s are already handled globally).
 */
export function useToggleCompletion(
	date: CalendarDate,
	onError?: (error: Error) => void
) {
	const { repository } = useServices();
	const key = queryKeys.day(date);
	const summaryKey = queryKeys.summary(parseCalendarDate(date).year);
	const mutationKey = ["completion", date];

	return useMutation({
		mutationKey,
		mutationFn: ({ habitId, completed }: CompletionChange) =>
			repository.setCompletion(habitId, date, completed),
		onMutate: async (change, { client }) => {
			// A refetch in flight would overwrite the optimistic values.
			await Promise.all([
				client.cancelQueries({ queryKey: key }),
				client.cancelQueries({ queryKey: summaryKey }),
			]);
			const previous = client.getQueryData<DayData>(key);
			const previousSummary = client.getQueryData<SummaryDay[]>(summaryKey);
			if (previous) {
				const next = withCompletion(previous, change);
				client.setQueryData<DayData>(key, next);
				// The heatmap cell follows at once, not after a refetch.
				if (previousSummary) {
					client.setQueryData(
						summaryKey,
						withSummaryDay(previousSummary, next)
					);
				}
			}
			return { previous, previousSummary };
		},
		onError: (error, _change, result, { client }) => {
			if (result?.previous) client.setQueryData(key, result.previous);
			if (result?.previousSummary) {
				client.setQueryData(summaryKey, result.previousSummary);
			}
			onError?.(error);
		},
		onSettled: (_data, _error, _change, _result, { client }) => {
			// With several quick toggles, refetch only after the last one:
			// an earlier refetch would briefly undo the pending ones.
			if (client.isMutating({ mutationKey }) > 1) return;
			// Every cached day (a deadline task's completion moves its due
			// date's failure, 2.13.0) and the first completions ("Histórico").
			return Promise.all([
				client.invalidateQueries({ queryKey: queryKeys.days }),
				client.invalidateQueries({ queryKey: queryKeys.summaries }),
				// 2.16.0: a completion can fulfill a postponed occurrence early.
				client.invalidateQueries({ queryKey: queryKeys.reschedules }),
				client.invalidateQueries({
					queryKey: [...queryKeys.habits, "deadline-firsts"],
				}),
				client.invalidateQueries({
					queryKey: [...queryKeys.habits, "task-firsts"],
				}),
			]);
		},
	});
}

export {
	useWeeklyRange,
	useRecordWeekly,
	useWeeklyQueue,
} from "./sync/weekly-hooks.ts";
