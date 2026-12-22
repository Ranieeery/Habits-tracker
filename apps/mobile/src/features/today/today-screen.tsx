import { MaterialCommunityIcons } from "@expo/vector-icons";
import { weeklyMap, weeklyMapGrid, weeklyMapCaption } from "@habits/core";
import { useWeeklies } from "../weekly/use-weeklies.ts";
import type { CalendarDate } from "@habits/contracts";
import {
	activeMerges,
	addDays,
	buildYearGrid,
	heatmapPeriod,
	heatmapSummary,
	type HeatmapPeriod,
	filteredHeatmapRoutine,
	firstDayOfYear,
	type GridCell,
	heatmapYearRange,
	overviewNeedsPreviousYear,
	overviewStats,
	PREVIEW_DAYS,
} from "@habits/core";
import { useRouter } from "expo-router";
import { useCallback, useMemo } from "react";
import { Pressable, Text, useWindowDimensions, View } from "react-native";
import {
	useDesktopOrganization,
	useHabits,
	useYearSummary,
} from "@/data/hooks.ts";
import { useToday } from "@/data/today.ts";
import { DayView } from "@/features/day/day-screen.tsx";
import { HabitFilter } from "@/features/heatmap/habit-filter.tsx";
import { AnnualComparisonSheet } from "@/features/heatmap/annual-comparison-sheet.tsx";
import { HeatmapGrid } from "@/features/heatmap/heatmap-grid.tsx";
import { HeatmapLegend } from "@/features/heatmap/heatmap-legend.tsx";
import {
	HeatmapEmpty,
	HeatmapError,
	HeatmapSkeleton,
} from "@/features/heatmap/heatmap-states.tsx";
import { OverviewStrip } from "@/features/heatmap/overview-strip.tsx";
import { TimezoneBanner } from "@/features/settings/timezone-banner.tsx";
import { TabHeader } from "@/features/shell/tab-header.tsx";
import { usePalette } from "@/ui/theme.tsx";
import { detailHref } from "../insights/detail-model.ts";
import { Button, IconButton } from "@/ui/button.tsx";
import { FocusPressable } from "@/ui/focus-pressable.tsx";
import { DisplayText } from "@/ui/display-text.tsx";
import { useTodayState } from "./today-state.tsx";
import { WeekStrip } from "./week-strip.tsx";
import { DaySummarySheet } from "./day-summary-sheet.tsx";

/**
 * The Hoje tab: WeekStrip + expandable heatmap + selected day's
 * habits. Uses `useTodayState()` so `selectedDate`, `historyExpanded`, `period`,
 * `scrollOffset`, and `filterIds` persist across tab switches and collapse.
 */
