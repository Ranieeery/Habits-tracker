import type {
	CalendarDate,
	ConfirmDesktopTaskMergeRequest,
	DesktopHabitClassification,
	DesktopTaskMergePreviewRequest,
	ReuseArchivedTaskRequest,
} from "@habits/contracts";
import { habitDependency } from "@habits/core";
import type { QueryClient } from "@tanstack/react-query";
import { DataError, toDataError } from "./errors.ts";
import type { LocalStore, OutboxEntry } from "./local/store.ts";
import { invalidateHabitData, queryKeys } from "./query-keys.ts";
import type { RemoteRepository } from "./repository.ts";
import type { SyncEngine } from "./sync/engine.ts";

export type DayHabitSyncState = "pending" | "failed";

/** Maps outbox entries for `date` to per-habit sync state (`pending` / `failed`). */
export function daySyncStatesFromOutbox(
	entries: readonly OutboxEntry[],
	date: CalendarDate
): Record<string, DayHabitSyncState> {
	const states: Record<string, DayHabitSyncState> = {};
	for (const entry of entries) {
		if (
			entry.mutation.type !== "completion.set" ||
			entry.mutation.date !== date
		) {
			continue;
		}
		if (entry.state === "pending" || entry.state === "failed") {
			states[entry.mutation.habit_id] = entry.state;
		}
	}
	return states;
}

export interface OnlineOrgDeps {
	remote: Pick<
		RemoteRepository,
		| "getDesktopOrganization"
		| "updateDesktopOrganization"
		| "previewTaskMerge"
		| "confirmTaskMerge"
		| "undoTaskMerge"
		| "reuseArchivedTask"
	>;
	local: Pick<
		LocalStore,
		| "getDesktopOrganization"
		| "setDesktopOrganization"
		| "readOutbox"
		| "readMirror"
	>;
	sync: Pick<SyncEngine, "sync">;
	queryClient: QueryClient;
}

function outboxEntriesForParticipants(
	entries: readonly OutboxEntry[],
	participants: ReadonlySet<string>
): OutboxEntry[] {
	return entries.filter((entry) => {
		const habitId =
			entry.mutation.type === "habit.create" ||
			entry.mutation.type === "lifecycle.create"
				? entry.mutation.id
				: habitDependency(entry.mutation);
		return habitId !== null && participants.has(habitId);
	});
}

export async function updateClassificationAction(
	{
		remote,
		local,
		queryClient,
	}: Pick<OnlineOrgDeps, "remote" | "local" | "queryClient">,
	{
		habitId,
		classification,
	}: { habitId: string; classification: DesktopHabitClassification | null }
) {
	const current = await local.getDesktopOrganization();
	const classifications = { ...current.classifications };
	if (classification === null) {
		delete classifications[habitId];
	} else {
		classifications[habitId] = classification;
	}
	try {
		const updated = await remote.updateDesktopOrganization({
			version: current.version,
			classifications,
		});
		await local.setDesktopOrganization(updated);
		queryClient.setQueryData(queryKeys.organization, updated);
		await Promise.all([
			queryClient.invalidateQueries({ queryKey: queryKeys.archivedTasks }),
			queryClient.invalidateQueries({ queryKey: queryKeys.insights }),
		]);
		return updated;
	} catch (error) {
		const err = toDataError(error);
		if (err.kind === "conflict" || err.kind === "offline") {
			const latest = await remote.getDesktopOrganization().catch(() => null);
			if (latest) {
				await local.setDesktopOrganization(latest);
				queryClient.setQueryData(queryKeys.organization, latest);
				await Promise.all([
					queryClient.invalidateQueries({ queryKey: queryKeys.archivedTasks }),
					queryClient.invalidateQueries({ queryKey: queryKeys.insights }),
				]);
				if (
					err.kind === "offline" &&
					latest.version > current.version &&
					(latest.classifications[habitId] ?? null) === classification
				) {
					return latest;
				}
			}
		}
		throw err;
	}
}

async function ensureParticipantsSynced(
	local: OnlineOrgDeps["local"],
	sync: OnlineOrgDeps["sync"],
	participants: ReadonlySet<string>,
	messages: {
		failed: string;
		offline: string;
		pending: string;
	}
) {
	const relevant = outboxEntriesForParticipants(
		await local.readOutbox(),
		participants
	);
	if (relevant.some((entry) => entry.state === "failed")) {
		throw new DataError("conflict", messages.failed, {
			code: "sync_failed_blocking",
		});
	}
	if (
		relevant.some(
			(entry) => entry.state === "pending" || entry.state === "applied"
		)
	) {
		const outcome = await sync.sync("manual");
		const after = outboxEntriesForParticipants(
			await local.readOutbox(),
			participants
		);
		if (after.some((entry) => entry.state === "failed")) {
			throw new DataError("conflict", messages.failed, {
				code: "sync_failed_blocking",
			});
		}
		if (
			after.some(
				(entry) => entry.state === "pending" || entry.state === "applied"
			)
		) {
			throw new DataError(
				outcome === "offline" ? "offline" : "conflict",
				outcome === "offline" ? messages.offline : messages.pending
			);
		}
	}
}

