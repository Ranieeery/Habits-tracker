import type { WeeklyMap } from "@habits/core";
import type { CalendarDate, Habit, SummaryDay } from "@habits/contracts";
import {
	addDays,
	completionRatio,
	heatmapLevel,
	heatmapState,
	isHeatmapPaused,
	weekdayOf,
} from "@habits/core";
import { useLayoutEffect, useRef } from "react";
import { formatLongDate, weekdayInitial } from "@/lib/format.ts";
import { cn } from "@/lib/utils.ts";
import {
	LEVEL_CLASSES,
	PAUSE_MARK,
	ZERO_MARK,
	PERFECT_MARK,
} from "./heatmap-utils.ts";

/** The same rolling seven days as Android. Keep the selected day in view
 * when seven touch targets no longer fit across the viewport. */
export function WeekStrip({
	weekly,
	today,
	selected,
	filteredHabit,
	earliest,
	current,
	previous,
	onSelect,
}: {
	weekly?: WeeklyMap;
	today: CalendarDate;
	selected: CalendarDate;
	filteredHabit?: Habit;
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
				const state = heatmapState({
					relation: date === today ? "today" : "past",
					possible,
					completed,
					paused: !!filteredHabit && isHeatmapPaused(filteredHabit, date),
				});
				const recorded = weekly?.values.get(date);
				const status = weekly?.routine
					? (recorded ?? "Sem registro")
					: !available
						? "progresso indisponível"
						: state === "paused"
							? "rotina pausada"
							: possible
								? `${completed} de ${possible} hábitos concluídos`
								: "nenhum hábito previsto";
				return (
					<button
						key={date}
						type="button"
						aria-pressed={active}
						aria-current={date === today ? "date" : undefined}
						aria-label={`${formatLongDate(date)}${date === today ? " (hoje)" : ""}, ${status}${!weekly?.routine && recorded ? ", " + recorded : ""}`}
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
								"mt-1 size-3 rounded-[3px]",
								weekly?.routine
									? LEVEL_CLASSES[recorded ? 3 : 0]
									: !available
										? "bg-night-border"
										: LEVEL_CLASSES[level],
								weekly?.routine &&
									recorded &&
									"border-b-2 border-night-foreground",
								!weekly?.routine &&
									!!available &&
									state === "paused" &&
									PAUSE_MARK,
								!weekly?.routine &&
									!!available &&
									state === "zero" &&
									ZERO_MARK,
								!weekly?.routine &&
									!!available &&
									state === "perfect" &&
									PERFECT_MARK
							)}
						/>
					</button>
				);
			})}
		</div>
	);
}
