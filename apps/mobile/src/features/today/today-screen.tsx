import { MaterialCommunityIcons } from "@expo/vector-icons";
import type { CalendarDate } from "@habits/contracts";
import {
	activeMerges,
	addDays,
	buildYearGrid,
	clampYear,
	firstDayOfYear,
	type GridCell,
	heatmapYearRange,
	overviewNeedsPreviousYear,
	overviewStats,
	parseCalendarDate,
	PREVIEW_DAYS,
} from "@habits/core";
import { useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { Pressable, Text, useWindowDimensions, View } from "react-native";
import {
	useDesktopOrganization,
	useHabits,
	useYearSummary,
} from "@/data/hooks.ts";
import { useToday } from "@/data/today.ts";
import { DayView } from "@/features/day/day-screen.tsx";
import { HabitFilter } from "@/features/heatmap/habit-filter.tsx";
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
import { IconButton } from "@/ui/button.tsx";
import { DisplayText } from "@/ui/display-text.tsx";
import { useTodayState } from "./today-state.tsx";
import { WeekStrip } from "./week-strip.tsx";

/**
 * The Hoje tab: WeekStrip + expandable annual heatmap + selected day's
 * habits. Uses `useTodayState()` so `selectedDate`, `historyExpanded`, `year`,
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
		year,
		scrollOffset,
		filterIds,
		setSelectedDate,
		setHistoryExpanded,
		setYear,
		setScrollOffset,
		setFilterIds,
		returnToToday,
	} = useTodayState();

	const habits = useHabits();
	const organization = useDesktopOrganization();
	const activeMergeStarts = useMemo(
		() =>
			activeMerges(habits.data ?? [], organization.data?.merges ?? []).map(
				(m) => ({ start_date: m.startDate, deleted_at: null })
			),
		[habits.data, organization.data?.merges]
	);
	const range = useMemo(
		() =>
			heatmapYearRange([...(habits.data ?? []), ...activeMergeStarts], today),
		[habits.data, activeMergeStarts, today]
	);
	const earliest = firstDayOfYear(range.first);
	const latest = addDays(today, PREVIEW_DAYS);
	const activeYear = year === null ? range.last : clampYear(year, range);

	const validFilterIds = useMemo(() => {
		if (!habits.data) return filterIds;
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

	// Tracks which year the stored `scrollOffset` belongs to, so scrolling to 0
	// is distinguished from an untouched year while surviving collapse/expand.
	const [scrolledYear, setScrolledYear] = useState<number | null>(null);
	const restoredScrollOffset =
		scrollOffset > 0 || scrolledYear === activeYear ? scrollOffset : null;

	const goToYear = useCallback(
		(nextYear: number) => {
			setScrolledYear(null);
			setScrollOffset(0);
			setYear(nextYear >= range.last ? null : nextYear);
		},
		[range.last, setScrollOffset, setYear]
	);

	const selectDate = useCallback(
		(next: CalendarDate) => {
			setSelectedDate(next === today ? null : next);
			const nextYear = clampYear(parseCalendarDate(next).year, range);
			if (nextYear !== activeYear) {
				goToYear(nextYear);
			}
		},
		[today, range, activeYear, goToYear, setSelectedDate]
	);

	const handleReturnToToday = useCallback(() => {
		const todayYear = parseCalendarDate(today).year;
		if (todayYear !== activeYear) {
			setScrolledYear(null);
			setScrollOffset(0);
		}
		returnToToday(today);
	}, [today, activeYear, setScrollOffset, returnToToday]);

	const handleScrollOffsetChange = useCallback(
		(offset: number) => {
			setScrolledYear(activeYear);
			setScrollOffset(offset);
		},
		[activeYear, setScrollOffset]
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
				? buildYearGrid({
						year: activeYear,
						today,
						summary: summary.data,
						previewDays: PREVIEW_DAYS,
					})
				: null,
		[historyExpanded, summary.data, activeYear, today]
	);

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

	const noHabits = habits.data?.length === 0;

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
				<View className="gap-4">
					<TabHeader />
					<TimezoneBanner />
					<WeekStrip
						today={today}
						selected={date}
						filterIds={validFilterIds}
						onSelect={selectDate}
					/>
					<Pressable
						accessibilityRole="button"
						accessibilityState={{ expanded: historyExpanded }}
						onPress={() => setHistoryExpanded(!historyExpanded)}
						className="min-h-touch flex-row items-center justify-between rounded-xl border border-night-border bg-night-surface px-4 py-2.5 active:bg-night-surface-raised"
					>
						<View className="flex-row items-center gap-2">
							<MaterialCommunityIcons
								name="view-grid-outline"
								size={18}
								color={palette.accent.text}
							/>
							<Text className="text-sm font-semibold text-night-foreground">
								{historyExpanded ? "Ocultar histórico" : "Exibir histórico"}
							</Text>
						</View>
						<MaterialCommunityIcons
							name={historyExpanded ? "chevron-up" : "chevron-down"}
							size={20}
							color={palette.muted}
						/>
					</Pressable>

					{historyExpanded ? (
						<View className="gap-4">
							{noHabits ? null : (
								<OverviewStrip stats={stats} year={activeYear} />
							)}

							<View className="-ml-3 flex-row items-center justify-between gap-2">
								<View className="flex-row items-center">
									<IconButton
										icon="chevron-left"
										label="Ano anterior"
										disabled={activeYear <= range.first}
										onPress={() => goToYear(activeYear - 1)}
									/>
									<DisplayText
										accessibilityRole="header"
										accessibilityLiveRegion="polite"
										className="text-3xl tracking-tight text-night-foreground"
										style={{ fontVariant: ["tabular-nums"] }}
									>
										{activeYear}
									</DisplayText>
									<IconButton
										icon="chevron-right"
										label="Próximo ano"
										disabled={activeYear >= range.last}
										onPress={() => goToYear(activeYear + 1)}
									/>
								</View>
								{habits.data && habits.data.length > 0 ? (
									<HabitFilter
										habits={habits.data}
										selectedIds={validFilterIds}
										onChange={setFilterIds}
									/>
								) : null}
							</View>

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
										grid={grid}
										filtered={validFilterIds.length === 1}
										selectedDate={date}
										initialScrollOffset={restoredScrollOffset}
										onScrollOffsetChange={handleScrollOffsetChange}
										onOpenDay={handleSelectCell}
									/>
									<View className="flex-row flex-wrap items-center justify-between gap-2">
										<Text className="flex-1 text-xs text-night-subtle">
											Sequência: dias com 80% ou mais.
										</Text>
										<HeatmapLegend />
									</View>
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
