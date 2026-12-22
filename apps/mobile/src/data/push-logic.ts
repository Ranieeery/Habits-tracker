// Pure push helpers (no native imports), tested with Vitest.

/** What the settings screen shows about this device. */
export type PushPermission =
	| "granted"
	/** Never asked, or can still be asked. */
	| "undetermined"
	/** Refused and Android will not ask again: only system settings help. */
	| "denied"
	/** No push here (emulator without Play services, missing Firebase setup). */
	| "unavailable";

export function permissionFrom(status: {
	granted: boolean;
	canAskAgain: boolean;
	status: string;
}): PushPermission {
	if (status.granted || status.status === "granted") return "granted";
	if (status.status === "denied" && !status.canAskAgain) return "denied";
	return "undetermined";
}

/** Today: the first tab since 2.6.0. */
export const TODAY_PATH = "/";
/** What the API (and apps before 2.6.0) send for "today". */
const LEGACY_TODAY_PATH = "/day/hoje";

/** The app route a notification opens: its own path, or today. */
export function notificationPath(data: unknown): string {
	if (typeof data === "object" && data !== null && "notice" in data)
		return TODAY_PATH;
	const url =
		typeof data === "object" && data !== null && "url" in data
			? (data as { url: unknown }).url
			: undefined;
	if (typeof url !== "string" || !/^\/(?![/\\])/.test(url)) return TODAY_PATH;
	return url === LEGACY_TODAY_PATH ? TODAY_PATH : url;
}

/** The Hoje tab remembers the selected day across navigations. A reminder
 * must also release a past selection, even when Hoje is already mounted. */
export function notificationDestination(
	data: unknown,
	actions: { today: () => void; history: () => void }
) {
	const path = notificationPath(data);
	if (path === "/history" || path.startsWith("/history?")) {
		actions.history();
		return TODAY_PATH;
	}
	if (path === TODAY_PATH) actions.today();
	return path;
}
