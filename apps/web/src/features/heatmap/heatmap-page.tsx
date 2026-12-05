import type { CalendarDate, SummaryDay } from "@habits/contracts";
import {
	addDays,
	firstDayOfYear,
	buildYearGrid,
	clampYear,
	heatmapYearRange,
	overviewNeedsPreviousYear,
	overviewStats,
	isPreviewDate,
	PREVIEW_DAYS,
} from "@habits/core";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { DayView } from "@/features/day/day-view.tsx";
import { FutureDayView } from "@/features/day/future-day-view.tsx";
import { formatLongDate } from "@/lib/format.ts";
import { habitsQuery, organizationQuery, summaryQuery } from "@/lib/queries.ts";
import { useServices } from "@/lib/services.ts";
import { useToday } from "@/lib/use-today.ts";
import { HabitFilter } from "./habit-filter.tsx";
import { HeatmapGrid } from "./heatmap-grid.tsx";
import { HeatmapLegend } from "./heatmap-legend.tsx";
import {
	HeatmapEmpty,
	HeatmapError,
	HeatmapSkeleton,
} from "./heatmap-states.tsx";
import { OverviewStrip } from "./overview-strip.tsx";

/**
 * The home screen: the year heatmap (the hero), the overview numbers above
 * it and today's habits beside it (below on narrow screens).
 */
