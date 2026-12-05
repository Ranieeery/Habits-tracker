import type { CalendarDate } from "@habits/contracts";
import { formatFullDate, formatLongDate } from "@/lib/format.ts";

export function PanelDate({
	date,
	today,
}: {
	date: CalendarDate;
	today: CalendarDate;
}) {
	const long = formatLongDate(date);
	const [weekday, calendarDay] = long.split(", ");
	const subtitle =
		date.slice(0, 4) === today.slice(0, 4) ? calendarDay : formatFullDate(date);
	return (
		<div className="flex flex-col gap-0.5">
			<h2
				id="day-title"
				className="min-h-9 pr-20 font-display text-xl font-bold first-letter:uppercase"
			>
				{date === today ? "Hoje" : weekday}
			</h2>
			<p className="text-sm text-night-muted first-letter:uppercase">
				{date === today ? long : subtitle}
			</p>
		</div>
	);
}
