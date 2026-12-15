import {
	type ReactNode,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import { toast } from "sonner";
import { useRegisterSW } from "virtual:pwa-register/react";
import {
	AppUpdates,
	checkForUpdate,
	type UpdateStatus,
} from "@/lib/app-updates.ts";

const CHECK_EVERY_MS = 60 * 60_000;

/** One service worker registration for the settings page and the update toast. */
export function UpdatePrompt({ children }: { children: ReactNode }) {
	const [registration, setRegistration] = useState<ServiceWorkerRegistration>();
	const [status, setStatus] = useState<UpdateStatus>(
		import.meta.env.PROD && "serviceWorker" in navigator
			? "starting"
			: "unavailable"
	);
	const applying = useRef(false);
	const { updateServiceWorker } = useRegisterSW({
		onRegisteredSW(_url, worker) {
			if (!worker) {
				setStatus("unavailable");
				return;
			}
			setRegistration(worker);
			setStatus((previous) =>
				worker.waiting || previous === "ready" ? "ready" : "idle"
			);
		},
		onRegisterError() {
			setStatus("unavailable");
		},
		onNeedRefresh() {
			if (!applying.current) setStatus("ready");
		},
		// Another tab may have activated the worker. Leave unsaved edits intact.
		onNeedReload() {
			if (!applying.current) setStatus("ready");
		},
	});

	useEffect(() => {
		if (!registration) return;
		const check = () => {
			if (
				!registration.installing &&
				!registration.waiting &&
				navigator.onLine
			) {
				void registration.update().catch(() => {
					setStatus((previous) => (previous === "current" ? "idle" : previous));
				});
			}
		};
		const onVisible = () => {
			if (document.visibilityState === "visible") check();
		};
		const interval = setInterval(check, CHECK_EVERY_MS);
		document.addEventListener("visibilitychange", onVisible);
		return () => {
			clearInterval(interval);
			document.removeEventListener("visibilitychange", onVisible);
		};
	}, [registration]);

	const check = async () => {
		if (!registration || status === "checking") return;
		setStatus("checking");
		const result = await checkForUpdate(registration);
		setStatus((previous) => (previous === "checking" ? result : previous));
	};

	const apply = useCallback(() => {
		if (!registration || applying.current) return;
		if (!registration.waiting) {
			// Already activated by another tab.
			window.location.reload();
			return;
		}
		applying.current = true;
		setStatus("applying");
		const reload = () => window.location.reload();
		const fail = () => {
			clearTimeout(timeout);
			navigator.serviceWorker.removeEventListener("controllerchange", reload);
			applying.current = false;
			setStatus("applyFailed");
		};
		const timeout = setTimeout(fail, 15_000);
		navigator.serviceWorker.addEventListener("controllerchange", reload, {
			once: true,
		});
		void updateServiceWorker(true).catch(fail);
	}, [registration, updateServiceWorker]);

	useEffect(() => {
		if (!registration || status !== "ready") return;
		const id = toast("Nova versão disponível", {
			description: "Atualize para usar a versão mais recente.",
			duration: Number.POSITIVE_INFINITY,
			action: { label: "Atualizar", onClick: apply },
		});
		return () => {
			toast.dismiss(id);
		};
	}, [registration, status, apply]);

	return <AppUpdates value={{ status, check, apply }}>{children}</AppUpdates>;
}
