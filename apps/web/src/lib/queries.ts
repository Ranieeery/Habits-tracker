import { ScheduleHistoryUnavailable } from "./errors.ts";
// TanStack Query keys and options for every server resource. Components use
// these instead of calling the API client directly.
import { type ApiClient, unwrap } from "@habits/api-client";
import type {
	CalendarDate,
	ConfirmDesktopTaskMergeRequest,
	CreateHabitRequest,
	CreateRescheduleRequest,
	DayResponse,
	ExceptionChange,
	Habit,
	DesktopOrganization,
	DesktopTaskMergePreviewRequest,
	ReuseArchivedTaskRequest,
	UpdateHabitRequest,
	UpdateDesktopOrganizationRequest,
	UpdateUserSettingsRequest,
	UpdateHistoryArchiveRequest,
} from "@habits/contracts";
import { queryOptions, type QueryClient } from "@tanstack/react-query";
import type { AuthService } from "./auth.ts";
import { mergedSourceIds } from "./desktop-organization.ts";
import type { BrowserSubscription } from "./push.ts";

export const queryKeys = {
	session: ["session"] as const,
	settings: ["settings"] as const,
	habits: ["habits"] as const,
	management: ["habits", "management"] as const,
	historyArchive: ["history-archive"] as const,
	organization: ["desktop-organization"] as const,
	archivedTasks: ["habits", "archived-tasks"] as const,
	days: ["day"] as const,
	day: (date: CalendarDate) => ["day", date] as const,
	summaries: ["summary"] as const,
	/** First completion of each deadline task (2.13.0). */
	deadlineFirsts: ["habits", "deadline-firsts"] as const,
	summary: (year: number) => ["summary", year] as const,
	habitSummary: (year: number, habitId: string) =>
		["summary", year, habitId] as const,
	/** Live postponed occurrences (2.16.0) and their habits' completions. */
	reschedules: ["reschedules"] as const,
};

export function sessionQuery(auth: AuthService) {
	return queryOptions({
		queryKey: queryKeys.session,
		queryFn: () => auth.getSession(),
		staleTime: 5 * 60_000,
	});
}

export function settingsQuery(api: ApiClient) {
	return queryOptions({
		queryKey: queryKeys.settings,
		queryFn: async () => (await unwrap(api.v1.settings.$get())).settings,
	});
}

export interface ManagementData {
	habits: Habit[];
	firsts: Record<string, CalendarDate>;
}

export function managementHabitsQuery(api: ApiClient) {
	return queryOptions({
		queryKey: queryKeys.management,
		queryFn: async (): Promise<ManagementData> => {
			const {
				habits,
				deadline_completions = [],
				once_completions = [],
			} = await unwrap(api.v1.habits.$get());
			return {
				habits,
				firsts: Object.fromEntries(
					[...deadline_completions, ...once_completions].map(
						({ habit_id, date }) => [habit_id, date]
					)
				),
			};
		},
	});
}

export function habitsQuery(api: ApiClient) {
	return queryOptions({
		queryKey: queryKeys.habits,
		queryFn: async ({ client }) => {
			const [{ habits }, organization] = await Promise.all([
				unwrap(api.v1.habits.$get()),
				client
					.fetchQuery(organizationQuery(api))
					.catch(() =>
						client.getQueryData<DesktopOrganization>(queryKeys.organization)
					),
			]);
			const hidden = mergedSourceIds(habits, organization);
			return habits.filter(({ id }) => !hidden.has(id));
		},
	});
}

export function historyArchiveQuery(api: ApiClient) {
	return queryOptions({
		queryKey: queryKeys.historyArchive,
		queryFn: () => unwrap(api.v1["history-archive"].$get()),
		staleTime: 0,
		retry: false,
	});
}

export function putHistoryArchive(
	api: ApiClient,
	request: UpdateHistoryArchiveRequest
) {
	return unwrap(api.v1["history-archive"].$put({ json: request }));
}

