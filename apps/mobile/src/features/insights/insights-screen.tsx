import { useWeeklyUser } from "../weekly/use-weeklies.ts";
import { useInsightReport } from "@/data/insight-hooks.ts";
import { TextField } from "@/ui/text-field.tsx";
import { Button } from "@/ui/button.tsx";
import { detailHref, matchingRows } from "./detail-model.ts";
import {
	insightWeeklyRows,
	managementLists,
	managementLabels,
	percentagePointChange,
	insightPeriods,
	parseCalendarDate,
	trendNeedsPreviousYear,
} from "@habits/core";
import { useRouter, type Href } from "expo-router";
import { memo, useCallback, useMemo, useState } from "react";
import { FlatList, Text, View } from "react-native";
import {
	useTaskFirsts,
	useDay,
	useScheduleOptions,
	useDesktopOrganization,
	isSettled,
	useHabits,
	useInsights,
	useRefreshAll,
	useYearSummary,
} from "@/data/hooks.ts";
import type { InsightHabitRow } from "@/data/repository.ts";
import { useToday } from "@/data/today.ts";
import { HighlightsSection } from "@/features/heatmap/highlights-section.tsx";
import {
	comparisonLabel,
	formatInsightsPeriodRange,
	habitPeriodSubtitle,
	summarizeInsightGroup,
} from "@/features/heatmap/insights-format.ts";
import { PerHabitSection } from "@/features/heatmap/per-habit-section.tsx";
import { TrendSection } from "@/features/heatmap/trend-section.tsx";
import { TimezoneBanner } from "@/features/settings/timezone-banner.tsx";
import { TabHeader } from "@/features/shell/tab-header.tsx";
import { Backdrop } from "@/ui/backdrop.tsx";
import { DisplayText } from "@/ui/display-text.tsx";
import { PressableScale } from "@/ui/pressable-scale.tsx";
import { ProgressBar } from "@/ui/progress-bar.tsx";
import { Screen } from "@/ui/screen.tsx";
import { useHideSplashWhen } from "@/ui/splash.ts";
import { QueryState } from "@/ui/states.tsx";

const PERIOD_OPTIONS: readonly { weeks: 4 | 12; label: string }[] = [
	{ weeks: 4, label: "4 semanas" },
	{ weeks: 12, label: "12 semanas" },
];

/**
 * The "Insights" tab: compares the last 4 or 12 complete weeks ending
 * yesterday against the immediately preceding period of equal length,
 * separated into Rotinas, Tarefas, and Sem classificação, followed by the
 * quieter native trend, year highlights, and 30-day per-habit sections.
 */