export function HeatmapPage() {
	const { api } = useServices();
	const today = useToday();
	const habits = useQuery(habitsQuery(api));
	const organization = useQuery(organizationQuery(api));
	const starts = (organization.data?.merges ?? [])
		.filter((m) => habits.data?.some((h) => h.id === m.primaryId))
		.map((m) => ({ start_date: m.startDate, deleted_at: null }));
	const range = heatmapYearRange([...(habits.data ?? []), ...starts], today);
	// null: the current year, which follows "today" across New Year.
	const [chosen, setChosen] = useState<number | null>(null);
	const [selected, setSelected] = useState<CalendarDate | null>(null);
	const [selectedIds, setIds] = useState<string[]>([]);
	const [firstHabit, setFirstHabit] = useState<string>();
	const panel = useRef<HTMLDivElement>(null);
	const returnFocus = useRef(false);
	const date = selected ?? today;
	useLayoutEffect(() => {
		if (!returnFocus.current || selected !== null) return;
		returnFocus.current = false;
		panel.current?.focus({ preventScroll: true });
	}, [selected]);
	const ids = selectedIds.filter((id) => habits.data?.some((h) => h.id === id));
	const scope = ids.join(",");
	const earliest = firstDayOfYear(range.first);
	const latest = addDays(today, PREVIEW_DAYS);
	const year = chosen === null ? range.last : clampYear(chosen, range);
	const goTo = (next: number) => setChosen(next >= range.last ? null : next);
	const stepDay = (offset: number) => {
		const next = addDays(date, offset);
		goTo(Number(next.slice(0, 4)));
		setFirstHabit(undefined);
		setSelected(next === today ? null : next);
	};
	const scopedSummary = (targetYear: number) => ({
		...summaryQuery(api, targetYear, scope),
		placeholderData: (
			previous: SummaryDay[] | undefined,
			query?: { queryKey: readonly unknown[] }
		) => (query?.queryKey[1] === targetYear ? previous : undefined),
	});
	const summary = useQuery(scopedSummary(year));

	// The overview is about today: today's year always, and last year too
	// when this week or the current streak reaches into it (same queries
	// the year arrows use, so nothing is fetched twice).
	const current = useQuery(scopedSummary(range.last));
	const needsPrevious =
		current.data !== undefined &&
		overviewNeedsPreviousYear(current.data, today);
	const previous = useQuery({
		...scopedSummary(range.last - 1),
		enabled: needsPrevious,
	});

	const grid = useMemo(
		// The current year also shows the next PREVIEW_DAYS (2.14.0): read-only
		// cells without counts; core ignores it for other years.
		() =>
			buildYearGrid({
				year,
				today,
				summary: summary.data,
				previewDays: PREVIEW_DAYS,
			}),
		[year, today, summary.data]
	);
	const stats = useMemo(() => {
		if (!current.data || !summary.data) return null;
		if (needsPrevious && previous.isPending) return null;
		return overviewStats({
			days: [...(previous.data ?? []), ...current.data, ...summary.data],
			today,
			year,
		});
	}, [
		current.data,
		summary.data,
		needsPrevious,
		previous.isPending,
		previous.data,
		today,
		year,
	]);

	const backToToday = date !== today && (
		<Button
			type="button"
			variant="link"
			className="self-start border-0 px-0 shadow-none focus-visible:outline-none focus-visible:underline"
			onClick={() => {
				returnFocus.current = true;
				setChosen(null);
				setSelected(null);
			}}
		>
			Voltar para hoje
		</Button>
	);
	const noHabits = habits.data?.length === 0;

	return (
		<section aria-labelledby="heatmap-title" className="flex flex-col gap-8">
			<header className="flex flex-wrap items-end justify-between gap-x-12 gap-y-6">
				<div className="-ml-3 flex flex-wrap items-center gap-1">
					<div className="flex items-center gap-1">
						<Button
							variant="ghost"
							size="icon"
							aria-label="Ano anterior"
							disabled={year <= range.first}
							onClick={() => goTo(year - 1)}
						>
							<ChevronLeftIcon aria-hidden="true" />
						</Button>
						<h1
							id="heatmap-title"
							aria-live="polite"
							className="font-display text-5xl font-bold tracking-tight tabular-nums"
						>
							{year}
						</h1>
						<Button
							variant="ghost"
							size="icon"
							aria-label="Próximo ano"
							disabled={year >= range.last}
							onClick={() => goTo(year + 1)}
						>
							<ChevronRightIcon aria-hidden="true" />
						</Button>
					</div>
					{habits.data && !noHabits && (
						<HabitFilter habits={habits.data} ids={ids} onChange={setIds} />
					)}
				</div>
				{!noHabits && <OverviewStrip stats={stats} year={year} />}
			</header>

			{/* minmax(0, …) on phones too: a long description line in the panel
			    (truncated) must not widen the column past the screen. */}
			<div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
				<div
					aria-busy={summary.isPlaceholderData}
					className="flex min-w-0 flex-col gap-3"
				>
					{summary.isPending ? (
						<HeatmapSkeleton />
					) : summary.isError && !summary.data ? (
						<HeatmapError
							error={summary.error}
							onRetry={() => summary.refetch()}
						/>
					) : noHabits ? (
						<HeatmapEmpty />
					) : (
						<>
							<HeatmapGrid
								key={year}
								grid={grid}
								selectedDate={date}
								onSelect={(nextDate) => {
									if (nextDate !== today) setFirstHabit(undefined);
									setSelected(nextDate === today ? null : nextDate);
								}}
							/>
							<div className="flex flex-wrap items-center justify-between gap-3">
								<p className="text-sm text-night-muted">
									Cada quadrado é um dia. Toque ou clique para ver os hábitos.
								</p>
								<HeatmapLegend />
							</div>
						</>
					)}
				</div>
				<div
					ref={panel}
					tabIndex={-1}
					role="group"
					aria-label="Dia selecionado"
					className="flex min-w-0 flex-col gap-2 rounded-xl"
				>
					<p className="sr-only" role="status">
						{date === today
							? "Hoje"
							: `Dia selecionado: ${formatLongDate(date)}`}
					</p>

					<div className="relative">
						<div className="absolute top-3 right-3 flex">
							<Button
								variant="ghost"
								size="icon"
								aria-label="Dia anterior"
								disabled={date <= earliest}
								onClick={() => stepDay(-1)}
							>
								<ChevronLeftIcon aria-hidden="true" />
							</Button>
							<Button
								variant="ghost"
								size="icon"
								aria-label="Próximo dia"
								disabled={date >= latest}
								onClick={() => stepDay(1)}
							>
								<ChevronRightIcon aria-hidden="true" />
							</Button>
						</div>
						{isPreviewDate(date, today) ? (
							<FutureDayView
								key={date}
								date={date}
								panel
								backToToday={backToToday}
								highlightedHabits={ids}
							/>
						) : (
							<DayView
								key={date}
								date={date}
								today={today}
								actions
								panel
								backToToday={backToToday}
								highlightedHabits={ids}
								firstHabit={firstHabit}
								onFirstCreated={setFirstHabit}
							/>
						)}
					</div>
				</div>
			</div>
		</section>
	);
}