export function organizationQuery(api: ApiClient) {
	return queryOptions({
		queryKey: queryKeys.organization,
		queryFn: () => unwrap(api.v1["desktop-organization"].$get()),
	});
}

export function putOrganization(
	api: ApiClient,
	organization: UpdateDesktopOrganizationRequest
) {
	return unwrap(api.v1["desktop-organization"].$put({ json: organization }));
}

export function previewTaskMerge(
	api: ApiClient,
	selection: DesktopTaskMergePreviewRequest
) {
	return unwrap(
		api.v1["desktop-organization"]["merge-preview"].$post({ json: selection })
	);
}

export function confirmTaskMerge(
	api: ApiClient,
	request: ConfirmDesktopTaskMergeRequest
) {
	return unwrap(api.v1["desktop-organization"].merges.$post({ json: request }));
}

export function undoTaskMerge(
	api: ApiClient,
	mergeId: string,
	version: number
) {
	return unwrap(
		api.v1["desktop-organization"].merges[":merge_id"].$delete({
			param: { merge_id: mergeId },
			query: { version: String(version) },
		})
	);
}

export function archivedTasksQuery(api: ApiClient) {
	return queryOptions({
		queryKey: queryKeys.archivedTasks,
		queryFn: async () =>
			(await unwrap(api.v1.habits["archived-tasks"].$get())).tasks,
	});
}

export function reuseArchivedTask(
	api: ApiClient,
	body: ReuseArchivedTaskRequest
) {
	return unwrap(api.v1.habits["archived-tasks"].$post({ json: body }));
}

/** First completion of each deadline task, by habit id (2.13.0). */
export function deadlineFirstsQuery(api: ApiClient) {
	return queryOptions({
		queryKey: queryKeys.deadlineFirsts,
		queryFn: async (): Promise<Record<string, CalendarDate>> => {
			const { deadline_completions = [] } = await unwrap(api.v1.habits.$get());
			return Object.fromEntries(
				deadline_completions.map((item) => [item.habit_id, item.date])
			);
		},
	});
}

/**
 * The user's live postponements and the completions of their habits (2.16.0),
 * for what the web computes locally (the preview days, cards, "Próximos").
 */
export function reschedulesQuery(api: ApiClient) {
	return queryOptions({
		queryKey: queryKeys.reschedules,
		queryFn: () => unwrap(api.v1.reschedules.$get()),
	});
}

export function dayQuery(api: ApiClient, date: CalendarDate) {
	return queryOptions({
		queryKey: queryKeys.day(date),
		queryFn: (): Promise<DayResponse> =>
			unwrap(
				api.v1.day.$get({
					query: { date, overdue_policy: "recurring", merged: "1" },
				})
			),
	});
}

export function summaryQuery(api: ApiClient, year: number, habitId?: string) {
	return queryOptions({
		queryKey: habitId
			? queryKeys.habitSummary(year, habitId)
			: queryKeys.summary(year),
		queryFn: async () =>
			(
				await unwrap(
					api.v1.summary.$get({
						query: {
							year: String(year),
							merged: "1",
							...(habitId && { habit_id: habitId }),
						},
					})
				)
			).days,
	});
}

export function habitSummaryQuery(
	api: ApiClient,
	year: number,
	habitId: string
) {
	return summaryQuery(api, year, habitId);
}

export function insightsFactsQuery(api: ApiClient, today: CalendarDate) {
	return queryOptions({
		queryKey: [...queryKeys.summaries, "insights", today] as const,
		queryFn: () => unwrap(api.v1.insights.$get()),
	});
}

export function setException(
	api: ApiClient,
	habitId: string,
	change: ExceptionChange
) {
	return unwrap(
		api.v1.habits[":habit_id"].exceptions.$post({
			param: { habit_id: habitId },
			json: change,
		})
	);
}

export function setCompletion(
	api: ApiClient,
	habitId: string,
	date: CalendarDate,
	completed: boolean
) {
	return unwrap(
		api.v1.habits[":habit_id"].completions[":date"].$put({
			param: { habit_id: habitId, date },
			json: { completed },
		})
	);
}

