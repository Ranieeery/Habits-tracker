import {
	addDays,
	filterInsightRows,
	habitClassification,
	insightDetail,
	insightDetailFilters,
	insightDetailWindows,
	type InsightDetailFilter,
	type InsightDetailPeriod,
	type InsightDetailRow,
} from "@habits/core";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { Text, View } from "react-native";
import { useRefreshAll, useDesktopOrganization } from "@/data/hooks.ts";
import { useInsightReport } from "@/data/insight-hooks.ts";
import { useToday } from "@/data/today.ts";
import { formatFullDate } from "@/lib/format.ts";
import { useTodayState } from "@/features/today/today-state.tsx";
import { useWeeklies, useWeeklyUser } from "@/features/weekly/use-weeklies.ts";
import { WeeklyCard } from "@/features/weekly/weekly-card.tsx";
import { Button } from "@/ui/button.tsx";
import { Choice } from "@/ui/choice.tsx";
import { DisplayText } from "@/ui/display-text.tsx";
import { PressableScale } from "@/ui/pressable-scale.tsx";
import { Screen } from "@/ui/screen.tsx";
import { EmptyState, QueryState } from "@/ui/states.tsx";
import {
	detailPeriod,
	selectedPoint,
	type ChartSelection,
} from "./detail-model.ts";
import { EvolutionChart } from "./evolution-chart.tsx";

const PAGE = 20;

export function WeeklyOccurrence({
	id,
	date,
	today,
	dismiss,
}: {
	id: string;
	date: string;
	today: string;
	dismiss: () => void;
}) {
	const weeks = useWeeklies();
	const routine = weeks?.routines.find((item) => item.id === id);
	if (!weeks || !routine)
		return (
			<Button
				variant="secondary"
				label="Semana indisponível · Voltar"
				onPress={dismiss}
			/>
		);
	return (
		<WeeklyCard
			routine={routine}
			weeks={weeks}
			date={date}
			today={today}
			onDismissDetail={dismiss}
		/>
	);
}

function Occurrence({
	row,
	onOpen,
}: {
	row: InsightDetailRow;
	onOpen: () => void;
}) {
	return (
		<PressableScale
			accessibilityRole="button"
			accessibilityHint={row.weekly ? "Abrir semana" : "Abrir dia"}
			onPress={onOpen}
			className="min-h-touch gap-1 rounded-xl border border-night-border bg-night-surface p-4 active:bg-night-surface-raised"
		>
			<Text className="text-sm text-night-muted">{row.label}</Text>
			<Text className="text-base font-semibold text-night-foreground">
				{row.result}
			</Text>
			{row.notes.map((note, index) => (
				<Text className="text-sm text-night-muted" key={index}>
					{note}
				</Text>
			))}
			<Text className="text-sm font-medium text-night-accent-text">
				{row.weekly ? "Ver semana" : "Ver dia"} ›
			</Text>
		</PressableScale>
	);
}

