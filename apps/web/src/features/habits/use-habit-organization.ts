import type {
	DesktopHabitClassification,
	DesktopOrganization,
	Habit,
} from "@habits/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { errorMessage } from "@/lib/errors.ts";
import {
	invalidateHabitData,
	organizationQuery,
	putOrganization,
	queryKeys,
	undoTaskMerge,
} from "@/lib/queries.ts";
import { isUnauthorized } from "@/lib/query-client.ts";
import { useServices } from "@/lib/services.ts";

export function useHabitOrganization() {
	const { api } = useServices();
	const client = useQueryClient();
	const query = useQuery(organizationQuery(api));

	const publish = async (data: DesktopOrganization) => {
		await client.cancelQueries({ queryKey: queryKeys.organization });
		client.setQueryData<DesktopOrganization>(
			queryKeys.organization,
			(current) => (current && current.version > data.version ? current : data)
		);
	};

	const onError = (title: string) => async (error: unknown) => {
		if (!isUnauthorized(error)) {
			toast.error(title, { description: errorMessage(error) });
		}
		await client.invalidateQueries({ queryKey: queryKeys.organization });
	};

	const refreshAfterMerge = async (data: DesktopOrganization) => {
		await publish(data);
		await invalidateHabitData(client);
	};

	const classification = useMutation({
		mutationFn: (data: Parameters<typeof putOrganization>[1]) =>
			putOrganization(api, data),
		onSuccess: async (data) => {
			await publish(data);
			await client.invalidateQueries({ queryKey: queryKeys.archivedTasks });
		},
		onError: onError("Não foi possível alterar a classificação"),
	});

	const undo = useMutation({
		mutationFn: ({ id, version }: { id: string; version: number }) =>
			undoTaskMerge(api, id, version),
		onSuccess: async (data) => {
			await refreshAfterMerge(data);
			toast.success("União desfeita");
		},
		onError: onError("Não foi possível desfazer a união"),
	});

	const classify = (habit: Habit, value: DesktopHabitClassification | null) => {
		if (!query.data) return;
		const classifications = { ...query.data.classifications };
		if (value) classifications[habit.id] = value;
		else delete classifications[habit.id];
		classification.mutate({ version: query.data.version, classifications });
	};

	const undoMerge = (id: string) => {
		if (query.data) undo.mutate({ id, version: query.data.version });
	};

	return {
		query,
		classify,
		undoMerge,
		refreshAfterMerge,
		isPending: classification.isPending || undo.isPending,
	};
}
