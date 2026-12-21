import {
	exportSelection,
	initialExportForm,
	type ExportForm,
} from "@habits/core";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { SessionState } from "@/data/auth.ts";
import { createAccountExport } from "@/data/account-export.ts";
import { queryKeys } from "@/data/query-keys.ts";
import { useServices } from "@/data/services.ts";
import { useToday } from "@/data/today.ts";

export function useAccountExport() {
	const today = useToday();
	const services = useServices();
	const client = useQueryClient();
	const router = useRouter();
	const [form, setForm] = useState(() => initialExportForm(today));
	const [job] = useState(() =>
		createAccountExport({
			destination: services.exportDestination,
			currentUser: async () => {
				const id = await services.local.getMeta("user_id");
				const session = client.getQueryData<SessionState>(queryKeys.session);
				if (
					session?.status !== "signed_in" ||
					(session.user && session.user.id !== id)
				)
					return null;
				return id;
			},
			sync: () => services.sync.sync("manual"),
			counts: async () => {
				const counts = await services.local.counts();
				return { ...counts, pending: counts.pending + client.isMutating() };
			},
			read: services.remote.readExport,
			expire: services.expireSession,
		})
	);
	useEffect(() => {
		services.exportCancellations.add(job.cancel);
		return () => {
			services.exportCancellations.delete(job.cancel);
			job.cancel();
		};
	}, [job, services]);
	const state = useSyncExternalStore(job.subscribe, job.getState);
	return {
		...state,
		today,
		form,
		change: (patch: Partial<ExportForm>) => {
			job.cancel();
			setForm((prev) => ({ ...prev, ...patch }));
		},
		generate: () => {
			const selection = exportSelection(form, today);
			if (selection) void job.generate(selection);
		},
		cancel: job.cancel,
		save: job.save,
		review: () => router.push("/sync"),
	};
}
