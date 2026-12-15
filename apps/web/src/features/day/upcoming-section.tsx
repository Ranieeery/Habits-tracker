import type { CalendarDate } from "@habits/contracts";
import {
	addDays,
	formatDayMonth,
	formatRelativeDate,
	UPCOMING_DAYS,
	upcoming,
} from "@habits/core";
import { useQuery } from "@tanstack/react-query";
import {
	DateChip,
	ScheduleStrip,
} from "@/features/habits/schedule-summary.tsx";
import { habitsQuery } from "@/lib/queries.ts";
import { useServices } from "@/lib/services.ts";
import { useScheduleOptions } from "@/lib/use-schedule-options.ts";

// Keep the date and name in one utterance in both layouts.
function UpcomingTitle({
	date,
	today,
	name,
}: {
	date: CalendarDate;
	today: CalendarDate;
	name: string;
}) {
	return (
		<span data-title="" className="font-semibold wrap-anywhere">
			<span className="sr-only">{formatRelativeDate(date, today)}: </span>
			{name}
		</span>
	);
}

/**
 * "Próximos" on today's view (read-only): the coming dates of habits that do
 * not repeat by weekday, from the habits already loaded (core's `upcoming`:
 * by date, then in the user's order). One row per occurrence on desktop, a card
 * with a date chip inside the compact day panel. Hidden when there is nothing in the next UPCOMING_DAYS days.
 */
export function UpcomingSection({
	today,
	wide = false,
}: {
	today: CalendarDate;
	wide?: boolean;
}) {
	const { api } = useServices();
	const { options } = useScheduleOptions();
	const habits = useQuery(habitsQuery(api));
	if (!habits.data) return null;
	// 2.16.0: a postponed occurrence shows on its new date.
	const items = upcoming(habits.data, today, options);
	if (items.length === 0) return null;
	if (wide) {
		const tomorrow = addDays(today, 1);
		return (
			<section
				aria-labelledby="upcoming-title"
				className="border-t border-night-border pt-5"
			>
				<div className="flex flex-wrap items-baseline justify-between gap-2">
					<h2 id="upcoming-title" className="font-display text-xl font-bold">
						Próximos
					</h2>
					<p className="text-sm text-night-muted">
						{UPCOMING_DAYS} dias a partir de amanhã
					</p>
				</div>
				<ul className="mt-2 divide-y divide-night-border">
					{items.map(({ date, habit }) => (
						<li
							key={habit.id + ":" + date}
							className="grid grid-cols-[8rem_minmax(0,1fr)_minmax(0,35%)] items-center gap-4 py-3"
						>
							<time
								aria-hidden="true"
								dateTime={date}
								className="text-sm font-medium text-night-accent-text tabular-nums first-letter:uppercase"
							>
								{formatRelativeDate(date, today)}
								{date === tomorrow && ", " + formatDayMonth(date, today)}
							</time>
							<UpcomingTitle date={date} today={today} name={habit.name} />
							{habit.schedule.type === "once" ? (
								<span className="text-sm text-night-muted">Data única</span>
							) : (
								<ScheduleStrip habit={habit} today={today} muted={false} />
							)}
						</li>
					))}
				</ul>
			</section>
		);
	}

	return (
		<section aria-labelledby="upcoming-title" className="flex flex-col gap-3">
			<div className="flex flex-col gap-0.5">
				<h2 id="upcoming-title" className="font-display text-xl font-bold">
					Próximos
				</h2>
				<p className="text-xs text-night-subtle">
					Nos próximos {UPCOMING_DAYS} dias.
				</p>
			</div>
			<ul className="flex flex-col gap-2">
				{items.map(({ date, habit }) => (
					<li
						key={`${habit.id}:${date}`}
						className="flex items-center gap-3 rounded-xl border border-night-border bg-night-surface p-2 pr-4"
					>
						<DateChip date={date} today={today} />
						<div className="flex min-w-0 flex-1 flex-col gap-1">
							<UpcomingTitle date={date} today={today} name={habit.name} />
							<ScheduleStrip habit={habit} today={today} muted={false} />
						</div>
					</li>
				))}
			</ul>
		</section>
	);
}
