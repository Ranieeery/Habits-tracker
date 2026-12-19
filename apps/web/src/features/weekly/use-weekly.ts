import { ApiClientError, unwrap, type ApiClient } from "@habits/api-client";
import {
	WeeklyMutation,
	WeeklyPullResponse,
	WeeklyPushResponse,
	WEEKLY_VERSION,
	WEEKLY_VERSION_HEADER,
	SYNC_PROTOCOL_VERSION,
	type WeeklyRoutine,
	type WeeklyProgressEntry,
} from "@habits/contracts";
import { weeklyRange, sortHabits } from "@habits/core";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queries.ts";
import { useServices } from "@/lib/services.ts";

interface Feed {
	cursor: string;
	routines: WeeklyRoutine[];
	entries: WeeklyProgressEntry[];
}
export async function readWeekly(
	api: ApiClient,
	previous?: Feed | null,
	signal?: AbortSignal
): Promise<Feed | null> {
	let cursor = previous?.cursor;
	const routines = new Map(previous?.routines.map((r) => [r.id, r]));
	const entries = new Map(
		previous?.entries.map((e) => [e.mutation.mutation_id, e])
	);
	let reset = false;
	const seen = new Set<string>();
	for (;;) {
		let page: WeeklyPullResponse;
		try {
			page = WeeklyPullResponse.parse(
				await unwrap(
					api.v1.sync.weekly.pull.$get(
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
		if (page.range) throw new Error("Unexpected weekly range");
		if (page.reset) {
			if (reset) throw new Error("Repeated weekly reset");
			reset = true;
			routines.clear();
			entries.clear();
			seen.clear();
		}
		for (const r of page.routines) routines.set(r.id, r);
		for (const e of page.entries) entries.set(e.mutation.mutation_id, e);
		if (!page.has_more)
			return {
				cursor: page.cursor,
				routines: sortHabits(
					[...routines.values()].filter((r) => r.deleted_at === null)
				),
				entries: [...entries.values()],
			};
		if (page.cursor === cursor || seen.has(page.cursor))
			throw new Error("Weekly cursor stalled");
		seen.add(page.cursor);
		cursor = page.cursor;
	}
}

export async function writeWeekly(api: ApiClient, input: WeeklyMutation) {
	const mutation = WeeklyMutation.parse(input);
	const receipt = WeeklyPushResponse.parse(
		await unwrap(
			api.v1.sync.weekly.push.$post(
				{
					json: {
						protocol: SYNC_PROTOCOL_VERSION,
						weekly_version: WEEKLY_VERSION,
						mutation,
					},
				},
				{ headers: { [WEEKLY_VERSION_HEADER]: String(WEEKLY_VERSION) } }
			)
		)
	);
	if (receipt.mutation_id !== mutation.mutation_id)
		throw new Error("Unexpected weekly receipt");
	return receipt;
}
const sessionId = (client: ReturnType<typeof useQueryClient>) =>
	client.getQueryData<{ id: string }>(queryKeys.session)?.id ?? null;
export function useWeeklyRange(
	from: string,
	to: string,
	habitId?: string,
	includeAllRoutines = false
) {
	const { api } = useServices();
	const client = useQueryClient();
	const queryKey = ["weekly", sessionId(client)] as const;
	return useQuery({
		queryKey,
		staleTime: 30000,
		retry: false,
		queryFn: ({ signal }) =>
			readWeekly(api, client.getQueryData<Feed | null>(queryKey), signal),
		select: (feed) => {
			const range = weeklyRange(from, to);
			if (!range) throw new Error("Invalid weekly interval");
			const routines =
				feed?.routines.filter(
					(r) =>
						(!habitId || r.id === habitId) &&
						(includeAllRoutines ||
							(r.start_date <= range.end &&
								(!r.lifecycle.end_date || r.lifecycle.end_date >= range.from)))
				) ?? [];
			const ids = new Set(routines.map((r) => r.id));
			return {
				supported: !!feed,
				routines,
				entries:
					feed?.entries.filter(
						({ mutation: m }) =>
							ids.has(m.habit_id) &&
							m.week_start >= range.from &&
							m.week_start <= range.to
					) ?? [],
			};
		},
	});
}
export function useRecordWeekly() {
	const { api } = useServices();
	const client = useQueryClient();
	const user = sessionId(client);
	const queryKey = ["weekly", user] as const;
	return useMutation({
		mutationKey: ["weekly"],
		scope: { id: "weekly-writes" },
		networkMode: "always",
		retry: false,
		mutationFn: async (m: WeeklyMutation) => {
			if (sessionId(client) !== user || !client.getQueryData<Feed>(queryKey))
				throw new Error("Sincronize as metas semanais antes de registrar.");
			return writeWeekly(api, m);
		},
		onSettled: async () => {
			if (sessionId(client) === user)
				await Promise.all([
					client.invalidateQueries({ queryKey, refetchType: "all" }),
					client.invalidateQueries({
						queryKey: [...queryKeys.summaries, "insight-range"],
					}),
				]);
		},
	});
}
