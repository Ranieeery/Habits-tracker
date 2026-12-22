import type { IconName } from "@/ui/button.tsx";
import { managementLabels, type ManagementItem } from "@habits/core";
import { formatFullDate } from "@/lib/format.ts";

export function cardStatus(
	{ status, completedOn }: Pick<ManagementItem, "status" | "completedOn">,
	hasPeriod: boolean
) {
	if (hasPeriod && (status === "paused" || status === "ended")) return "";
	const label = managementLabels[status];
	if (!completedOn) return label;
	const date = formatFullDate(completedOn);
	if (status === "completed") return label + " em " + date;
	return label + " · Conclusão anterior em " + date;
}

export type CardActions = {
	evolution?: () => void;
	map?: () => void;
	occurrences?: { count: number; open: () => void };
	archive?: {
		archived: boolean;
		disabled: boolean;
		pending: boolean;
		move: () => void;
	};
};

type MenuItem = {
	label: string;
	icon: IconName;
	run: () => void;
	disabled?: boolean;
};
export function cardMenu(
	actions: CardActions,
	edit?: { label: string; run: () => void }
): MenuItem[] {
	const { map, occurrences, archive } = actions;
	const items: MenuItem[] = [];
	if (edit) items.push({ ...edit, icon: "pencil-outline" });
	if (map)
		items.push({ label: "Ver no mapa", icon: "view-grid-outline", run: map });
	if (occurrences)
		items.push({
			label: `Ocorrências vinculadas (${occurrences.count})`,
			icon: "history",
			run: occurrences.open,
		});
	if (archive)
		items.push({
			label: archive.archived ? "Voltar ao Geral" : "Mover para Arquivados",
			icon: archive.archived
				? "archive-arrow-up-outline"
				: "archive-arrow-down-outline",
			run: archive.move,
			disabled: archive.disabled,
		});
	return items;
}