export function InsightDetailScreen() {
	const params = useLocalSearchParams<{
		id: string;
		weeks?: string;
		from?: string;
		to?: string;
		kind?: string;
	}>();
	const { id } = params;
	const router = useRouter();
	const today = useToday();
	const { weeks, from, to, kind } = params;
	const initial = useMemo(
		() => detailPeriod({ weeks, from, to, kind }, today),
		[weeks, from, to, kind, today]
	);
	const [selection, setSelection] = useState<4 | 12 | null>(null);
	const period: InsightDetailPeriod = selection ?? initial;
	const [filter, setFilter] = useState<InsightDetailFilter>("all");
	const [limit, setLimit] = useState(PAGE);
	const [segment, setSegment] = useState<ChartSelection | null>(null);
	const [values, setValues] = useState(false);
	const selectSegment = (point: ChartSelection | null) => {
		setSegment(point);
		setLimit(PAGE);
	};
	const [week, setWeek] = useState<string | null>(null);
	const { openHabitInHistory } = useTodayState();
	const user = useWeeklyUser();
	const report = useInsightReport(user, today, period);
	const organization = useDesktopOrganization();
	const { refresh, refreshing } = useRefreshAll();
	const { current, previous } = insightDetailWindows(period, today);
	const model = useMemo(() => {
		const snapshot = report.data;
		if (snapshot?.status !== "ready") return null;
		const habit = snapshot.facts.habits.find((item) => item.id === id);
		const classification = habit
			? habitClassification(habit, organization.data)
			: null;
		return insightDetail(
			{ current: snapshot.facts, previous: snapshot.previousFacts ?? null },
			{
				habitId: id,
				today,
				timeZone: snapshot.timeZone,
				period,
				...(classification && { classification }),
			}
		);
	}, [report.data, id, today, period, organization.data]);
	const choose = (weeks: 4 | 12 | null) => {
		setSelection(weeks);
		setSegment(null);
		setValues(false);
		setFilter("all");
		setLimit(PAGE);
	};
	const point = selectedPoint(model?.chart ?? null, segment);
	const rows = filterInsightRows(model?.rows ?? [], filter, point);
	const open = (row: InsightDetailRow) =>
		row.weekly
			? setWeek(row.date)
			: router.push({ pathname: "/day/[date]", params: { date: row.date } });
	const render = (row: InsightDetailRow) => (
		<Occurrence key={row.date} row={row} onOpen={() => open(row)} />
	);
	const cut = current.to === today ? addDays(today, -1) : current.to;
	return (
		<Screen edges={[]} onRefresh={() => void refresh()} refreshing={refreshing}>
			<QueryState query={report} loadingLabel="Consultando histórico…">
				{(snapshot) => {
					if (snapshot.status !== "ready")
						return (
							<EmptyState
								title={
									snapshot.status === "incomplete"
										? "Histórico incompleto"
										: "Evolução indisponível"
								}
								description="Sincronize para consultar todos os registros deste período."
								action={
									<Button
										label="Sincronizar"
										pending={refreshing}
										onPress={() => void refresh()}
									/>
								}
							/>
						);
					if (!model)
						return (
							<EmptyState
								title="Hábito indisponível"
								description="Volte e confira os hábitos desta conta."
							/>
						);
					return (
						<View className="gap-5">
							<View className="gap-1">
								<Text className="text-sm font-semibold text-night-accent-text">
									{model.kind === "weekly"
										? "Meta semanal"
										: model.kind === "task"
											? "Tarefa"
											: "Rotina"}{" "}
									· {model.status}
								</Text>
								<DisplayText
									className="text-3xl text-night-foreground"
									accessibilityRole="header"
								>
									{model.name}
								</DisplayText>
								<Text className="text-base text-night-muted">{model.rule}</Text>
								{model.changes.map((change, i) => (
									<Text className="text-sm text-night-muted" key={i}>
										{change}
									</Text>
								))}
							</View>
							{snapshot.pending ? (
								<Text className="text-sm text-night-muted">
									Alterações pendentes de sincronização
								</Text>
							) : null}
							{snapshot.conflicts ? (
								<Button
									variant="secondary"
									label="Revisar conflitos"
									onPress={() => router.push("/sync")}
								/>
							) : null}
							<View
								accessibilityRole="radiogroup"
								accessibilityLabel="Período"
								className="flex-row flex-wrap gap-2"
							>
								{typeof initial === "object" ? (
									<Choice
										role="radio"
										selected={selection === null}
										label="Período do mapa"
										onPress={() => choose(null)}
									/>
								) : null}
								{([4, 12] as const).map((w) => (
									<Choice
										role="radio"
										key={w}
										selected={period === w}
										label={w + " semanas"}
										onPress={() => choose(w)}
									/>
								))}
							</View>
							<View className="gap-2 rounded-xl border border-night-border bg-night-surface p-4">
								<Text className="text-sm font-medium text-night-muted">
									{model.summaryLabel}
								</Text>
								<Text className="text-sm text-night-muted">
									{cut < current.from
										? "Ainda não há dias encerrados"
										: formatFullDate(current.from) +
											" a " +
											formatFullDate(cut)}
								</Text>
								<DisplayText className="text-2xl text-night-foreground">
									{model.current}
								</DisplayText>
								{previous ? (
									<Text className="text-sm text-night-muted">
										Anterior · {formatFullDate(previous.from)} a{" "}
										{formatFullDate(previous.to)} · {model.previous}
									</Text>
								) : null}
								{model.change ? (
									<Text className="text-base font-semibold text-night-accent-text">
										{model.change}
									</Text>
								) : null}
								<Button
									label="Ver no mapa"
									variant="ghost"
									icon="view-grid-outline"
									onPress={() => {
										if (typeof period === "object" && router.canGoBack()) {
											router.back();
											return;
										}
										openHabitInHistory(id, Number(current.to.slice(0, 4)));
										router.navigate("/");
									}}
								/>
							</View>
							{model.timeline.length ? (
								<View className="gap-2">
									<DisplayText
										className="text-xl text-night-foreground"
										accessibilityRole="header"
									>
										Linha do tempo
									</DisplayText>
									{model.timeline.map((line, i) => (
										<Text key={i} className="text-base text-night-foreground">
											{line}
										</Text>
									))}
								</View>
							) : null}
							{model.chart ? (
								<EvolutionChart
									key={current.from + current.to}
									chart={model.chart}
									point={point}
									select={selectSegment}
									values={values && model.chart.values.length > 0}
									showValues={(v) => {
										setValues(v);
										selectSegment(null);
									}}
								/>
							) : null}
							{model.pending.length ? (
								<View className="gap-2">
									<DisplayText
										className="text-xl text-night-foreground"
										accessibilityRole="header"
									>
										Em aberto
									</DisplayText>
									{model.pending.map(render)}
								</View>
							) : null}
							<View className="gap-3">
								<DisplayText
									className="text-xl text-night-foreground"
									accessibilityRole="header"
								>
									{model.kind === "weekly" ? "Semanas" : "Ocorrências"}
								</DisplayText>
								{point ? (
									<View className="gap-1">
										<Text
											accessibilityLiveRegion="polite"
											className="text-base text-night-foreground"
										>
											{point.label} · {rows.length}{" "}
											{rows.length === 1 ? "registro" : "registros"}
										</Text>
										<Button
											label="Limpar seleção"
											variant="secondary"
											onPress={() => selectSegment(null)}
										/>
									</View>
								) : null}
								<View
									accessibilityRole="radiogroup"
									accessibilityLabel="Filtrar registros"
									className="flex-row flex-wrap gap-2"
								>
									{insightDetailFilters.map((item) => (
										<Choice
											role="radio"
											key={item.id}
											selected={filter === item.id}
											label={item.label}
											onPress={() => {
												setFilter(item.id);
												setLimit(PAGE);
											}}
										/>
									))}
								</View>
								{rows.length ? (
									rows.slice(0, limit).map(render)
								) : (
									<EmptyState
										title={
											filter === "all"
												? "Sem registros no período"
												: "Sem registros com este filtro"
										}
										action={
											filter !== "all" ? (
												<Button
													variant="secondary"
													label="Limpar filtro"
													onPress={() => setFilter("all")}
												/>
											) : undefined
										}
									/>
								)}
								{rows.length > limit ? (
									<Button
										label="Mostrar mais"
										variant="secondary"
										onPress={() => setLimit(limit + PAGE)}
									/>
								) : null}
							</View>
							{week ? (
								<WeeklyOccurrence
									id={id}
									today={today}
									date={week}
									dismiss={() => setWeek(null)}
								/>
							) : null}
						</View>
					);
				}}
			</QueryState>
		</Screen>
	);
}
