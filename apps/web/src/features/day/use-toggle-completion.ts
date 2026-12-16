import { ApiClientError } from "@habits/api-client";
import type { CalendarDate, DayResponse } from "@habits/contracts";
import { useMutation, useMutationState } from "@tanstack/react-query";
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { toast } from "sonner";
import { queryKeys, setCompletion } from "@/lib/queries.ts";
import { useServices } from "@/lib/services.ts";

export interface ToggleVariables {
	habitId: string;
	completed: boolean;
	habitName?: string;
	undo?: boolean;
}

export const UNDO_DURATION_MS = 6000;

export function withCompletion(
	day: DayResponse,
	{ habitId, completed }: ToggleVariables
): DayResponse {
	const others = day.completed_habit_ids.filter((id) => id !== habitId);
	return {
		...day,
		completed_habit_ids: completed ? [...others, habitId] : others,
	};
}

export function useToggleCompletion(date: CalendarDate) {
	const { api } = useServices();
	const key = queryKeys.day(date);
	const mutationKey = ["completion", date];
	const undoToast = useRef<string | number | null>(null);
	const undoGeneration = useRef(0);
	const latestToggle = useRef<(change: ToggleVariables) => void>(null);
	const inFlight = useRef(new Set<string>());

	const dismissUndo = useCallback(() => {
		undoGeneration.current++;
		if (undoToast.current !== null) toast.dismiss(undoToast.current);
		undoToast.current = null;
	}, []);
	useEffect(() => dismissUndo, [dismissUndo, date]);

	const mutation = useMutation({
		mutationKey,
		mutationFn: (change: ToggleVariables) =>
			setCompletion(api, change.habitId, date, change.completed),
		onMutate: () => {
			dismissUndo();
			return undoGeneration.current;
		},
		onSuccess: async (_data, change, generation, { client }) => {
			await client.cancelQueries({ queryKey: key });
			client.setQueryData<DayResponse>(key, (day) =>
				day ? withCompletion(day, change) : undefined
			);
			if (generation !== undoGeneration.current) return;
			if (change.undo) {
				undoToast.current = toast("Alteração desfeita");
				return;
			}
			const name = change.habitName ? `: ${change.habitName}` : "";
			undoToast.current = toast(
				`${change.completed ? "Marcado" : "Desmarcado"}${name}`,
				{
					duration: UNDO_DURATION_MS,
					action: {
						label: "Desfazer",
						onClick: () => {
							if (generation === undoGeneration.current)
								latestToggle.current?.({
									...change,
									completed: !change.completed,
									undo: true,
								});
						},
					},
				}
			);
		},
		onSettled: (_data, _error, change, _result, { client }) => {
			inFlight.current.delete(change.habitId);
			void Promise.all([
				client.invalidateQueries({ queryKey: queryKeys.days }),
				client.invalidateQueries({ queryKey: queryKeys.summaries }),
				client.invalidateQueries({ queryKey: queryKeys.deadlineFirsts }),
				client.invalidateQueries({ queryKey: queryKeys.management }),
				client.invalidateQueries({ queryKey: queryKeys.reschedules }),
			]);
		},
	});

	const states = useMutationState({
		filters: { mutationKey, exact: true },
		select: ({ state }) => ({
			change: state.variables as ToggleVariables,
			pending: state.status === "pending",
			error: state.error,
		}),
	});
	const rows = new Map(states.map((state) => [state.change.habitId, state]));
	const dateLocked = states.some(
		({ error }) =>
			error instanceof ApiClientError && error.code === "date_out_of_range"
	);

	function mutate(change: ToggleVariables) {
		if (
			dateLocked ||
			rows.get(change.habitId)?.pending ||
			inFlight.current.has(change.habitId)
		)
			return;
		inFlight.current.add(change.habitId);
		mutation.mutate(change);
	}

	// A toast outlives the render that created it, when the row was still pending.
	useLayoutEffect(() => {
		latestToggle.current = mutate;
		return () => {
			latestToggle.current = null;
		};
	});
	return { rows, dateLocked, mutate, dismissUndo };
}

export type CompletionToggle = ReturnType<typeof useToggleCompletion>;
