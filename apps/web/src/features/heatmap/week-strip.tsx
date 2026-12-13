import type { CalendarDate, SummaryDay } from "@habits/contracts";
import {
	addDays,
	completionRatio,
	heatmapLevel,
	weekdayOf,
} from "@habits/core";
import { useLayoutEffect, useRef } from "react";
import { formatLongDate, weekdayInitial } from "@/lib/format.ts";
import { cn } from "@/lib/utils.ts";
import { LEVEL_CLASSES } from "./heatmap-utils.ts";

/** The same rolling seven days as Android. Keep the selected day in view
 * when seven touch targets no longer fit across the viewport. */
export function WeekStrip({
	today,
	selected,
	earliest,
	current,
	previous,
	onSelect,
}: {
	today: CalendarDate;
	selected: CalendarDate;
	earliest: CalendarDate;
	current?: readonly SummaryDay[];
	previous?: readonly SummaryDay[];
	onSelect: (date: CalendarDate) => void;
}) {
	const strip = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		const container = strip.current;
		const active =
			container?.querySelector<HTMLElement>('[aria-pressed="true"]') ??
			container?.lastElementChild;
		if (!container || !active) return;
		const reveal = () => {
			const { left, right } = active.getBoundingClientRect();
			const bounds = container.getBoundingClientRect();
			if (left < bounds.left) container.scrollLeft += left - bounds.left;
			if (right > bounds.right) container.scrollLeft += right - bounds.right;
		};
		reveal();
		const observer = new ResizeObserver(reveal);
		observer.observe(container);
		observer.observe(active);
		return () => observer.disconnect();
	}, [today, selected]);
	const summaries = new Map(
		[...(previous ?? []), ...(current ?? [])].map((day) => [day.date, day])
	);
	return (
		<div
			ref={strip}
			role="group"
			aria-label="Últimos 7 dias"
			className="flex gap-1 overflow-x-auto py-1"
		>
			{Array.from({ length: 7 }, (_, index) => {
				const date = addDays(today, index - 6);
				const active = date === selected;
				const available =
					date.slice(0, 4) === today.slice(0, 4) ? current : previous;
				const { possible, completed } = summaries.get(date) ?? {
					possible: 0,
					completed: 0,
				};
				const level = heatmapLevel(completionRatio(completed, possible));
				const status = !available
					? "progresso indisponível"
					: possible
						? `${completed} de ${possible} hábitos concluídos`
						: "nenhum hábito previsto";
				return (
					<button
						key={date}
						type="button"
						aria-pressed={active}
						aria-current={date === today ? "date" : undefined}
						aria-label={`${formatLongDate(date)}${date === today ? " (hoje)" : ""}, ${status}`}
						disabled={date < earliest}
						onClick={() => onSelect(date)}
						className={cn(
							"flex min-h-touch min-w-touch flex-1 flex-col items-center justify-center gap-0.5 rounded-lg border-2 py-1.5 -outline-offset-4 disabled:opacity-50",
							active
								? "border-night-accent bg-night-accent/10"
								: "border-transparent bg-night-surface hover:bg-night-surface-raised"
						)}
					>
						<span className="text-xs font-medium text-night-muted">
							{weekdayInitial(weekdayOf(date))}
						</span>
						<span
							className={cn(
								"font-display text-lg leading-tight font-bold tabular-nums",
								date === today &&
									"text-night-accent-text underline underline-offset-2"
							)}
						>
							{Number(date.slice(-2))}
						</span>
						<span
							aria-hidden="true"
							className={cn(
								"mt-1 size-3 rounded-sm",
								!available
									? "bg-night-border"
									: possible
										? LEVEL_CLASSES[level]
										: "border border-dashed border-night-subtle"
							)}
						/>
					</button>
				);
			})}
		</div>
	);
}
