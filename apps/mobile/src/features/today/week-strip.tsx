import type { WeeklyMap } from "@habits/core";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import type { CalendarDate, Habit } from "@habits/contracts";
import { parseCalendarDate } from "@habits/core";
import { formatFullDate } from "@/lib/format.ts";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	type NativeScrollEvent,
	type NativeSyntheticEvent,
	ScrollView,
	StyleSheet,
	Text,
	View,
} from "react-native";
import { useSyncStatus, useYearSummary } from "@/data/hooks.ts";
import { useServices } from "@/data/services.ts";
import { HeatmapSwatch } from "@/features/heatmap/heatmap-legend.tsx";
import { SkeletonBlock } from "@/features/heatmap/heatmap-states.tsx";
import { usePalette } from "@/ui/theme.tsx";
import { Button } from "@/ui/button.tsx";
import { DisplayText } from "@/ui/display-text.tsx";
import { PressableScale } from "@/ui/pressable-scale.tsx";
import { useReducedMotion } from "@/ui/use-reduced-motion.ts";
import {
	STRIP_DAYS,
	stripDays,
	stripNeedsPreviousYear,
	weekStripStaleMessage,
} from "./week-strip-model.ts";

/**
 * The last seven days on the Hoje tab (2.6.0): a tap shows that day below,
 * with the usual rules (a past day opens read-only until "Editar este dia").
 * Separates loading, error (with retry), stale local data, and unscheduled
 * days (`possible === 0`), and scrolls horizontally on narrow screens or
 * enlarged fonts while keeping the selected day visible.
 */