export function TodayScreen() {
	const palette = usePalette();
	const router = useRouter();
	const { width } = useWindowDimensions();
	const today = useToday();
	const {
		selectedDate,
		historyExpanded,
		period,
		anchor,
		moveMap,
		mapRevision,
		scrollOffset,
		filterIds,
		setSelectedDate,
		setHistoryExpanded,

		setScrollOffset,
		setFilterIds,
		returnToToday,
	} = useTodayState();

	const habits = useHabits();
	const weekly = useWeeklies();
	const options = useMemo(
		() => [...(habits.data ?? []), ...(weekly?.routines ?? [])],
		[habits.data, weekly]
	);
	const map = useMemo(() => weeklyMap(weekly, filterIds), [weekly, filterIds]);
	const organization = useDesktopOrganization();
	const activeMergeStarts = useMemo(
		() =>
			activeMerges(habits.data ?? [], organization.data?.merges ?? []).map(
				(m) => ({ start_date: m.startDate, deleted_at: null })
			),
		[habits.data, organization.data?.merges]
	);
	const range = useMemo(
		() => heatmapYearRange([...options, ...activeMergeStarts], today),
		[options, activeMergeStarts, today]
	);
	const earliest = firstDayOfYear(range.first);
	const latest = addDays(today, PREVIEW_DAYS);
	const interval = useMemo(
		() => heatmapPeriod(period, anchor ?? today, today, range),
		[period, anchor, today, range]
	);
	const activeYear = interval.year;

	const validFilterIds = useMemo(() => {
		if (!habits.data) return [];
		const known = new Set(habits.data.map((h) => h.id));
		return filterIds.filter((id) => known.has(id));
	}, [habits.data, filterIds]);

	// Keep date inside valid bounds if habits have loaded.
	const date = useMemo(() => {
		const raw = selectedDate ?? today;
		if (habits.data && raw < earliest) return earliest;
		if (raw > latest) return latest;
		return raw;
	}, [selectedDate, today, habits.data, earliest, latest]);

	const selectDate = useCallback(
		(next: CalendarDate) => {
			setSelectedDate(next === today ? null : next);
			if (next < interval.start || next > interval.end)
				moveMap(period, next > today ? null : next);
		},
		[today, period, interval, setSelectedDate, moveMap]
	);
	const handleReturnToToday = () => returnToToday(today);
	const changePeriod = (next: HeatmapPeriod) => {
		const target =
			date >= interval.start && date <= interval.end ? date : (anchor ?? today);
		moveMap(next, target >= today ? null : target);
	};

	const filteredHabit = filteredHeatmapRoutine(
		validFilterIds,
		habits.data,
		organization.data
	);
	const filterOption = useMemo(
		() => (validFilterIds.length > 0 ? { habitIds: validFilterIds } : {}),
		[validFilterIds]
	);

	// Load annual data only when expanded (WeekStrip loads its own 7-day window).
	const summary = useYearSummary(activeYear, {
		...filterOption,
		enabled: historyExpanded,
	});
	const currentYearSummary = useYearSummary(range.last, {
		...filterOption,
		enabled: historyExpanded,
	});
	const needsPrevious =
		historyExpanded &&
		currentYearSummary.data !== undefined &&
		overviewNeedsPreviousYear(currentYearSummary.data, today);
	const previousYearSummary = useYearSummary(range.last - 1, {
		...filterOption,
		enabled: needsPrevious,
	});

	const grid = useMemo(
		() =>
			historyExpanded && summary.data
				? weeklyMapGrid(
						buildYearGrid({
							year: activeYear,
							today,
							summary: summary.data,
							interval,
							filteredHabit,
							previewDays: PREVIEW_DAYS,
						}),
						map
					)
				: null,
		[
			historyExpanded,
			summary.data,
			activeYear,
			today,
			interval,
			filteredHabit,
			map,
		]
	);

	const totals = useMemo(() => (grid ? heatmapSummary(grid) : null), [grid]);
	const stats = useMemo(() => {
		if (!historyExpanded || !currentYearSummary.data || !summary.data) {
			return null;
		}
		if (needsPrevious && previousYearSummary.isPending) return null;
		return overviewStats({
			days: [
				...(previousYearSummary.data ?? []),
				...currentYearSummary.data,
				...summary.data,
			],
			today,
			year: activeYear,
		});
	}, [
		historyExpanded,
		currentYearSummary.data,
		summary.data,
		needsPrevious,
		previousYearSummary.isPending,
		previousYearSummary.data,
		today,
		activeYear,
	]);

	const handleSelectCell = useCallback(
		(cell: GridCell) => {
			selectDate(cell.date);
		},
		[selectDate]
	);

	const noHabits = !!habits.data && !options.length;

	return (
		<DayView
			date={date}
			today={today}
			inTabs
			earliestDate={earliest}
			latestDate={latest}
			highlightedIds={validFilterIds}
			onSelectDate={selectDate}
			onReturnToToday={handleReturnToToday}
			header={
				<View className="gap-2">
					<TabHeader />
					<TimezoneBanner />
					<WeekStrip
						weekly={map}
						today={today}
						selected={date}
						filterIds={validFilterIds}
						filteredHabit={filteredHabit}
						onSelect={selectDate}
					/>
					<View className="flex-row items-center gap-2">
						<Pressable
							accessibilityRole="button"
							accessibilityState={{ expanded: historyExpanded }}
							onPress={() => setHistoryExpanded(!historyExpanded)}
							className="min-h-touch flex-1 flex-row items-center justify-between rounded-xl border border-night-border bg-night-surface px-4 py-2.5 active:bg-night-surface-raised"
						>
							<View className="flex-1 flex-row items-center gap-2">
								<MaterialCommunityIcons
									name="view-grid-outline"
									size={18}
									color={palette.accent.text}
								/>
								<Text className="shrink text-sm font-semibold text-night-foreground">
									{historyExpanded ? "Ocultar histórico" : "Exibir histórico"}
								</Text>
							</View>
							<MaterialCommunityIcons
								name={historyExpanded ? "chevron-up" : "chevron-down"}
								size={20}
								color={palette.muted}
							/>
						</Pressable>
						{date === today ? <DaySummarySheet key={today} /> : null}
					</View>

					{historyExpanded ? (
						<View className="gap-4">
							{noHabits || map.routine ? null : (
								<OverviewStrip stats={stats} year={activeYear} />
							)}

							{!noHabits && (
								<>
									<View className="flex-row flex-wrap justify-between items-center gap-1">
										<View className="flex-row flex-wrap items-center gap-1">
											{(["year", "quarter", "month"] as const).map((value) => (
												<FocusPressable
													key={value}
													accessibilityRole="button"
													accessibilityState={{ selected: period === value }}
													className={`min-h-touch min-w-touch items-center justify-center rounded-lg px-2 ${period === value ? "bg-night-accent" : "active:bg-night-surface-raised"}`}
													onPress={() => changePeriod(value)}
												>
													<Text
														className={`text-sm font-semibold ${period === value ? "text-night-accent-on" : "text-night-muted"}`}
													>
														{value === "year"
															? "Ano"
															: value === "quarter"
																? "Trimestre"
																: "Mês"}
													</Text>
												</FocusPressable>
											))}
										</View>
										<FocusPressable
											accessibilityRole="button"
											accessibilityLabel="Voltar para hoje"
											onPress={handleReturnToToday}
											className="min-h-touch justify-center px-2"
										>
											<Text className="text-sm font-semibold text-night-accent-text">
												Hoje
											</Text>
										</FocusPressable>
									</View>
									<View className="flex-row items-center">
										<IconButton
											icon="chevron-left"
											label={
												period === "year"
													? "Ano anterior"
													: period === "quarter"
														? "Trimestre anterior"
														: "Mês anterior"
											}
											disabled={!interval.previous}
											onPress={() =>
												interval.previous && moveMap(period, interval.previous)
											}
										/>
										<DisplayText
											accessibilityRole="header"
											accessibilityLiveRegion="polite"
											className="flex-1 text-center text-xl text-night-foreground"
											style={{ fontVariant: ["tabular-nums"] }}
										>
											{interval.label}
										</DisplayText>
										<IconButton
											icon="chevron-right"
											label={
												period === "year"
													? "Próximo ano"
													: period === "quarter"
														? "Próximo trimestre"
														: "Próximo mês"
											}
											disabled={!interval.next}
											onPress={() =>
												interval.next && moveMap(period, interval.next)
											}
										/>
									</View>
									<View className="flex-row items-center justify-between gap-2">
										<Text
											accessibilityLiveRegion="polite"
											className="flex-1 text-sm text-night-muted"
										>
											{map.routine
												? weeklyMapCaption(
														map,
														interval.start,
														interval.end,
														today
													)
												: totals?.text}
										</Text>
										{options.length > 0 ? (
											<HabitFilter
												habits={options}
												selectedIds={map.routine ? filterIds : validFilterIds}
												onChange={setFilterIds}
											/>
										) : null}
									</View>
									<AnnualComparisonSheet
										kind={period}
										anchor={interval.start}
										today={today}
										firstYear={range.first}
										habitIds={filterIds}
									/>
									{filterIds.length === 1 &&
									(map.routine || validFilterIds.length === 1) ? (
										<Button
											label="Ver evolução"
											icon="chart-line"
											variant="secondary"
											onPress={() =>
												router.push(
													detailHref(filterIds[0]!, {
														kind: period,
														from: interval.start,
														to: interval.end > today ? today : interval.end,
													})
												)
											}
										/>
									) : null}
								</>
							)}
							{summary.isError && !summary.data ? (
								<HeatmapError
									error={summary.error}
									onRetry={() => void summary.refetch()}
								/>
							) : noHabits ? (
								<HeatmapEmpty onCreate={() => router.push("/habit/new")} />
							) : grid ? (
								<View className="gap-3">
									<HeatmapGrid
										key={mapRevision + ":" + interval.start}
										label={interval.label}
										grid={grid}
										filtered={validFilterIds.length === 1}
										selectedDate={date}
										initialScrollOffset={scrollOffset}
										onScrollOffsetChange={setScrollOffset}
										onOpenDay={handleSelectCell}
									/>
									{map.routine ? (
										<Text className="text-sm text-night-muted">
											Traço · registro positivo
										</Text>
									) : (
										<View className="gap-2">
											<Text className="text-sm text-night-muted">
												Sequência: dias com 80% ou mais.
											</Text>
											<HeatmapLegend />
										</View>
									)}
								</View>
							) : (
								<HeatmapSkeleton width={width - 32} />
							)}
						</View>
					) : null}
				</View>
			}
		/>
	);
}
