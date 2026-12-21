import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { invalidateHabitData } from "@/data/query-keys.ts";
import { observeNotifications } from "@/data/notification-revision.ts";
import { useServices } from "@/data/services.ts";
import type { ReminderPreview } from "@/data/local/store.ts";
import { useTodayState } from "@/features/today/today-state.tsx";
import { ConfirmDialog } from "@/ui/confirm-dialog.tsx";
import { useToast } from "@/ui/toast.tsx";
import {
	createReminderReview,
	type ReminderReview,
} from "./reminder-review.ts";

const UNDO_MS = 6000;
export function useReminderReview() {
	const services = useServices();
	const { resetAll } = useTodayState();
	const router = useRouter();
	const client = useQueryClient();
	const toast = useToast();
	const [review, setReview] = useState<ReminderReview | null>(null);
	const lifetime = useRef({ epoch: 0 });
	const openToday = useCallback(() => {
		resetAll();
		router.navigate("/");
	}, [resetAll, router]);

	useEffect(() => {
		const session = lifetime.current;
		const cancel = () => {
			session.epoch++;
			setReview(null);
		};
		const subscription = AppState.addEventListener("change", (state) => {
			if (state !== "active") cancel();
		});
		return () => {
			session.epoch++;
			subscription.remove();
		};
	}, []);

	useEffect(() => {
		if (!review) return;
		const close = () => setReview(null);
		if (!review.current()) {
			close();
			return;
		}
		const unsubscribe = observeNotifications(services.local, () => {
			if (!review.current()) close();
		});
		review.session.addEventListener("abort", close);
		const timeout = setTimeout(
			close,
			Math.max(0, review.preview.notice.expires_at - services.now())
		);
		return () => {
			clearTimeout(timeout);
			review.session.removeEventListener("abort", close);
			unsubscribe();
		};
	}, [review, services]);

	const start = useCallback(
		(preview?: ReminderPreview) => {
			if (AppState.currentState !== "active") return;
			openToday();
			const session = lifetime.current;
			const at = ++session.epoch;
			setReview(
				preview
					? createReminderReview(
							services,
							preview,
							() => session.epoch === at && AppState.currentState === "active"
						)
					: null
			);
		},
		[openToday, services]
	);

	function refresh(undoWindowMs = 0) {
		services.sync.notifyLocalWrite(undoWindowMs);
		void invalidateHabitData(client);
	}
	function failure() {
		toast("error", "Não foi possível salvar", "Confira a pendência em Hoje.", {
			action: { label: "Abrir Hoje", onPress: openToday },
		});
	}
	async function confirm(action: ReminderReview) {
		setReview(null);
		try {
			const undo = await action.confirm();
			if (!undo) {
				if (action.active())
					toast(
						"info",
						"Confira as pendências em Hoje",
						"O lembrete não está mais disponível."
					);
				return;
			}
			refresh(UNDO_MS);
			if (!action.active()) return;
			toast("success", "Concluído neste aparelho", "Sincronização pendente", {
				durationMs: UNDO_MS,
				action: {
					label: "Desfazer",
					onPress: () => {
						void undo()
							.then((changed) => {
								if (changed) refresh();
								if (!action.active()) return;
								if (changed)
									toast(
										"success",
										"Conclusão desfeita",
										"Sincronização pendente"
									);
								else {
									openToday();
									toast(
										"info",
										"Confira o registro em Hoje",
										"A conclusão pode ter mudado."
									);
								}
							})
							.catch(() => {
								if (action.active()) failure();
							});
					},
				},
			});
		} catch {
			if (action.active()) failure();
		}
	}
	const dialog = review ? (
		<ConfirmDialog
			visible
			title="Concluir em Hoje?"
			body={review.preview.name}
			cancelLabel="Cancelar"
			confirmLabel="Concluir"
			onCancel={() => setReview(null)}
			onConfirm={() => void confirm(review)}
		/>
	) : null;
	return { start, dialog };
}
