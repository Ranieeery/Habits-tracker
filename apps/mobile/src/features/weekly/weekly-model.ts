import type { WeeklyRoutine } from "@habits/contracts";
import { weeklyValue, type WeeklySummary } from "@habits/core";
export { weeklyOrder, weeklyReorder } from "@habits/core";

export function weeklyDayLabel(
	r: WeeklyRoutine,
	d: WeeklySummary["days"][number],
	today: string,
	goal: WeeklyRoutine["history"][number]["goal"]
) {
	return [
		d.date === today ? "Hoje" : "",
		d.date > today ? "Futuro" : "",
		!d.active
			? d.date < r.start_date ||
				(r.lifecycle.end_date && d.date > r.lifecycle.end_date)
				? "Fora da vigência"
				: "Pausa"
			: "",
		d.total
			? weeklyValue(d.total, goal)
			: d.date <= today
				? "Sem registro"
				: "",
	]
		.filter(Boolean)
		.join(" · ");
}
