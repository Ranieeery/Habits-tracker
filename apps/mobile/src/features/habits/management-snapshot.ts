import type { HistoryFilters } from "./management-history.tsx";

type Snapshot = {
	historyOpen: boolean;
	archived: boolean;
	filters: HistoryFilters;
	offset: number;
	expanded: boolean;
};
export function createManagementMemory() {
	let saved: Snapshot | undefined;
	return {
		read: () => saved,
		save: (snapshot: Snapshot) => {
			saved = snapshot;
		},
	};
}
