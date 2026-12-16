import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { DataError, errorMessage, isUnauthorized } from "./errors.ts";
import { queryKeys } from "./query-keys.ts";
import { useServices } from "./services.ts";
import { useToast } from "@/ui/toast.tsx";

// Keep the cached copy available offline. Moving a card requires a confirmed
// response, independent of the habit mutation queue.
export function useHistoryArchive(enabled: boolean) {
	const { local, remote } = useServices();
	const client = useQueryClient();
	const toast = useToast();
	const cached = useQuery({
		queryKey: queryKeys.historyArchive,
		queryFn: () => local.getHistoryArchive(),
		enabled,
	});
	const userId = cached.data?.userId;
	const archive = cached.data?.archive;
	const refresh = useQuery({
		queryKey: ["history-archive-refresh", userId],
		enabled: enabled && !!userId,
		staleTime: 0,
		retry: false,
		queryFn: async () => {
			if (!userId) return null;
			const next = await remote.getHistoryArchive();
			if (await local.saveHistoryArchive(userId, next))
				await client.invalidateQueries({ queryKey: queryKeys.historyArchive });
			return next.version;
		},
	});
	const { refetch } = refresh;
	useFocusEffect(
		useCallback(() => {
			if (enabled && userId) void refetch({ cancelRefetch: false });
		}, [enabled, userId, refetch])
	);
	const move = useMutation({
		mutationFn: async ({
			habitId,
			archived,
		}: {
			habitId: string;
			archived: boolean;
		}) => {
			if (!userId || !archive)
				throw new DataError("offline", "No archive snapshot");
			const next = await remote.updateHistoryArchive({
				version: archive.version,
				habitId,
				archived,
			});
			await local.saveHistoryArchive(userId, next);
			await client.invalidateQueries({ queryKey: queryKeys.historyArchive });
		},
		onSuccess: (_, change) =>
			toast(
				"info",
				change.archived ? "Movido para Arquivados" : "Movido para Geral"
			),
		onError: (error) => {
			if (isUnauthorized(error)) return;
			if (error instanceof DataError && error.kind === "conflict") {
				void refetch();
				toast(
					"error",
					"O histórico mudou em outro dispositivo. Tente novamente."
				);
			} else
				toast("error", "Não foi possível mover o item", errorMessage(error));
		},
	});
	return {
		placements: archive?.placements,
		move,
		unavailable: refresh.isError || cached.isError,
		refetch,
	};
}
