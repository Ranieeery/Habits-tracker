import { WeeklyMutation } from "@habits/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { localWeekly } from "../local/weekly-projection.ts";
import { useServices } from "../services.ts";
import { queryKeys, invalidateHabitData } from "../query-keys.ts";
import { useSyncStatus } from "./hooks.ts";
import {
	weeklyReviews,
	resolveWeeklyReview,
	type WeeklyReview,
} from "./weekly-review.ts";

export function useWeeklyRange(
	user: string,
	from: string,
	to: string,
	habitId?: string
) {
	const { local, now } = useServices();
	return useQuery({
		queryKey: [...queryKeys.goals, "weekly", user, from, to, habitId],
		enabled: !!user,
		networkMode: "always",
		queryFn: () => localWeekly(local, user, from, to, now(), habitId),
	});
}

const scope = { id: "weekly-writes" };
export function useRecordWeekly() {
	const { local, now, sync } = useServices();
	const client = useQueryClient();
	return useMutation({
		scope,
		networkMode: "always",
		mutationFn: ({
			user,
			from,
			to,
			mutation,
		}: {
			user: string;
			from: string;
			to: string;
			mutation: WeeklyMutation;
		}) => {
			const m = WeeklyMutation.parse(mutation);
			return localWeekly(local, user, from, to, now(), m.habit_id, m);
		},
		onSuccess: () => {
			sync.notifyLocalWrite();
			return invalidateHabitData(client);
		},
	});
}

export function useWeeklyQueue() {
	const { local, now, newId, sync } = useServices();
	const { pending, failed } = useSyncStatus();
	const client = useQueryClient();
	const query = useQuery({
		queryKey: [...queryKeys.goals, "weekly-queue", pending, failed],
		networkMode: "always",
		queryFn: () => weeklyReviews(local, now()),
	});
	const resolve = useMutation({
		scope,
		networkMode: "always",
		mutationFn: ({ item, confirm }: { item: WeeklyReview; confirm: boolean }) =>
			resolveWeeklyReview(local, item, confirm, newId, now()),
		onSuccess: async () => {
			sync.notifyLocalWrite();
			await sync.refresh();
			await invalidateHabitData(client);
		},
		onError: () => client.invalidateQueries({ queryKey: queryKeys.goals }),
	});
	return { query, resolve };
}