export function WeekStrip({
	weekly,
	today,
	selected,
	filterIds,
	filteredHabit,
	onSelect,
}: {
	weekly?: WeeklyMap;
	today: CalendarDate;
	selected: CalendarDate;
	filterIds?: readonly string[];
	filteredHabit?: Habit;
	onSelect: (date: CalendarDate) => void;
}) {
	const palette = usePalette();
	const year = parseCalendarDate(today).year;
	const filterOption = useMemo(
		() => (filterIds && filterIds.length > 0 ? { habitIds: filterIds } : {}),
		[filterIds]
	);
	const current = useYearSummary(year, filterOption);
	const needsPrevious = stripNeedsPreviousYear(today);
	const previous = useYearSummary(year - 1, {
		...filterOption,
		enabled: needsPrevious,
	});
	const syncStatus = useSyncStatus();
	const { now } = useServices();
	const reduced = useReducedMotion();

	const scrollRef = useRef<ScrollView>(null);
	const [containerWidth, setContainerWidth] = useState(0);
	const scrollX = useRef(0);
	const pillLayouts = useRef(
		new Map<CalendarDate, { x: number; width: number }>()
	);
	const [layoutTick, setLayoutTick] = useState(0);

	const scrollSelectedIntoView = useCallback(() => {
		const box = pillLayouts.current.get(selected);
		if (!box || containerWidth <= 0) return;
		const left = scrollX.current;
		const right = left + containerWidth;
		if (box.x < left || box.x + box.width > right) {
			const target = Math.max(0, box.x - (containerWidth - box.width) / 2);
			scrollRef.current?.scrollTo({ x: target, animated: !reduced });
		}
	}, [selected, containerWidth, reduced]);

	useEffect(() => {
		scrollSelectedIntoView();
	}, [scrollSelectedIntoView, layoutTick]);

	const isLoading =
		(current.isPending && current.data === undefined) ||
		(needsPrevious && previous.isPending && previous.data === undefined);

	const isError =
		(current.isError && !current.data) ||
		(needsPrevious && previous.isError && !previous.data);

	const staleMessage = weekStripStaleMessage(syncStatus, now());

	if (isLoading) {
		return (
			<View
				accessible
				accessibilityRole="progressbar"
				accessibilityLabel="Carregando últimos dias…"
				className="flex-row gap-1.5"
			>
				{Array.from({ length: STRIP_DAYS }, (_, index) => (
					<View
						key={index}
						className="min-h-touch flex-1 items-center gap-1.5 rounded-lg bg-night-surface py-2"
					>
						<SkeletonBlock className="h-3 w-3 rounded-sm" />
						<SkeletonBlock className="h-5 w-6 rounded-sm" />
						<SkeletonBlock className="h-3 w-3 rounded-sm" />
					</View>
				))}
			</View>
		);
	}

	if (isError) {
		return (
			<View
				accessibilityRole="alert"
				className="gap-3 rounded-xl border border-night-danger/40 bg-night-danger-surface p-4"
			>
				<View className="flex-row items-center gap-2">
					<MaterialCommunityIcons
						name="alert-circle-outline"
						size={20}
						color={palette.danger.DEFAULT}
					/>
					<Text className="flex-1 text-sm font-semibold text-night-foreground">
						Não foi possível carregar os últimos dias.
					</Text>
				</View>
				<Button
					variant="secondary"
					label="Tentar novamente"
					onPress={() => {
						void current.refetch();
						if (needsPrevious) void previous.refetch();
					}}
				/>
			</View>
		);
	}

	const days = stripDays(
		today,
		[...(needsPrevious ? (previous.data ?? []) : []), ...(current.data ?? [])],
		filteredHabit
	);

	return (
		<View className="gap-2">
			<ScrollView
				ref={scrollRef}
				horizontal
				showsHorizontalScrollIndicator={false}
				accessibilityRole="tablist"
				accessibilityLabel="Últimos 7 dias"
				contentContainerStyle={{ flexGrow: 1, gap: 6 }}
				onLayout={(event) => {
					setContainerWidth(event.nativeEvent.layout.width);
				}}
				onScroll={(event: NativeSyntheticEvent<NativeScrollEvent>) => {
					scrollX.current = event.nativeEvent.contentOffset.x;
				}}
				scrollEventThrottle={16}
			>
				{days.map((day) => {
					const recorded = weekly?.values.get(day.date);
					const chosen = day.date === selected;
					return (
						<View
							key={day.date}
							style={styles.pillSlot}
							onLayout={(event) => {
								pillLayouts.current.set(day.date, {
									x: event.nativeEvent.layout.x,
									width: event.nativeEvent.layout.width,
								});
								if (day.date === selected) {
									setLayoutTick((tick) => tick + 1);
								}
							}}
						>
							<PressableScale
								accessibilityRole="tab"
								accessibilityLabel={
									weekly?.routine
										? formatFullDate(day.date) +
											", " +
											(recorded ?? "Sem registro")
										: day.label + (recorded ? ", " + recorded : "")
								}
								accessibilityState={{ selected: chosen }}
								onPress={() => onSelect(day.date)}
								outerStyle={styles.pillButton}
								className={`min-h-touch items-center gap-1 rounded-lg px-1.5 py-2 ${
									chosen
										? "bg-night-accent"
										: "bg-night-surface active:bg-night-surface-raised"
								}`}
							>
								<Text
									maxFontSizeMultiplier={1.4}
									className={`text-xs font-medium ${
										chosen ? "text-night-accent-on" : "text-night-subtle"
									}`}
								>
									{day.initial}
								</Text>
								<DisplayText
									maxFontSizeMultiplier={1.4}
									className={`text-lg ${
										chosen ? "text-night-accent-on" : "text-night-foreground"
									}`}
									style={{ fontVariant: ["tabular-nums"] }}
								>
									{day.dayOfMonth}
								</DisplayText>
								{weekly?.routine ? (
									<View
										style={
											recorded
												? {
														borderBottomWidth: 2,
														borderColor: palette.foreground,
													}
												: undefined
										}
									>
										<HeatmapSwatch state="partial" level={recorded ? 3 : 0} />
									</View>
								) : (
									<HeatmapSwatch state={day.state} level={day.level} />
								)}
								{day.isToday ? (
									<View
										style={[
											styles.dot,
											{
												backgroundColor: chosen
													? palette.accent.on
													: palette.accent.text,
											},
										]}
									/>
								) : (
									<View style={styles.dotSpace} />
								)}
							</PressableScale>
						</View>
					);
				})}
			</ScrollView>
			{staleMessage ? (
				<View
					accessibilityLiveRegion="polite"
					className="flex-row items-center gap-1.5 px-1"
				>
					<MaterialCommunityIcons
						name={
							syncStatus.state === "offline"
								? "cloud-off-outline"
								: "cloud-alert-outline"
						}
						size={14}
						color={palette.muted}
					/>
					<Text className="flex-1 text-xs text-night-muted">
						{staleMessage}
					</Text>
				</View>
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({
	pillSlot: { flex: 1, minWidth: 46 },
	pillButton: { flex: 1 },
	dot: { width: 4, height: 4, borderRadius: 2 },
	dotSpace: { height: 4 },
});
