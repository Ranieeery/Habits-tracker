import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
	exportErrorMessage,
	exportSelection,
	initialExportForm,
	prepareExportFile,
	type ExportForm,
	type PreparedExport,
} from "@habits/core";
import { clearManagementViews } from "@/features/habits/use-management-view.ts";
import { fetchAccountExport, queryKeys, sessionQuery } from "@/lib/queries.ts";
import { isUnauthorized } from "@/lib/query-client.ts";
import { useServices } from "@/lib/services.ts";
import { useToday } from "@/lib/use-today.ts";

function download(file: PreparedExport) {
	const url = URL.createObjectURL(
		new Blob(file.chunks, { type: file.mime + ";charset=utf-8" })
	);
	const link = document.createElement("a");
	try {
		link.href = url;
		link.download = file.name;
		document.body.append(link);
		link.click();
	} finally {
		link.remove();
		// Give the browser a turn to take ownership of the download.
		window.setTimeout(() => URL.revokeObjectURL(url), 1000);
	}
}

export function useAccountExport(userId: string) {
	const { api, auth } = useServices();
	const client = useQueryClient();
	const navigate = useNavigate();
	const today = useToday();
	const [form, setForm] = useState(() => initialExportForm(today));
	const [ready, setReady] = useState<PreparedExport | null>(null);
	const [progress, setProgress] = useState("");
	const [error, setError] = useState("");
	const [started, setStarted] = useState(false);
	const active = useRef<AbortController | null>(null);
	const selection = exportSelection(form, today);

	useEffect(
		() => () => {
			active.current?.abort();
		},
		[]
	);
	function cancel() {
		active.current?.abort();
		active.current = null;
		setReady(null);
		setError("");
		setProgress("");
		setStarted(false);
	}
	function change(patch: Partial<ExportForm>) {
		cancel();
		setForm({ ...form, ...patch });
	}

	async function run() {
		if (active.current || !selection) return;
		const controller = new AbortController();
		active.current = controller;
		const { signal } = controller;
		const current = () =>
			client.getQueryData(sessionQuery(auth).queryKey)?.id === userId;
		function expire() {
			cancel();
			clearManagementViews();
			client.clear();
			client.setQueryData(queryKeys.session, null);
			void navigate({
				to: "/login",
				search: { redirect: "/settings" },
				replace: true,
			});
		}
		function blocked() {
			if (!client.isMutating()) return false;
			setReady(null);
			setError("Aguarde a sincronização das alterações e tente novamente.");
			return true;
		}
		setStarted(false);
		setError("");
		setProgress("Verificando sessão e sincronização…");
		try {
			if (blocked()) return;
			// Recheck the cookie even for a prepared download. Another tab may have switched accounts.
			const session = await auth.getSession();
			if (signal.aborted) return;
			if (session?.id !== userId || !current()) return expire();
			if (blocked()) return;
			if (ready) {
				try {
					download(ready);
					setReady(null);
					setStarted(true);
				} catch {
					setError(
						"Não foi possível iniciar o download. Verifique as permissões do navegador e tente novamente."
					);
				}
				return;
			}
			setProgress("Lendo dados…");
			const data = await fetchAccountExport(api, {
				userId,
				selection,
				signal,
				onProgress: ({ records }) =>
					setProgress("Lendo dados · " + records + " registros"),
			});
			if (signal.aborted) return;
			if (!current()) return expire();
			const file = await prepareExportFile(data, {
				signal,
				onProgress: (records) =>
					setProgress("Gerando arquivo · " + records + " registros"),
				yieldControl: () =>
					new Promise((resolve) => window.setTimeout(resolve, 0)),
			});
			if (signal.aborted) return;
			if (!current()) return expire();
			if (!blocked()) setReady(file);
		} catch (cause) {
			if (signal.aborted) return;
			if (isUnauthorized(cause)) return expire();
			setReady(null);
			setError(exportErrorMessage(cause));
		} finally {
			if (active.current === controller) {
				active.current = null;
				setProgress("");
			}
		}
	}
	return {
		today,
		form,
		selection,
		ready,
		progress,
		error,
		started,
		change,
		run,
		cancel,
	};
}
