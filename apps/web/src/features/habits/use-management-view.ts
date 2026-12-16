import { useEffect, useLayoutEffect, useState } from "react";
import {
	historyStatuses,
	type ManagementStatus,
	type ManagementItem,
} from "@habits/core";

interface View {
	historyOpen: boolean;
	archived: boolean;
	search: string;
	kind: ManagementItem["kind"];
	status: ManagementStatus | null;
}
const empty: View = {
	historyOpen: false,
	archived: false,
	search: "",
	kind: null,
	status: null,
};

// Keep search text out of URLs and localStorage. A tab can switch accounts.
function read(key: string): View {
	try {
		const saved = JSON.parse(
			sessionStorage.getItem(key) ?? "null"
		) as Partial<View> | null;
		if (!saved) return empty;
		return {
			historyOpen: saved.historyOpen === true,
			archived: saved.archived === true,
			search: typeof saved.search === "string" ? saved.search : "",
			kind:
				saved.kind === "task" || saved.kind === "routine" ? saved.kind : null,
			status: historyStatuses.find((status) => status === saved.status) ?? null,
		};
	} catch {
		return empty;
	}
}
function save(key: string, value: string) {
	try {
		sessionStorage.setItem(key, value);
	} catch {
		/* Storage is optional. */
	}
}
export function useManagementView(userId: string) {
	const key = "habits:view:" + userId;
	const [view, setView] = useState(() => read(key));
	useEffect(() => save(key, JSON.stringify(view)), [key, view]);
	return {
		view,
		update: (patch: Partial<View>) =>
			setView((current) => ({ ...current, ...patch })),
		scrollKey: key + (view.historyOpen ? ":history" : ":active"),
	};
}

// Router restoration may run before the list or archive placements arrive.
export function useListPosition(key: string, ready: boolean) {
	useLayoutEffect(() => {
		if (!ready) return;
		let y = 0;
		try {
			y = Number(sessionStorage.getItem(key));
		} catch {
			return;
		}
		const remember = () => save(key, String(window.scrollY));
		const frame = requestAnimationFrame(() => {
			if (Number.isFinite(y) && y > 0)
				window.scrollTo({ top: y, behavior: "instant" });
			window.addEventListener("scroll", remember, { passive: true });
		});
		return () => {
			cancelAnimationFrame(frame);
			window.removeEventListener("scroll", remember);
		};
	}, [key, ready]);
}
export function clearManagementViews() {
	try {
		for (let i = sessionStorage.length - 1; i >= 0; i--) {
			const key = sessionStorage.key(i);
			if (key?.startsWith("habits:view:")) sessionStorage.removeItem(key);
		}
	} catch {
		/* Storage is optional. */
	}
}