export function InsightsScreen() {
	const router = useRouter();
	const today = useToday();
	const [weeks, setWeeks] = useState<4 | 12>(4);
	const insights = useInsights(weeks);
	const [search, setSearch] = useState("");
	const weekly = useInsightReport(useWeeklyUser(), today, weeks);
	const weeklyRows = useMemo(() => {
		const data = weekly.data;
		if (data?.status !== "ready") return [];
		const entries = new Map(
			[
				...(data.previousFacts?.weeklyEntries ?? []),
				...data.facts.weeklyEntries,
			].map((e) => [e.mutation.mutation_id, e])
		);
		return insightWeeklyRows(
			data.facts.weeklyRoutines,
			[...entries.values()],
			today,
			weeks
		);
	}, [weekly.data, today, weeks]);
	const organization = useDesktopOrganization();
	const firsts = useTaskFirsts();
	const options = useScheduleOptions();
	const day = useDay(today);
	const statuses = useMemo(() => {
		const { active, history } = managementLists({
			habits: insights.data?.rows.map((r) => r.habit) ?? [],
			today,
			firsts: firsts.data ?? {},
			organization: organization.data,
			day: day.data,
			options,
		});
		return new Map(
			[...active, ...history]
				.flatMap((item) => [item, ...item.occurrences])
				.map((i) => [i.habit.id, managementLabels[i.status]])
		);
	}, [insights.data, firsts.data, today, day.data, organization.data, options]);
	const habits = useHabits();
	const { refresh, refreshing } = useRefreshAll();
	useHideSplashWhen(isSettled(insights));

	const currentYear = parseCalendarDate(today).year;
	const needsPreviousYear = trendNeedsPreviousYear(today);
	const currentSummary = useYearSummary(currentYear);
	const previousSummary = useYearSummary(currentYear - 1, {
		enabled: needsPreviousYear,
	});

	const period = useMemo(
		() => insights.data?.period ?? insightPeriods([], today, weeks),
		[insights.data?.period, today, weeks]
	);
	const trendDays = useMemo(
		() => [...(previousSummary.data ?? []), ...(currentSummary.data ?? [])],
		[previousSummary.data, currentSummary.data]
	);
	const activeHabits = useMemo(
		() =>
			(habits.data ?? []).filter(
				(habit) => habit.archived_at === null && habit.deleted_at === null
			),
		[habits.data]
	);
	const noHabits = habits.data?.length === 0;
	const open = useCallback(
		(id: string) => router.push(detailHref(id, weeks)),
		[router, weeks]
	);

	return (
		<Screen
			inTabs
			onRefresh={() => void refresh()}
			refreshing={refreshing}
			background={<Backdrop />}
		>
			<View className="gap-1">
				<TabHeader
					title={
						<DisplayText
							accessibilityRole="header"
							className="text-3xl tracking-tight text-night-foreground"
						>
							Insights
						</DisplayText>
					}
				/>
				<Text className="text-sm text-night-muted">
					Seu progresso até ontem
				</Text>
			</View>

			<TimezoneBanner />

			<View className="gap-3">
				<View
					accessibilityRole="tablist"
					accessibilityLabel="Período"
					className="flex-row gap-2"
				>
					{PERIOD_OPTIONS.map((option) => {
						const active = weeks === option.weeks;
						return (
							<PressableScale
								key={option.weeks}
								outerStyle={{ flex: 1 }}
								accessibilityRole="tab"
								accessibilityLabel={option.label}
								accessibilityState={{ selected: active }}
								onPress={() => setWeeks(option.weeks)}
								className={`min-h-touch items-center justify-center rounded-md border px-2 py-2.5 ${
									active
										? "border-night-accent-text bg-night-surface-raised active:bg-night-surface-overlay"
										: "border-night-border-strong bg-night-surface active:bg-night-surface-raised"
								}`}
							>
								<Text
									className={`text-sm font-semibold ${
										active
											? "text-night-accent-text underline"
											: "text-night-muted"
									}`}
								>
									{option.label}
								</Text>
							</PressableScale>
						);
					})}
				</View>
				<Text
					className="text-sm text-night-muted"
					style={{ fontVariant: ["tabular-nums"] }}
				>
					{formatInsightsPeriodRange(period)}
				</Text>
				<Button
					label="Revisão semanal"
					variant="secondary"
					icon="calendar-week"
					onPress={() => router.push("/weekly-review" as Href)}
				/>
			</View>

			<View className="gap-1">
				<TextField
					label="Buscar por hábito"
					value={search}
					onChangeText={setSearch}
					placeholder="Rotinas, tarefas e metas semanais"
					autoCorrect={false}
					returnKeyType="search"
				/>
				{search ? (
					<Button
						variant="ghost"
						label="Limpar busca"
						onPress={() => setSearch("")}
					/>
				) : null}
			</View>
			<QueryState query={insights} loadingLabel="Carregando insights…">
				{(data) => {
					const visibleWeeks = matchingRows(weeklyRows, search);
					const props = { search, onOpen: open, statuses };
					return (
						<View className="gap-8">
							{search.trim() &&
							!matchingRows(data.rows, search).length &&
							!visibleWeeks.length ? (
								<Text
									accessibilityLiveRegion="polite"
									className="text-base text-night-muted"
								>
									Nenhum resultado para essa busca.
								</Text>
							) : null}
							<InsightGroup title="Rotinas" rows={data.routines} {...props} />
							<InsightGroup title="Tarefas" rows={data.tasks} {...props} />
							{data.unknown.length ? (
								<InsightGroup
									title="Sem classificação"
									rows={data.unknown}
									{...props}
								/>
							) : null}
							{weekly.data?.status === "ready" ? (
								visibleWeeks.length ? (
									<View className="gap-3">
										<DisplayText
											accessibilityRole="header"
											weight="semibold"
											className="text-xl text-night-foreground"
										>
											Metas semanais
										</DisplayText>
										<Text className="text-sm text-night-muted">
											Somente semanas completas encerradas até ontem.
										</Text>
										{visibleWeeks.map(
											({ habit, status, current, previous }) => {
												const rate = (r: typeof current) =>
													r.ratio === null
														? "Sem dados"
														: Math.round(r.ratio * 100) +
															"% · " +
															r.completed +
															"/" +
															r.possible;
												const change = comparisonLabel(
													percentagePointChange(
														current.ratio === null
															? null
															: Math.round(current.ratio * 100),
														previous.ratio === null
															? null
															: Math.round(previous.ratio * 100)
													)
												);
												return (
													<PressableScale
														key={habit.id}
														accessibilityRole="button"
														accessibilityHint="Ver evolução"
														className="min-h-touch gap-1 rounded-xl border border-night-border bg-night-surface p-4 active:bg-night-surface-raised"
														onPress={() => open(habit.id)}
													>
														<Text className="text-base font-semibold text-night-foreground">
															{habit.name} · {status}
														</Text>
														<Text className="text-sm text-night-foreground">
															Atual · {rate(current)}
														</Text>
														<Text className="text-sm text-night-muted">
															Anterior · {rate(previous)}
														</Text>
														{change ? (
															<Text className="text-sm text-night-accent-text">
																{change}
															</Text>
														) : null}
													</PressableScale>
												);
											}
										)}
									</View>
								) : null
							) : weekly.isPending ? null : (
								<Text className="text-sm text-night-muted">
									Histórico semanal indisponível. Sincronize para atualizar.
								</Text>
							)}
							<Text className="text-sm text-night-muted">
								A taxa segue a contagem do mapa. Uma conclusão atrasada conta no
								dia do registro e mantém a falta no dia previsto. As tarefas
								ficam fora da taxa das rotinas.
							</Text>
						</View>
					);
				}}
			</QueryState>

			{search.trim() ||
			noHabits ||
			!currentSummary.data ||
			(needsPreviousYear && previousSummary.data === undefined) ? null : (
				<TrendSection days={trendDays} today={today} />
			)}
			{search.trim() || noHabits || !currentSummary.data ? null : (
				<HighlightsSection
					days={currentSummary.data}
					today={today}
					year={currentYear}
					currentYear
				/>
			)}
			{search.trim() || noHabits ? null : (
				<PerHabitSection habits={activeHabits} today={today} onSelect={open} />
			)}
		</Screen>
	);
}

