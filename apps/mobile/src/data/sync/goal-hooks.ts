import { goalVersionAt, goalProgress } from "@habits/core";
import { goalValue } from "./goal-label.ts";
import { GoalMutation, type QuantitativeGoal } from "@habits/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServices } from "../services.ts";
import { invalidateHabitData, queryKeys } from "../query-keys.ts";
import { localGoals } from "../local/goal-projection.ts";
import {
	goalReviews,
	resolveGoalReview,
	type GoalReview,
} from "./goal-review.ts";
import { useSyncStatus } from "./hooks.ts";

export function useGoalQueue() {
	const { local, newId, now, sync } = useServices();
	const client = useQueryClient();
	const { pending, failed } = useSyncStatus();
	const query = useQuery({
		queryKey: [...queryKeys.goals, "queue", pending, failed],
		queryFn: () => goalReviews(local),
		networkMode: "always",
	});
	const resolve = useMutation({
		networkMode: "always",
		mutationFn: ({ item, confirm }: { item: GoalReview; confirm: boolean }) =>
			resolveGoalReview(local, item, confirm, newId, now()),
		onSuccess: async () => {
			sync.notifyLocalWrite();
			await sync.refresh();
			await invalidateHabitData(client);
		},
		onError: () => client.invalidateQueries({ queryKey: queryKeys.goals }),
	});
	return { query, resolve };
}

export function useGoalProgress(habitId: string) {
	const { local, newId, now } = useServices();
	return useQuery({
		queryKey: [...queryKeys.goals, habitId],
		networkMode: "always",
		queryFn: async () =>
			localGoals(
				local,
				(await local.getMeta("user_id")) ?? "",
				habitId,
				now(),
				newId
			),
	});
}

export function useRecordGoal() {
	const { local, newId, now, sync } = useServices();
	const client = useQueryClient();
	return useMutation({
		networkMode: "always",
		scope: { id: "goal-writes" },
		mutationFn: async ({
			user,
			mutation,
		}: {
			user: string;
			mutation: GoalMutation;
		}) => {
			const parsed = GoalMutation.parse(mutation);
			if (!(await local.getGoalCursor(user)))
				throw new Error(
					"Sincronize com uma versão compatível da API antes de registrar metas."
				);
			return localGoals(local, user, parsed.habit_id, now(), newId, parsed);
		},
		onSuccess: () => {
			sync.notifyLocalWrite();
			return invalidateHabitData(client);
		},
	});
}

export function useGoalClock() {
	return useServices().now;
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

export function useDayGoals(
	date: string,
	occurrences: { id: string; origin: string }[]
) {
	const { local, newId, now } = useServices();
	return useQuery({
		queryKey: [...queryKeys.goals, "day", date, occurrences],
		networkMode: "always",
		queryFn: async () => {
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
		},
	});
}
