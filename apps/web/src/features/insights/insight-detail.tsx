import type { InsightFacts } from "@habits/contracts";
import {
	addDays,
	buildYearGrid,
	filterInsightRows,
	formatDayMonthYear,
	habitClassification,
	insightDetail,
	insightDetailFilters,
	insightDetailWindows,
	insightMetrics,
	parseCalendarDate,
	weeklyMap,
	weeklyMapGrid,
	type DateWindow,
	type InsightDetailFilter,
	type InsightDetailPeriod,
	type InsightDetailRow,
} from "@habits/core";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import {
	Dialog,
	DialogContent,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog.tsx";
import { insightReportQuery } from "@/lib/insight-range.ts";
import { organizationQuery, sessionQuery } from "@/lib/queries.ts";
import { useServices } from "@/lib/services.ts";
import { useToday, useUserTimeZone } from "@/lib/use-today.ts";
import { DayView } from "../day/day-view.tsx";
import { HeatmapGrid } from "../heatmap/heatmap-grid.tsx";
import { WeeklyCard } from "../weekly/weekly-section.tsx";
import { useWeeklyRange } from "../weekly/use-weekly.ts";
import { EvolutionChart, type ChartSelection } from "./evolution-chart.tsx";

function rangeLabel(range: DateWindow) {
	return formatDayMonthYear(range.from) + " a " + formatDayMonthYear(range.to);
}

export default function InsightDetail({
	id,
	initial,
}: {
	id: string;
	initial: InsightDetailPeriod;
}) {
	const { api, auth } = useServices();
	const { data: user } = useQuery({ ...sessionQuery(auth), enabled: false });
	const today = useToday(),
		timeZone = useUserTimeZone();
	const [period, setPeriod] = useState(initial);
	const [filter, setFilter] = useState<InsightDetailFilter>("all");
	const [values, setValues] = useState(false);
	const [selection, select] = useState<ChartSelection | null>(null);
	const { current, previous } = insightDetailWindows(period, today);
	const report = useQuery({
		...insightReportQuery(
			api,
			user?.id ?? "",
			timeZone,
			today,
			current,
			previous ?? undefined,
			true
		),
		enabled: !!user,
	});
	const organization = useQuery(organizationQuery(api));
	const model = useMemo(() => {
		if (!report.data) return null;
		const habit = report.data.current.habits.find((h) => h.id === id);
		const classification = habit
			? habitClassification(habit, organization.data)
			: null;
		return insightDetail(report.data, {
			habitId: id,
			today,
			timeZone,
			period,
			...(classification && { classification }),
		});
	}, [id, today, timeZone, period, organization.data, report.data]);
	const through = current.to === today ? addDays(today, -1) : current.to;
	const chart = model?.chart;
	const showValues = values && !!chart?.values.length;
	const series = !chart ? [] : showValues ? chart.values : [chart.compliance];
	const point = series
		.find((s) => s.id === selection?.seriesId)
		?.points.find((p) => p.from === selection?.from && p.to === selection.to);
	const rows = model
		? filterInsightRows(model.rows, filter, point ?? null)
		: [];
	const periods: InsightDetailPeriod[] =
		typeof initial === "object" ? [initial, 4, 12] : [4, 12];
	return (
		<>
			<div
				role="group"
				aria-label="Período da evolução"
				className="flex flex-wrap gap-1"
			>
				{periods.map((p) => (
					<Button
						key={String(p)}
						variant="ghost"
						className="px-3 aria-pressed:bg-night-surface-raised aria-pressed:text-night-accent-text aria-pressed:underline underline-offset-4"
						aria-pressed={
							typeof p === "object" ? typeof period === "object" : period === p
						}
						onClick={() => {
							setPeriod(p);
							setFilter("all");
							select(null);
						}}
					>
						{typeof p === "object" ? "Período do mapa" : p + " semanas"}
					</Button>
				))}
			</div>
			{!user ? (
				<p role="alert">Entre novamente para consultar a evolução.</p>
			) : report.isPending ? (
				<p role="status">Carregando evolução…</p>
			) : report.isError ? (
				<div role="alert">
					<p>Não foi possível carregar o período completo.</p>
					<Button variant="outline" onClick={() => void report.refetch()}>
						Tentar novamente
					</Button>
				</div>
			) : !report.data ? (
				<p role="status">Evolução indisponível nesta versão do servidor.</p>
			) : !model ? (
				<p role="status">Hábito indisponível nesta conta.</p>
			) : (
				<>
					<div className="grid gap-1 text-sm text-night-muted [overflow-wrap:anywhere]">
						<p>
							{model.kind === "weekly"
								? "Meta semanal"
								: model.kind === "task"
									? "Tarefa"
									: "Rotina"}{" "}
							· {model.status}
						</p>
						<p>{model.rule}</p>
						{model.changes.length > 0 && (
							<details>
								<summary className="min-h-touch cursor-pointer py-3 font-semibold text-night-accent-text">
									{model.changes[0]}
								</summary>
								{model.changes.slice(1).map((line) => (
									<p key={line}>{line}</p>
								))}
							</details>
						)}
					</div>
					<section
						className="rounded-xl bg-night-surface-raised p-4 tabular-nums"
						aria-live="polite"
					>
						<h3 className="text-sm font-semibold">{model.summaryLabel}</h3>
						<p className="mt-1 font-display text-2xl font-bold">
							{model.current}
						</p>
						<p className="text-sm text-night-muted">
							{through < current.from
								? "Ainda não há dias encerrados"
								: rangeLabel({ ...current, to: through })}
						</p>
						{previous && !report.data.previous && (
							<div role="alert" className="mt-3 text-sm">
								<p>Não foi possível carregar o período anterior.</p>
								<Button
									variant="link"
									disabled={report.isFetching}
									onClick={() => void report.refetch()}
								>
									Tentar novamente
								</Button>
							</div>
						)}
						{previous && report.data.previous && (
							<div className="mt-3 border-t border-night-border-strong pt-3 text-sm">
								<p>
									Anterior · {model.previous}
									{model.change && (
										<strong className="ml-2 text-night-accent-text">
											· {model.change}
										</strong>
									)}
								</p>
								<p className="text-night-muted">{rangeLabel(previous)}</p>
							</div>
						)}
					</section>
					{model.timeline.length > 0 && (
						<section>
							<h3 className="font-semibold">Linha do tempo</h3>
							<ol className="mt-2 space-y-2 border-l border-night-border-strong pl-4 text-sm text-night-muted">
								{model.timeline.map((line) => (
									<li key={line}>{line}</li>
								))}
							</ol>
						</section>
					)}
					{chart && (
						<EvolutionChart
							series={series}
							point={point ?? null}
							hasValues={chart.values.length > 0}
							values={showValues}
							onMode={(value) => {
								if (value !== showValues) select(null);
								setValues(value);
							}}
							onSelect={select}
						/>
					)}
					<Dialog>
						<DialogTrigger asChild>
							<Button variant="outline">Ver no mapa</Button>
						</DialogTrigger>
						<DialogContent
							aria-describedby={undefined}
							className="grid-cols-[minmax(0,1fr)] sm:max-w-4xl"
						>
							<DialogTitle className="pr-8 [overflow-wrap:anywhere]">
								Mapa · {model.name}
							</DialogTitle>
							<DetailMap
								facts={report.data.current}
								range={current}
								id={id}
								today={today}
								timeZone={timeZone}
							/>
						</DialogContent>
					</Dialog>
					{model.pending.length > 0 && (
						<section>
							<h3 className="font-semibold">Em aberto</h3>
							<DetailRows rows={model.pending} id={id} today={today} />
						</section>
					)}
					<section className="grid gap-2">
						<h3 className="font-semibold">
							{model.kind === "weekly" ? "Semanas" : "Ocorrências"}
						</h3>
						<div
							role="group"
							aria-label="Filtrar resultados"
							className="flex flex-wrap gap-1"
						>
							{insightDetailFilters.map((item) => (
								<Button
									key={item.id}
									size="sm"
									variant="ghost"
									aria-pressed={filter === item.id}
									className="aria-pressed:bg-night-surface-raised aria-pressed:text-night-accent-text aria-pressed:underline underline-offset-4"
									onClick={() => setFilter(item.id)}
								>
									{item.label}
								</Button>
							))}
						</div>
						{rows.length ? (
							<DetailRows rows={rows} id={id} today={today} />
						) : (
							<p className="text-sm text-night-muted" role="status">
								{filter === "all"
									? "Sem resultados encerrados neste período."
									: "Nenhum resultado com este filtro."}
							</p>
						)}
					</section>
				</>
			)}
		</>
	);
}

function DetailRows({
	rows,
	id,
	today,
}: {
	rows: readonly InsightDetailRow[];
	id: string;
	today: string;
}) {
	const [date, select] = useState<string>();
	return (
		<>
			<ul className="divide-y divide-night-border">
				{rows.map((row) => {
					const button = (
						<button
							type="button"
							className="grid w-full min-h-touch gap-1 rounded-md px-2 py-3 text-left text-sm [overflow-wrap:anywhere] hover:bg-night-surface-raised"
							onClick={row.weekly ? undefined : () => select(row.date)}
						>
							<span className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
								<span className="font-semibold text-night-accent-text">
									{row.label}
								</span>
								<span>{row.result}</span>
							</span>
							{row.notes.map((note) => (
								<span key={note} className="text-night-muted">
									{note}
								</span>
							))}
						</button>
					);
					return (
						<li key={row.date}>
							{row.weekly ? (
								<WeekLink
									id={id}
									today={today}
									date={row.date}
									trigger={button}
								/>
							) : (
								button
							)}
						</li>
					);
				})}
			</ul>
			{date && (
				<DayDialog
					date={date}
					today={today}
					id={id}
					close={() => select(undefined)}
				/>
			)}
		</>
	);
}

export function WeekLink({
	id,
	today,
	date,
	trigger,
}: {
	id: string;
	today: string;
	date: string;
	trigger: React.ReactElement;
}) {
	const feed = useWeeklyRange("1900-01-07", "9999-12-25", id);
	const routine = feed.data?.routines[0];
	if (!routine || !feed.data)
		return feed.isPending ? (
			<p>Carregando semana…</p>
		) : (
			<Button variant="link" onClick={() => void feed.refetch()}>
				Recarregar semana
			</Button>
		);
	return (
		<WeeklyCard
			{...feed.data}
			routine={routine}
			today={today}
			date={date}
			trigger={trigger}
		/>
	);
}

export function DayDialog({
	date,
	today,
	id,
	close,
	children,
}: {
	date: string;
	today: string;
	id?: string;
	close: () => void;
	children?: React.ReactNode;
}) {
	const [trigger] = useState(() => document.activeElement);
	return (
		<Dialog
			open
			onOpenChange={(v) => {
				if (!v) close();
			}}
		>
			<DialogContent
				aria-describedby={undefined}
				onCloseAutoFocus={(event) => {
					if (trigger instanceof HTMLElement && trigger.isConnected) {
						event.preventDefault();
						trigger.focus({ preventScroll: true });
					}
				}}
				className="grid-cols-[minmax(0,1fr)] sm:max-w-lg"
			>
				<DialogTitle className="pr-8">{formatDayMonthYear(date)}</DialogTitle>
				{children}
				<DayView
					key={date}
					date={date}
					today={today}
					highlightedHabits={id ? [id] : []}
					showUpcoming={false}
					actions
				/>
			</DialogContent>
		</Dialog>
	);
}

function DetailMap({
	facts,
	id,
	today,
	timeZone,
	range,
}: {
	facts: InsightFacts;
	id: string;
	today: string;
	timeZone: string;
	range: DateWindow;
}) {
	const [date, select] = useState<string>();
	const interval = {
		year: parseCalendarDate(range.to).year,
		start: range.from,
		end: range.to,
		label: rangeLabel(range),
		previous: null,
		next: null,
	};
	const { days } = insightMetrics(facts, {
		...range,
		today,
		timeZone,
		habitIds: [id],
	});
	const grid = weeklyMapGrid(
		buildYearGrid({
			year: interval.year,
			today,
			interval,
			summary: days.map((d) => ({
				date: d.date,
				completed: d.activity.completed,
				possible: d.activity.possible,
			})),
			filteredHabit: facts.habits.find((h) => h.id === id),
		}),
		weeklyMap(
			{ routines: facts.weeklyRoutines, entries: facts.weeklyEntries },
			[id]
		)
	);
	return (
		<>
			<p className="text-sm text-night-muted">{interval.label}</p>
			<HeatmapGrid grid={grid} label={interval.label} onSelect={select} />
			{date && (
				<DayDialog
					date={date}
					today={today}
					id={id}
					close={() => select(undefined)}
				/>
			)}
		</>
	);
}
