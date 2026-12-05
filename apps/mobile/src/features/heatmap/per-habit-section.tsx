import type { Habit, SummaryDay } from "@habits/contracts";
import {
	type CalendarDate,
	overviewStats,
	parseCalendarDate,
	recentDays,
} from "@habits/core";
import { nightColors } from "@habits/design-tokens";
import { memo, useMemo, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { useHabits, useHabitYearSummaries } from "@/data/hooks.ts";
import { formatPercent, monthShortName } from "@/lib/format.ts";
import { DisplayText } from "@/ui/display-text.tsx";
import { perHabitSummaryYears } from "./insights-format.ts";

const VISIBLE = 5;
const STRIP_DAYS = 30;

/**
 * "Por hábito" (2.7.0): how each habit is doing, in one quiet panel. Each
 * row has the name, its month so far and current run (core's
 * `overviewStats` over that habit alone: a "strong" day is a done day) and
 * a strip of its last 30 days. A tap filters the heatmap by that habit.
 * Shows the first five and "Ver todos" for the rest.
 */
export function PerHabitSection({
	habits,
	today,
	onSelect,
}: {
	habits?: readonly Habit[];
	today: CalendarDate;
	onSelect: (habitId: string) => void;
}) {
	const [showAll, setShowAll] = useState(false);
	const habitsQuery = useHabits();
	const resolvedHabits = useMemo(
		() =>
			habits ??
			(habitsQuery.data ?? []).filter(
				(habit) => habit.archived_at === null && habit.deleted_at === null
			),
		[habits, habitsQuery.data]
	);
	const { year, month } = parseCalendarDate(today);
	const monthLabel = monthShortName(month);
	const years = useMemo(
		() => perHabitSummaryYears(today, STRIP_DAYS),
		[today]
	);
	const shown = useMemo(
		() => (showAll ? resolvedHabits : resolvedHabits.slice(0, VISIBLE)),
		[showAll, resolvedHabits]
	);
	const visibleIds = useMemo(
		() => shown.map((habit) => habit.id),
		[shown]
	);
	const summaries = useHabitYearSummaries(years, visibleIds);
	const rows = useMemo(
		() =>
			shown.map((habit, index) => ({
				habit,
				days: summaries[index]?.data,
			})),
		[shown, summaries]
	);

	if (resolvedHabits.length === 0) return null;

	return (
		<View className="gap-3">
			<View className="flex-row flex-wrap items-baseline justify-between gap-2">
				<DisplayText
					weight="semibold"
					accessibilityRole="header"
					className="text-lg text-night-foreground"
				>
					Por hábito
				</DisplayText>
				<Text className="text-xs text-night-muted">Últimos 30 dias</Text>
			</View>
			<View className="overflow-hidden rounded-xl border border-night-border bg-night-surface">
				<FlatList
					data={rows}
					keyExtractor={(item) => item.habit.id}
					scrollEnabled={false}
					initialNumToRender={10}
					maxToRenderPerBatch={10}
					windowSize={5}
					renderItem={({ item, index }) => (
						<HabitRow
							habit={item.habit}
							days={item.days}
							today={today}
							year={year}
							monthLabel={monthLabel}
							divider={index > 0}
							onSelect={onSelect}
						/>
					)}
				/>
				{resolvedHabits.length > VISIBLE ? (
					<Pressable
						accessibilityRole="button"
						onPress={() => setShowAll((all) => !all)}
						className="min-h-touch items-center justify-center border-t border-night-border active:bg-night-surface-raised"
					>
						<Text className="text-sm font-semibold text-night-accent-text">
							{showAll
								? "Mostrar menos"
								: `Ver todos (${resolvedHabits.length})`}
						</Text>
					</Pressable>
				) : null}
			</View>
		</View>
	);
}

const HabitRow = memo(function HabitRow({
	habit,
	days,
	today,
	year,
	monthLabel,
	divider,
	onSelect,
}: {
	habit: Habit;
	days: readonly SummaryDay[] | undefined;
	today: CalendarDate;
	year: number;
	monthLabel: string;
	divider: boolean;
	onSelect: (habitId: string) => void;
}) {
	const stats = useMemo(
		() => (days ? overviewStats({ days, today, year }) : null),
		[days, today, year]
	);
	const strip = useMemo(
		() => recentDays(days ?? [], today, STRIP_DAYS),
		[days, today]
	);
	const month =
		stats && stats.month.possible > 0 ? formatPercent(stats.month.ratio) : "—";
	const run = stats?.current_streak ?? 0;
	const runText =
		run === 0
			? null
			: `Sequência: ${run} ${run === 1 ? "dia" : "dias"}`;
	const monthText = !days
		? "—"
		: month === "—"
			? `Nada previsto em ${monthLabel}`
			: `${month} em ${monthLabel}`;

	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={`${habit.name}: ${!days ? "carregando" : monthText}${runText ? `, ${runText}` : ""}, últimos 30 dias`}
			accessibilityHint="Mostra o mapa só deste hábito"
			onPress={() => onSelect(habit.id)}
			className={`min-h-touch gap-2 px-4 py-3 active:bg-night-surface-raised ${divider ? "border-t border-night-border" : ""}`}
		>
			<View className="flex-row items-baseline justify-between gap-3">
				<Text
					numberOfLines={1}
					className="flex-1 text-base text-night-foreground"
				>
					{habit.name}
				</Text>
				<Text
					className="text-xs text-night-muted"
					style={{ fontVariant: ["tabular-nums"] }}
				>
					{monthText}
				</Text>
			</View>
			<View
				importantForAccessibility="no-hide-descendants"
				style={styles.strip}
			>
				{strip.map((day) => (
					<View
						key={day.date}
						style={[
							styles.cell,
							day.state === "done"
								? styles.done
								: day.state === "missed"
									? styles.missed
									: styles.none,
						]}
					/>
				))}
			</View>
			{runText ? (
				<Text
					className="text-xs text-night-subtle"
					style={{ fontVariant: ["tabular-nums"] }}
				>
					{runText}
				</Text>
			) : null}
		</Pressable>
	);
});

const styles = StyleSheet.create({
	strip: { flexDirection: "row", alignItems: "flex-end", gap: 2, height: 8 },
	cell: { flex: 1, height: 8, borderRadius: 2 },
	done: { backgroundColor: nightColors.heat[4] },
	missed: { backgroundColor: nightColors.heat[0] },
	// Nothing planned: only a thin baseline, so empty days stay quiet.
	none: { height: 2, backgroundColor: nightColors.border.DEFAULT },
});
