import { isUnauthorized, DataError } from "./errors.ts";
import type { ExportOptions } from "@habits/api-client";
import type { ExportData, ExportSelection } from "@habits/contracts";
import {
	exportErrorMessage,
	prepareExportFile,
	type PreparedExport,
} from "@habits/core";

export interface ExportDestination {
	reserve(): string;
	save(
		name: string,
		mime: string,
		chunks: string[],
		ticket: string
	): Promise<boolean>;
	cancel(): void;
}
interface Dependencies {
	destination: ExportDestination | null;
	currentUser: () => Promise<string | null>;
	sync: () => Promise<string>;
	counts: () => Promise<{ pending: number; failed: number }>;
	read: (options: ExportOptions) => Promise<ExportData>;
	expire: () => void;
}
type Stage =
	| "idle"
	| "syncing"
	| "reading"
	| "generating"
	| "ready"
	| "saving"
	| "saved"
	| "error"
	| "conflict"
	| "unsupported";
export type ExportState = {
	stage: Stage;
	ready: PreparedExport | null;
	records: number;
	error: string | null;
};
export const idleExport: ExportState = {
	stage: "idle",
	ready: null,
	records: 0,
	error: null,
};

export function createAccountExport(deps: Dependencies) {
	const { destination } = deps;
	let active: AbortController | null = null;
	let owner: string | null = null;
	let state: ExportState = destination
		? idleExport
		: { ...idleExport, stage: "unsupported" };
	const listeners = new Set<() => void>();
	function update(next: ExportState) {
		state = next;
		for (const listener of listeners) listener();
	}
	function cancel() {
		if (!destination) return;
		active?.abort();
		active = null;
		owner = null;
		if (state.stage === "saving") destination.cancel();
		update(idleExport);
	}
	async function check(signal: AbortSignal) {
		const user = await deps.currentUser();
		if (signal.aborted) return false;
		if (!user || user !== owner) {
			cancel();
			return false;
		}
		const { pending, failed } = await deps.counts();
		if (signal.aborted) return false;
		if (failed || pending) {
			update({
				...idleExport,
				stage: failed ? "conflict" : "error",
				error: failed
					? "Revise as alterações com falha antes de exportar."
					: "Há alterações pendentes. Sincronize antes de exportar.",
			});
			return false;
		}
		return true;
	}
	async function generate(selection: ExportSelection) {
		if (active || !destination || state.ready) return;
		const task = (active = new AbortController());
		const { signal } = task;
		update({ ...idleExport, stage: "syncing" });
		try {
			const userId = await deps.currentUser();
			if (signal.aborted) return;
			if (!userId) throw new Error("Session unavailable");
			owner = userId;
			const outcome = await deps.sync();
			if (signal.aborted || !(await check(signal))) return;
			if (outcome !== "synced") {
				update({
					...idleExport,
					stage: "error",
					error:
						outcome === "offline"
							? "Sem conexão. Conecte-se à internet para exportar."
							: "Não foi possível sincronizar a conta.",
				});
				return;
			}
			const progress = (records: number) => {
				if (!signal.aborted) update({ ...state, records });
			};
			update({ ...idleExport, stage: "reading" });
			const data = await deps.read({
				selection,
				userId,
				signal,
				onProgress: (p) => progress(p.records),
			});
			if (signal.aborted) return;
			update({ ...idleExport, stage: "generating" });
			const ready = await prepareExportFile(data, {
				signal,
				onProgress: progress,
				yieldControl: () => new Promise((resolve) => setTimeout(resolve, 0)),
			});
			if (await check(signal)) update({ ...idleExport, stage: "ready", ready });
		} catch (error) {
			if (signal.aborted) return;
			update({
				...idleExport,
				stage: "error",
				error: exportErrorMessage(
					error instanceof DataError ? (error.cause ?? error) : error
				),
			});
			if (isUnauthorized(error)) {
				cancel();
				deps.expire();
			}
		} finally {
			if (active === task) active = null;
		}
	}
	async function save() {
		const file = state.ready;
		if (active || !destination || !file) return;
		const task = (active = new AbortController());
		update({ ...state, stage: "saving", error: null });
		try {
			if (!(await check(task.signal))) return;
			const saved = await destination.save(
				file.name,
				file.mime,
				file.chunks,
				destination.reserve()
			);
			if (!task.signal.aborted)
				update(
					saved
						? { ...idleExport, stage: "saved" }
						: { ...state, stage: "ready" }
				);
		} catch {
			if (!task.signal.aborted)
				update({
					...state,
					stage: "ready",
					error:
						"Não foi possível salvar. Confira o espaço disponível e se ficou um arquivo incompleto. Tente outro destino.",
				});
		} finally {
			if (active === task) active = null;
		}
	}
	return {
		cancel,
		generate,
		save,
		getState: () => state,
		subscribe: (listener: () => void) => {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
	};
}
