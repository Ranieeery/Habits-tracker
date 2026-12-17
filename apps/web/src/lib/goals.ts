import { ApiClientError, unwrap, type ApiClient } from "@habits/api-client";
import { goalTouchedOrigins } from "@habits/core";
import {
	SyncPullResponse,
	SYNC_PULL_MAX_LIMIT,
	type Habit,
	type Completion,
	type HabitReschedule,
	GoalMutation,
	GoalPullResponse,
	GoalPushResponse,
	GOAL_VERSION,
	SYNC_PROTOCOL_VERSION,
	type GoalHistory,
	type GoalProgressEntry,
} from "@habits/contracts";
import {
	queryOptions,
	useQuery,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import { invalidateHabitData, queryKeys } from "./queries.ts";
import { useServices } from "./services.ts";

interface GoalData {
	history: GoalHistory;
	entries: GoalProgressEntry[];
}
interface GoalFeed {
	cursor: string;
	habits: Record<string, GoalData>;
}
const empty: GoalData = { history: [], entries: [] };
const key = ["quantitative-goals"] as const;

// Stage the whole page sequence in memory. Cancellation, reset and failed
// pages must never leave a partially updated version/entry pair in the cache.
export async function readGoals(
	api: ApiClient,
	previous?: GoalFeed | null,
	signal?: AbortSignal
): Promise<GoalFeed | null> {
	let cursor = previous?.cursor;
	let reset = false;
	const seen = new Set<string>();
	const habits = { ...previous?.habits };
	const changed = new Set<string>();
	const touched = (id: string) => {
		if (!changed.has(id)) {
			const old = habits[id] ?? empty;
			habits[id] = { history: old.history, entries: [...old.entries] };
			changed.add(id);
		}
		return habits[id]!;
	};
	for (;;) {
		let page: GoalPullResponse;
		try {
			page = GoalPullResponse.parse(
				await unwrap(
					api.v1.sync.goals.pull.$get(
						{ query: cursor ? { cursor } : {} },
						{ init: { signal } }
					)
				)
			);
		} catch (error) {
			if (
				!previous &&
				!cursor &&
				error instanceof ApiClientError &&
				error.status === 404
			)
				return null;
			throw error;
		}
		if (page.reset) {
			if (reset) throw new Error("Repeated goal reset");
			reset = true;
			for (const id of Object.keys(habits)) delete habits[id];
			changed.clear();
			seen.clear();
		}
		for (const state of page.states)
			touched(state.habit_id).history = state.history;
		for (const entry of page.entries)
			touched(entry.mutation.habit_id).entries.push(entry);
		if (!page.has_more) return { cursor: page.cursor, habits };
		if (seen.has(page.cursor) || cursor === page.cursor)
			throw new Error("Goal cursor stalled");
		seen.add(page.cursor);
		cursor = page.cursor;
	}
}

export async function writeGoal(api: ApiClient, input: GoalMutation) {
	const mutation = GoalMutation.parse(input);
	const result = GoalPushResponse.parse(
		await unwrap(
			api.v1.sync.goals.push.$post({
				json: {
					protocol: SYNC_PROTOCOL_VERSION,
					goal_version: GOAL_VERSION,
					mutation,
				},
			})
		)
	);
	if (result.mutation_id !== mutation.mutation_id)
		throw new Error("Invalid goal receipt");
	return result;
}

export function goalsQuery(api: ApiClient, user: string | null) {
	const queryKey = [...key, user] as const;
	return queryOptions({
		queryKey,
		queryFn: ({ client, signal }) =>
			readGoals(api, client.getQueryData<GoalFeed | null>(queryKey), signal),
		staleTime: 30_000,
		retry: false,
	});
}

function useFeedKey() {
	const client = useQueryClient();
	return [
		...key,
		client.getQueryData<{ id: string }>(queryKeys.session)?.id ?? null,
	] as const;
}

interface PreviewFacts {
	cursor: string;
	habits: Record<string, Habit>;
	completions: Record<string, Completion>;
	moves: Record<string, HabitReschedule>;
}

// Only open the general stream when editing. The day endpoint omits tombstones.
export async function readPreviewFacts(
	api: ApiClient,
	previous?: PreviewFacts,
	signal?: AbortSignal
): Promise<PreviewFacts> {
	let cursor = previous?.cursor;
	let habits = { ...previous?.habits },
		completions = { ...previous?.completions },
		moves = { ...previous?.moves };
	const seen = new Set<string>();
	for (;;) {
		const page = SyncPullResponse.parse(
			await unwrap(
				api.v1.sync.pull.$get(
					{
						query: {
							...(cursor ? { cursor } : {}),
							limit: String(SYNC_PULL_MAX_LIMIT),
						},
					},
					{ init: { signal } }
				)
			)
		);
		if (page.reset) {
			if (!cursor || !previous) throw new Error("Repeated preview reset");
			previous = undefined;
			habits = {};
			completions = {};
			moves = {};
			cursor = undefined;
			seen.clear();
			continue;
		}
		for (const h of page.changes.habits) habits[h.id] = h;
		for (const c of page.changes.completions) completions[c.id] = c;
		for (const r of page.changes.reschedules) moves[r.id] = r;
		if (!page.has_more)
			return { cursor: page.cursor, habits, completions, moves };
		if (page.cursor === cursor || seen.has(page.cursor))
			throw new Error("Preview cursor stalled");
		cursor = page.cursor;
		seen.add(cursor);
	}
}

export function useHabitGoals(habitId: string, preview = false) {
	const { api } = useServices();
	const queryKey = useFeedKey();
	const query = useQuery(goalsQuery(api, queryKey[1]));
	const enabled = preview && !!habitId && !!query.data;
	const factsKey = ["goal-preview", queryKey[1]] as const;
	const facts = useQuery({
		queryKey: factsKey,
		enabled,
		staleTime: 0,
		retry: false,
		queryFn: ({ client, signal }) =>
			readPreviewFacts(
				api,
				client.getQueryData<PreviewFacts>(factsKey),
				signal
			),
	});
	const data = query.data?.habits[habitId] ?? empty;
	const touchedOrigins =
		enabled && facts.data
			? [
					...new Set([
						...goalTouchedOrigins(
							facts.data.habits[habitId],
							Object.values(facts.data.completions),
							Object.values(facts.data.moves)
						),
						...data.entries.map((e) => e.mutation.origin_date),
					]),
				]
			: [];
	const isError = query.isError || (enabled && facts.isError);
	return {
		...data,
		touchedOrigins,
		supported: !!query.data && !isError,
		isPending: query.isPending || (enabled && facts.isPending),
		isError,
	};
}

export function useWriteGoal() {
	const { api } = useServices();
	const client = useQueryClient();
	const queryKey = useFeedKey();
	return useMutation({
		mutationKey: key,
		scope: { id: "goal-writes" },
		networkMode: "always",
		retry: false,
		mutationFn: async (m: GoalMutation) => {
			if (!client.getQueryData<GoalFeed>(queryKey))
				throw new Error("A sincronização de metas está indisponível.");
			return writeGoal(api, m);
		},
		onSettled: async (_result, error) => {
			if (error && !(error instanceof ApiClientError && error.status === 409))
				return;
			await Promise.all([
				client.invalidateQueries({ queryKey, refetchType: "all" }),
				invalidateHabitData(client),
			]);
		},
	});
}