export async function previewTaskMergeAction(
	{ remote, local, sync, queryClient }: OnlineOrgDeps,
	selection: DesktopTaskMergePreviewRequest
) {
	await ensureParticipantsSynced(
		local,
		sync,
		new Set([selection.primaryId, ...selection.sourceIds]),
		{
			failed:
				"Resolva as falhas de sincronização destas tarefas antes de uni-las.",
			offline: "Sem conexão com o servidor. Sincronize antes de unir tarefas.",
			pending:
				"Ainda há alterações pendentes de sincronização para estas tarefas.",
		}
	);
	try {
		return await remote.previewTaskMerge(selection);
	} catch (error) {
		const err = toDataError(error);
		if (err.kind === "conflict") {
			const latest = await remote.getDesktopOrganization().catch(() => null);
			if (latest) {
				await local.setDesktopOrganization(latest);
				queryClient.setQueryData(queryKeys.organization, latest);
			}
		}
		throw err;
	}
}

export async function confirmTaskMergeAction(
	{
		remote,
		local,
		queryClient,
	}: Pick<OnlineOrgDeps, "remote" | "local" | "queryClient">,
	request: ConfirmDesktopTaskMergeRequest
) {
	try {
		const updated = await remote.confirmTaskMerge(request);
		await local.setDesktopOrganization(updated);
		queryClient.setQueryData(queryKeys.organization, updated);
		await invalidateHabitData(queryClient);
		return updated;
	} catch (error) {
		const err = toDataError(error);
		if (err.kind === "conflict" || err.kind === "offline") {
			const latest = await remote.getDesktopOrganization().catch(() => null);
			if (latest) {
				await local.setDesktopOrganization(latest);
				queryClient.setQueryData(queryKeys.organization, latest);
				const matched = latest.merges.find((merge) => merge.id === request.id);
				await invalidateHabitData(queryClient);
				if (
					matched &&
					matched.primaryId === request.primaryId &&
					matched.effectiveDate === request.effectiveDate &&
					matched.sourceIds.length === request.sourceIds.length &&
					matched.sourceIds.every(
						(id, index) => id === request.sourceIds[index]
					)
				) {
					return latest;
				}
			}
		}
		throw err;
	}
}

export async function undoTaskMergeAction(
	{
		remote,
		local,
		queryClient,
	}: Pick<OnlineOrgDeps, "remote" | "local" | "queryClient">,
	{ mergeId, version }: { mergeId: string; version?: number }
) {
	const targetVersion =
		version ?? (await local.getDesktopOrganization()).version;
	try {
		const updated = await remote.undoTaskMerge(mergeId, targetVersion);
		await local.setDesktopOrganization(updated);
		queryClient.setQueryData(queryKeys.organization, updated);
		await invalidateHabitData(queryClient);
		return updated;
	} catch (error) {
		const err = toDataError(error);
		if (
			err.kind === "conflict" ||
			err.kind === "not_found" ||
			err.kind === "offline"
		) {
			const latest = await remote.getDesktopOrganization().catch(() => null);
			if (latest) {
				await local.setDesktopOrganization(latest);
				queryClient.setQueryData(queryKeys.organization, latest);
				await invalidateHabitData(queryClient);
				if (!latest.merges.some((merge) => merge.id === mergeId)) {
					return latest;
				}
			}
		}
		throw err;
	}
}

export async function reuseArchivedTaskAction(
	{ remote, local, sync, queryClient }: OnlineOrgDeps,
	body: ReuseArchivedTaskRequest
) {
	await ensureParticipantsSynced(local, sync, new Set([body.source_id]), {
		failed:
			"Resolva as falhas de sincronização desta tarefa antes de agendar nova data.",
		offline:
			"Sem conexão com o servidor. Sincronize antes de agendar nova data.",
		pending: "Ainda há alterações pendentes de sincronização para esta tarefa.",
	});
	try {
		const result = await remote.reuseArchivedTask(body);
		await sync.sync("manual");
		await invalidateHabitData(queryClient);
		return result;
	} catch (error) {
		const err = toDataError(error);
		if (err.kind === "offline") {
			const outcome = await sync.sync("manual");
			if (outcome === "synced") {
				const mirror = await local.readMirror("habits");
				if (mirror.habits.some((habit) => habit.id === body.id)) {
					await invalidateHabitData(queryClient);
					return { id: body.id };
				}
			}
		} else if (err.kind === "conflict") {
			await Promise.all([
				queryClient.invalidateQueries({ queryKey: queryKeys.archivedTasks }),
				queryClient.invalidateQueries({ queryKey: queryKeys.organization }),
			]);
		}
		throw err;
	}
}