function InsightGroup({
	title,
	rows,
	search,
	onOpen,
	statuses,
}: {
	title: string;
	rows: readonly InsightHabitRow[];
	search: string;
	onOpen: (id: string) => void;
	statuses: ReadonlyMap<string, string>;
}) {
	const visible = matchingRows(rows, search);
	const { current, previous } = useMemo(
		() => summarizeInsightGroup(visible),
		[visible]
	);
	const change = comparisonLabel(
		percentagePointChange(current.percent, previous.percent)
	);
	if (search.trim() && !visible.length) return null;

	return (
		<View className="gap-3">
			<DisplayText
				weight="semibold"
				accessibilityRole="header"
				className="text-xl text-night-foreground"
			>
				{title}
			</DisplayText>

			{current.percent === null ? (
				<View
					accessible
					accessibilityLabel={`${title}: sem dados suficientes no período`}
					className="gap-1"
				>
					<View className="flex-row flex-wrap items-baseline gap-x-3 gap-y-1">
						<DisplayText
							className="text-3xl text-night-foreground"
							style={{ fontVariant: ["tabular-nums"] }}
						>
							—
						</DisplayText>
						<Text className="text-sm text-night-muted">
							{rows.length === 0
								? "Nenhum dado para mostrar."
								: "Sem dados suficientes no período."}
						</Text>
					</View>
					{previous.percent !== null ? (
						<Text
							className="text-sm text-night-muted"
							style={{ fontVariant: ["tabular-nums"] }}
						>
							{previous.percent}% no período anterior
						</Text>
					) : null}
				</View>
			) : (
				<View className="gap-2">
					<View
						accessible
						accessibilityLabel={`${title}: ${current.percent}%, ${current.completed} de ${current.possible} no período${previous.percent !== null ? `, ${previous.percent}% no período anterior` : ""}`}
						className="flex-row flex-wrap items-baseline gap-x-3 gap-y-1"
					>
						<DisplayText
							className="text-3xl text-night-foreground"
							style={{ fontVariant: ["tabular-nums"] }}
						>
							{current.percent}%
						</DisplayText>
						<Text
							className="text-sm text-night-foreground"
							style={{ fontVariant: ["tabular-nums"] }}
						>
							{current.completed} de {current.possible} no período
						</Text>
						{previous.percent !== null ? (
							<Text
								className="text-sm text-night-muted"
								style={{ fontVariant: ["tabular-nums"] }}
							>
								{previous.percent}% no período anterior
							</Text>
						) : null}
					</View>
					{change ? (
						<Text className="text-sm font-semibold text-night-accent-text">
							{change} em relação ao período anterior
						</Text>
					) : null}
					<ProgressBar
						ratio={current.ratio}
						label={`Conclusão de ${title.toLowerCase()}`}
						valueText={`${current.percent}%, ${current.completed} de ${current.possible} no período`}
					/>
				</View>
			)}

			{rows.length > 0 ? (
				<View className="overflow-hidden rounded-xl border border-night-border bg-night-surface">
					<FlatList
						data={visible}
						keyExtractor={(row) => row.habit.id}
						scrollEnabled={false}
						initialNumToRender={12}
						maxToRenderPerBatch={12}
						windowSize={5}
						renderItem={({ item, index }) => (
							<InsightHabitItem
								onOpen={onOpen}
								status={statuses.get(item.habit.id)}
								row={item}
								divider={index > 0}
							/>
						)}
					/>
				</View>
			) : null}
		</View>
	);
}

