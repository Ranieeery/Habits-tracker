import { createContext } from "react";

export type UpdateStatus =
	| "starting"
	| "unavailable"
	| "idle"
	| "checking"
	| "offline"
	| "failed"
	| "current"
	| "ready"
	| "applying"
	| "applyFailed";

export const AppUpdates = createContext<{
	status: UpdateStatus;
	check: () => void;
	apply: () => void;
} | null>(null);

// registration.update() resolves before a new worker finishes precaching.
// Never claim "up to date" if the installation is still running or failed.
export async function checkForUpdate(
	registration: Pick<
		ServiceWorkerRegistration,
		"waiting" | "installing" | "update"
	>
): Promise<"ready" | "current" | "offline" | "failed"> {
	if (registration.waiting) return "ready";
	if (!navigator.onLine) return "offline";
	try {
		if (!registration.installing) await registration.update();
		const worker = registration.installing;
		if (worker) {
			const installed = await new Promise<boolean>((resolve) => {
				const finish = (success: boolean) => {
					clearTimeout(timer);
					worker.removeEventListener("statechange", changed);
					resolve(success);
				};
				const changed = () => {
					if (worker.state === "redundant") finish(false);
					else if (worker.state !== "installing" && worker.state !== "parsed")
						finish(true);
				};
				const timer = setTimeout(() => finish(false), 60_000);
				worker.addEventListener("statechange", changed);
				changed();
			});
			if (!installed) return "failed";
		}
		return registration.waiting ? "ready" : "current";
	} catch {
		return navigator.onLine ? "failed" : "offline";
	}
}
