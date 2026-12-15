import { addDays, completionRatio, startOfWeek } from "@habits/core";
import { type ComponentProps, useId } from "react";
import { formatLongDate, formatPercent, weekdayName } from "@/lib/format.ts";
import { cn } from "@/lib/utils.ts";
import type { WeekStrip } from "./week-strip.tsx";

/** The same calendar week and filtered summaries as the overview above the map. */
export function CurrentWeek({
	today,
	selected,
	earliest,
	current,
	previous,
	onSelect,
}: ComponentProps<typeof WeekStrip>) {
	const title = useId();
	const start = startOfWeek(today);
	return (
		<div role="group" aria-labelledby={title} className="flex flex-col gap-3">
			<h2 id={title} className="font-display text-xl font-bold">
				Nesta semana
			</h2>
			<div className="grid grid-cols-7 gap-1 xl:gap-2">
				{Array.from({ length: 7 }, (_, index) => {
					const date = addDays(start, index);
					const future = date > today;
					const active = date === selected;
					const summaries =
						date.slice(0, 4) === today.slice(0, 4) ? current : previous;
					const day = summaries?.find((item) => item.date === date);
					const percent =
						!future && day?.possible
							? formatPercent(completionRatio(day.completed, day.possible))
							: null;
					const status = future
						? "prévia"
						: !summaries
							? "progresso indisponível"
							: day && percent
								? `${day.completed} de ${day.possible} hábitos concluídos (${percent})`
								: "nenhum hábito previsto";
					return (
						<button
							key={date}
							type="button"
							aria-current={date === today ? "date" : undefined}
							aria-pressed={active}
							aria-label={`${formatLongDate(date)}${date === today ? " (hoje)" : ""}, ${status}`}
							disabled={date < earliest}
							onClick={() => onSelect(date)}
							className={cn(
								"flex min-h-touch flex-col items-center gap-1 rounded-lg border-2 px-2 py-2 tabular-nums disabled:opacity-50 xl:px-3",
								active
									? "border-night-accent bg-night-accent/10"
									: "border-transparent hover:bg-night-surface-raised"
							)}
						>
							<span
								className={cn(
									"text-sm font-medium first-letter:uppercase",
									date === today
										? "text-night-accent-text underline underline-offset-2"
										: "text-night-muted"
								)}
							>
								{weekdayName(index).slice(0, 3)} {Number(date.slice(-2))}
							</span>
							<span
								className={cn(
									"font-display text-xl font-bold",
									!percent && "text-night-subtle"
								)}
							>
								{percent ?? "—"}
							</span>
							<span
								aria-hidden="true"
								className={cn(
									"mt-1 h-1 w-full rounded-full bg-night-border",
									future &&
										"border-t border-dashed border-night-subtle bg-transparent"
								)}
							>
								{percent && (
									<span
										className="block h-full rounded-full bg-night-accent"
										style={{ width: percent }}
									/>
								)}
							</span>
						</button>
					);
				})}
			</div>
		</div>
	);
}
