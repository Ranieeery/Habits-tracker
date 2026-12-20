import { EvolutionTrigger } from "../insights/evolution-trigger.tsx";
import { useWeeklyRange } from "../weekly/use-weekly.ts";
import { weeklyMap, weeklyMapGrid, weeklyMapCaption } from "@habits/core";
import type { CalendarDate, SummaryDay } from "@habits/contracts";
import {
	addDays,
	firstDayOfYear,
	buildYearGrid,
	filteredHeatmapRoutine,
	heatmapPeriod,
	heatmapSummary,
	type HeatmapPeriod,
	heatmapYearRange,
	overviewNeedsPreviousYear,
	overviewStats,
	isPreviewDate,
	PREVIEW_DAYS,
} from "@habits/core";
import { useQuery } from "@tanstack/react-query";
import {
	CalendarDaysIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	ChevronDownIcon,
	ChevronUpIcon,
} from "lucide-react";
import {
	lazy,
	Suspense,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { Button } from "@/components/ui/button.tsx";
import {
	Dialog,
	DialogContent,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog.tsx";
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
import { UpcomingSection } from "@/features/day/upcoming-section.tsx";
import { CurrentWeek } from "./current-week.tsx";
import { WeekStrip } from "./week-strip.tsx";

const AnnualComparison = lazy(() => import("./annual-comparison.tsx"));

// Mirror the lg breakpoint without mounting a hidden, focusable year grid.
const compactQuery = "(width < 64rem)";
function subscribeLayout(onChange: () => void) {
	const media = window.matchMedia(compactQuery);
	media.addEventListener("change", onChange);
	return () => media.removeEventListener("change", onChange);
}
const compactLayout = () => window.matchMedia(compactQuery).matches;

/**
 * The home screen: the year heatmap (the hero), the overview numbers above
 * it and today's habits beside it (below on narrow screens).
 */
export function HeatmapPage() {
	const { api } = useServices();
	const today = useToday();
	const compact = useSyncExternalStore(subscribeLayout, compactLayout);
	const [expanded, setExpanded] = useState(!compact);
	const showYear = !compact || expanded;
	const YearTitle = compact ? "h2" : "h1";
	const habits = useQuery(habitsQuery(api));
	const weekly = useWeeklyRange("1900-01-07", "9999-12-25").data;
	const options = useMemo(
		() => [...(habits.data ?? []), ...(weekly?.routines ?? [])],
		[habits.data, weekly]
	);
	const organization = useQuery(organizationQuery(api));
	const range = useMemo(() => {
		const starts = (organization.data?.merges ?? [])
			.filter((m) => habits.data?.some((h) => h.id === m.primaryId))
			.map((m) => ({ start_date: m.startDate, deleted_at: null }));
		return heatmapYearRange([...options, ...starts], today);
	}, [habits.data, organization.data, today, options]);
	// An unset anchor follows today across period boundaries.
	const [chosen, setChosen] = useState<CalendarDate | null>(null);
	const [period, setPeriod] = useState<HeatmapPeriod>("year");
	const [recenter, setRecenter] = useState(0);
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
	const map = useMemo(
		() => weeklyMap(weekly, selectedIds),
		[weekly, selectedIds]
	);
	const scope = ids.join(",");
	const earliest = firstDayOfYear(range.first);
	const latest = addDays(today, PREVIEW_DAYS);
	const interval = useMemo(
		() => heatmapPeriod(period, chosen ?? today, today, range),
		[period, chosen, today, range]
	);
	const { year } = interval;
	const unit = { year: "Ano", quarter: "Trimestre", month: "Mês" }[period];
	const selectDate = (next: CalendarDate) => {
		setChosen(next >= today ? null : next);
		setFirstHabit(undefined);
		setSelected(next === today ? null : next);
	};
	const stepDay = (offset: number) => selectDate(addDays(date, offset));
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
		enabled:
			needsPrevious ||
			(compact && addDays(today, -6) < firstDayOfYear(range.last)),
	});

	const filteredHabit = summary.isPlaceholderData
		? undefined
		: filteredHeatmapRoutine(ids, habits.data, organization.data);
	const grid = useMemo(
		// The current year also shows the next PREVIEW_DAYS (2.14.0): read-only
		// cells without counts; core ignores it for other years.
		() =>
			weeklyMapGrid(
				buildYearGrid({
					year,
					today,
					summary: summary.data,
					interval,
					filteredHabit,
					previewDays: PREVIEW_DAYS,
				}),
				map
			),
		[year, today, summary.data, interval, filteredHabit, map]
	);
	const totals = useMemo(() => heatmapSummary(grid), [grid]);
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

	const showToday = () => {
		setChosen(null);
		setSelected(null);
		setRecenter((x) => x + 1);
	};
	const backToToday = date !== today && (
		<Button
			type="button"
			variant="link"
			className="self-start border-0 px-0 shadow-none focus-visible:underline"
			onClick={() => {
				returnFocus.current = true;
				showToday();
			}}
		>
			Voltar para hoje
		</Button>
	);
	const noHabits = !!habits.data && !options.length;
	const selectedHabit =
		selectedIds.length === 1
			? options.find((h) => h.id === selectedIds[0])
			: undefined;
	const filter = habits.data && !noHabits && (
		<>
			{selectedHabit && (
				<EvolutionTrigger
					id={selectedHabit.id}
					name={selectedHabit.name}
					period={{
						kind: period,
						from: interval.start,
						to: interval.end < today ? interval.end : today,
					}}
				/>
			)}
			<HabitFilter
				habits={options}
				ids={map.routine ? selectedIds : ids}
				onChange={setIds}
			/>
		</>
	);

	return (
		<section
			aria-labelledby="heatmap-title"
			className="flex flex-col gap-3 lg:gap-8"
		>
			{compact && (
				<header className="min-w-0">
					<h1 id="heatmap-title" className="sr-only">
						Hábitos por dia
					</h1>
					{!noHabits && (
						<>
							<WeekStrip
								weekly={map}
								filteredHabit={
									current.isPlaceholderData || previous.isPlaceholderData
										? undefined
										: filteredHabit
								}
								today={today}
								selected={date}
								earliest={earliest}
								current={current.data}
								previous={previous.data}
								onSelect={selectDate}
							/>
							<div className="flex flex-wrap items-center justify-between">
								<Button
									variant="ghost"
									aria-expanded={expanded}
									onClick={() => setExpanded(!expanded)}
								>
									{expanded ? (
										<ChevronUpIcon aria-hidden="true" />
									) : (
										<ChevronDownIcon aria-hidden="true" />
									)}
									{expanded ? "Ocultar histórico" : "Exibir histórico"}
								</Button>
								{filter}
							</div>
						</>
					)}
				</header>
			)}

			<div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_clamp(22.5rem,29vw,25rem)] lg:items-start xl:gap-10">
				{showYear && (
					<div className="flex min-w-0 flex-col gap-6 lg:gap-7">
						<header className="flex flex-wrap items-end justify-between gap-x-5 gap-y-4 lg:items-center">
							<div className="-ml-3 flex flex-wrap items-center gap-1">
								<div className="flex items-center gap-1">
									<Button
										variant="ghost"
										size="icon"
										aria-label={unit + " anterior"}
										disabled={!interval.previous}
										onClick={() => setChosen(interval.previous)}
									>
										<ChevronLeftIcon aria-hidden="true" />
									</Button>
									<YearTitle
										id={compact ? undefined : "heatmap-title"}
										aria-live="polite"
										className={
											period === "year"
												? "font-display text-4xl font-bold tracking-tight tabular-nums"
												: "font-display text-xl font-bold tracking-tight tabular-nums sm:text-2xl"
										}
									>
										{interval.label}
									</YearTitle>
									<Button
										variant="ghost"
										size="icon"
										aria-label={"Próximo " + unit.toLowerCase()}
										disabled={!interval.next}
										onClick={() => setChosen(interval.next)}
									>
										<ChevronRightIcon aria-hidden="true" />
									</Button>
								</div>
								{!compact && filter}
							</div>
							{!noHabits && !map.routine && (
								<OverviewStrip stats={stats} year={year} />
							)}
						</header>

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
									<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
										<div
											role="group"
											aria-label="Período do mapa"
											className="flex items-center gap-1"
										>
											{(["year", "quarter", "month"] as const).map((value) => (
												<Button
													key={value}
													variant="ghost"
													className="px-2 aria-pressed:bg-night-surface-raised aria-pressed:text-night-accent-text aria-pressed:underline underline-offset-4"
													aria-pressed={period === value}
													onClick={() => setPeriod(value)}
												>
													{
														{ year: "Ano", quarter: "Trimestre", month: "Mês" }[
															value
														]
													}
												</Button>
											))}
											<Button
												variant="ghost"
												size="icon"
												aria-label="Mostrar hoje no mapa"
												title="Mostrar hoje no mapa"
												onClick={showToday}
											>
												<CalendarDaysIcon aria-hidden="true" />
											</Button>
										</div>
										<p
											aria-live="polite"
											className="text-sm text-night-muted tabular-nums"
										>
											<span className="sr-only">
												Resumo de {interval.label}:{" "}
											</span>
											{map.routine
												? weeklyMapCaption(
														map,
														interval.start,
														interval.end,
														today
													)
												: summary.isPlaceholderData
													? "Atualizando…"
													: totals.text}
										</p>
									</div>
									<HeatmapGrid
										key={period + interval.start}
										label={interval.label}
										recenter={recenter}
										grid={grid}
										selectedDate={date}
										onSelect={selectDate}
									/>
									<div className="flex flex-wrap items-center justify-between gap-3">
										<p className="text-sm text-night-muted">
											Cada quadrado é um dia. Toque ou clique para ver os
											hábitos.
										</p>
										{map.routine ? (
											<span className="text-sm text-night-muted">
												Traço · registro positivo
											</span>
										) : (
											<HeatmapLegend />
										)}
									</div>
									<Dialog>
										<DialogTrigger asChild>
											<Button variant="link" className="self-start px-0">
												Comparar com outro ano
											</Button>
										</DialogTrigger>
										<DialogContent
											className="grid-cols-[minmax(0,1fr)] gap-4 p-4 sm:max-w-2xl sm:p-6"
											aria-describedby={undefined}
										>
											<DialogTitle className="pr-10">
												Comparar com outro ano
											</DialogTitle>
											<Suspense
												fallback={<p role="status">Carregando comparação…</p>}
											>
												<AnnualComparison
													period={period}
													anchor={interval.start}
													firstYear={range.first}
													habitIds={selectedIds}
												/>
											</Suspense>
										</DialogContent>
									</Dialog>
								</>
							)}
						</div>

						{!compact && !noHabits && (
							<>
								{!map.routine && (
									<CurrentWeek
										today={today}
										selected={date}
										earliest={earliest}
										current={current.data}
										previous={previous.data}
										onSelect={selectDate}
									/>
								)}
								<UpcomingSection today={today} wide />
							</>
						)}
					</div>
				)}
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
								showUpcoming={compact}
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