export async function createHabit(api: ApiClient, body: CreateHabitRequest) {
	return (await unwrap(api.v1.habits.$post({ json: body }))).habit;
}

export async function updateHabit(
	api: ApiClient,
	habitId: string,
	body: UpdateHabitRequest
) {
	// Older APIs silently strip unknown PATCH fields and would rewrite the past.
	if (
		body.schedule_edit &&
		!(await unwrap(api.v1.habits.$get())).schedule_history_supported
	)
		throw new ScheduleHistoryUnavailable();
	return (
		await unwrap(
			api.v1.habits[":habit_id"].$patch({
				param: { habit_id: habitId },
				json: body,
			})
		)
	).habit;
}

/** Deletes an archived habit (2.11.0); 409 `conflict` when not archived. */
export async function deleteHabit(api: ApiClient, habitId: string) {
	return (
		await unwrap(
			api.v1.habits[":habit_id"].$delete({ param: { habit_id: habitId } })
		)
	).habit;
}

/** Postpones one occurrence (2.16.0); 409/422 with `details.reason`. */
export async function createReschedule(
	api: ApiClient,
	habitId: string,
	body: CreateRescheduleRequest
) {
	return (
		await unwrap(
			api.v1.habits[":habit_id"].reschedules.$post({
				param: { habit_id: habitId },
				json: body,
			})
		)
	).reschedule;
}

/** Undoes the last postponement of an occurrence (a tombstone). */
export async function undoReschedule(
	api: ApiClient,
	habitId: string,
	rescheduleId: string
) {
	return (
		await unwrap(
			api.v1.habits[":habit_id"].reschedules[":reschedule_id"].$delete({
				param: { habit_id: habitId, reschedule_id: rescheduleId },
			})
		)
	).reschedule;
}

/** Undoes a deletion: the habit comes back archived, with its history. */
export async function restoreHabit(api: ApiClient, habitId: string) {
	return (
		await unwrap(
			api.v1.habits[":habit_id"].restore.$post({
				param: { habit_id: habitId },
			})
		)
	).habit;
}

export async function updateSettings(
	api: ApiClient,
	body: UpdateUserSettingsRequest
) {
	return (await unwrap(api.v1.settings.$patch({ json: body }))).settings;
}

/** After a habit or completion change: lists, days and heatmaps refetch. */
export function invalidateHabitData(queryClient: QueryClient) {
	return Promise.all([
		queryClient.invalidateQueries({ queryKey: queryKeys.habits }),
		queryClient.invalidateQueries({ queryKey: queryKeys.organization }),
		queryClient.invalidateQueries({ queryKey: queryKeys.days }),
		queryClient.invalidateQueries({ queryKey: ["goal-preview"] }),
		queryClient.invalidateQueries({ queryKey: queryKeys.summaries }),
		queryClient.invalidateQueries({ queryKey: queryKeys.reschedules }),
	]);
}

/** Registers (or refreshes) this browser; returns the API's id for it. */
export async function registerWebPush(
	api: ApiClient,
	subscription: BrowserSubscription,
	deviceLabel: string | null
) {
	const { subscription: stored } = await unwrap(
		api.v1.push.subscriptions.$post({
			json: {
				kind: "webpush",
				endpoint: subscription.endpoint,
				keys: subscription.keys,
				...(deviceLabel ? { device_label: deviceLabel } : {}),
			},
		})
	);
	return stored.id;
}

export function deletePushSubscription(api: ApiClient, subscriptionId: string) {
	return unwrap(
		api.v1.push.subscriptions[":subscription_id"].$delete({
			param: { subscription_id: subscriptionId },
		})
	);
}

export function sendTestPush(api: ApiClient) {
	return unwrap(api.v1.push.test.$post());
}

// Sensitive export pages belong only to the current settings view. Never cache them.
export { readExport as fetchAccountExport } from "@habits/api-client";