const InsightHabitItem = memo(function InsightHabitItem({
	row,
	divider,
	onOpen,
	status,
}: {
	row: InsightHabitRow;
	divider: boolean;
	onOpen: (id: string) => void;
	status?: string;
}) {
	const { habit, current, previous } = row;
	const subtitle = [status, habitPeriodSubtitle(habit)]
		.filter(Boolean)
		.join(" · ");
	const change = comparisonLabel(
		percentagePointChange(
			current.possible ? Math.round(current.ratio * 100) : null,
			previous.possible ? Math.round(previous.ratio * 100) : null
		)
	);
	const currentText =
		current.possible > 0
			? `${Math.round(current.ratio * 100)}% · ${current.completed} de ${current.possible}`
			: "Nada previsto no período";
	const previousText =
		previous.possible > 0
			? `Anterior: ${Math.round(previous.ratio * 100)}% · ${previous.completed} de ${previous.possible}`
			: "Sem dados no período anterior";

	return (
		<PressableScale
			accessibilityRole="button"
			accessibilityHint="Ver evolução"
			onPress={() => onOpen(habit.id)}
			accessibilityLabel={`${habit.name}${subtitle ? `, ${subtitle}` : ""}. Atual: ${currentText}. ${previousText}${change ? ". " + change : ""}`}
			className={`gap-1.5 px-4 py-3.5 ${divider ? "border-t border-night-border" : ""}`}
		>
			<View className="gap-0.5">
				<Text className="text-base font-medium text-night-foreground">
					{habit.name}
				</Text>
				{subtitle ? (
					<Text className="text-sm text-night-muted">{subtitle}</Text>
				) : null}
			</View>
			<View className="gap-1">
				<Text
					className="text-sm font-medium text-night-foreground"
					style={{ fontVariant: ["tabular-nums"] }}
				>
					Atual: {currentText}
				</Text>
				<Text
					className="text-sm text-night-muted"
					style={{ fontVariant: ["tabular-nums"] }}
				>
					{previousText}
				</Text>
				{change ? (
					<Text className="text-sm text-night-accent-text">{change}</Text>
				) : null}
			</View>
		</PressableScale>
	);
});
