import { type Habit, isSupportedSchedule } from "@habits/contracts";
import {
	percentagePointChange,
	addDays,
	formatDayMonthYear,
	parseCalendarDate,
	rescheduleIndex,
	summarizeMergedYear,
} from "@habits/core";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Progress } from "@/components/ui/progress.tsx";
import {
	habitClassification,
	mergedSourceIds,
} from "@/lib/desktop-organization.ts";
import { organizationQuery, insightsFactsQuery } from "@/lib/queries.ts";
import { useServices } from "@/lib/services.ts";
import { useToday, useUserTimeZone } from "@/lib/use-today.ts";
import { insightPeriods } from "./insights-data.ts";

export function InsightsPage() {
	const { api } = useServices();
	const today = useToday();
	const [weeks, setWeeks] = useState<4 | 12>(4);
	const facts = useQuery(insightsFactsQuery(api, today));
	const timeZone = useUserTimeZone();
	const organization = useQuery(organizationQuery(api));
	const pending = facts.isPending || organization.isPending;
	const failed = facts.isError || organization.isError;
	const rows = useMemo(() => {
		const years = Array.from(
			new Set([
				parseCalendarDate(today).year,
				parseCalendarDate(addDays(today, -weeks * 14)).year,
			])
		);
		const data = facts.data;
		if (!data) return [];
		const index = rescheduleIndex(data.reschedules, data.completions);
		const byHabit = new Map<string, typeof data.completions>();
		for (const completion of data.completions) {
			const group = byHabit.get(completion.habit_id) ?? [];
			group.push(completion);
			byHabit.set(completion.habit_id, group);
		}
		const hidden = mergedSourceIds(data.habits, organization.data);
		const byId = new Map(data.habits.map((h) => [h.id, h]));
		const merges = new Map(
			organization.data?.merges.map((m) => [m.primaryId, m])
		);
		return data.habits
			.filter((h) => !hidden.has(h.id))
			.map((habit) => {
				const merge = merges.get(habit.id);
				const participants = [
					habit,
					...(merge?.sourceIds ?? []).flatMap((id) => byId.get(id) ?? []),
				];
				const records = participants.flatMap((h) => byHabit.get(h.id) ?? []);
				return {
					habit,
					...insightPeriods(
						years.flatMap((year) =>
							summarizeMergedYear(
								participants,
								records,
								{
									year,
									today: addDays(today, -1),
									timeZone,
									reschedules: index,
								},
								merge ? [merge] : []
							)
						),
						today,
						weeks
					),
				};
			});
	}, [organization.data, facts.data, today, timeZone, weeks]);
	const routines: Row[] = [];
	const tasks: Row[] = [];
	const unknown: Row[] = [];
	for (const row of rows) {
		const category = habitClassification(row.habit, organization.data);
		if (category === "routine") routines.push(row);
		else if (category === "task") tasks.push(row);
		else unknown.push(row);
	}
	const period = insightPeriods([], today, weeks);
	const format = (date: string) => date.split("-").reverse().join("/");
	return (
		<section
			className="mx-auto flex w-full max-w-2xl flex-col gap-8"
			aria-labelledby="insights-title"
		>
			<header className="flex flex-wrap items-end justify-between gap-4">
				<div>
					<h1 id="insights-title" className="font-display text-4xl font-bold">
						Insights
					</h1>
					<p className="mt-2 text-night-muted">Seu progresso até ontem</p>
				</div>
				<div
					role="group"
					className="flex max-w-full flex-wrap gap-2"
					aria-label="Período"
				>
					<Button
						className="motion-reduce:transition-none aria-pressed:underline underline-offset-4 aria-pressed:hover:bg-night-accent"
						variant={weeks === 4 ? "default" : "outline"}
						aria-pressed={weeks === 4}
						onClick={() => setWeeks(4)}
					>
						4 semanas
					</Button>
					<Button
						className="motion-reduce:transition-none aria-pressed:underline underline-offset-4 aria-pressed:hover:bg-night-accent"
						variant={weeks === 12 ? "default" : "outline"}
						aria-pressed={weeks === 12}
						onClick={() => setWeeks(12)}
					>
						12 semanas
					</Button>
				</div>
			</header>
			<p aria-live="polite" className="text-sm text-night-muted">
				{format(period.from)} a {format(period.to)} · comparação:{" "}
				{format(period.previousFrom)} a {format(period.previousTo)}
			</p>
			{pending ? (
				<p>Carregando insights…</p>
			) : failed ? (
				<div role="alert">
					<p>Não foi possível carregar os insights.</p>
					<Button
						variant="outline"
						onClick={() => {
							void facts.refetch();
							void organization.refetch();
						}}
					>
						Tentar novamente
					</Button>
				</div>
			) : (
				<>
					<InsightGroup title="Rotinas" rows={routines} />
					<InsightGroup title="Tarefas" rows={tasks} />
					{unknown.length > 0 && (
						<InsightGroup title="Sem classificação" rows={unknown} />
					)}
					<p className="text-sm text-night-muted">
						A taxa segue a contagem do mapa. Uma conclusão atrasada conta no dia
						do registro e mantém a falta no dia previsto. As tarefas ficam fora
						da taxa das rotinas.
					</p>
				</>
			)}
		</section>
	);
}

type Row = {
	habit: Habit;
	current: { completed: number; possible: number; ratio: number };
	previous: { completed: number; possible: number; ratio: number };
};
function InsightGroup({ title, rows }: { title: string; rows: Row[] }) {
	const total = (key: "current" | "previous") => {
		const completed = rows.reduce((n, row) => n + row[key].completed, 0);
		const possible = rows.reduce((n, row) => n + row[key].possible, 0);
		return {
			completed,
			possible,
			percent: possible ? Math.round((100 * completed) / possible) : null,
		};
	};
	const now = total("current");
	const prior = total("previous");
	return (
		<section className="flex flex-col gap-3">
			<h2 className="font-display text-xl font-semibold">{title}</h2>
			{now.percent !== null && (
				<div className="flex flex-col gap-2">
					<div className="flex flex-wrap items-baseline gap-x-4">
						<strong className="font-display text-3xl tabular-nums">
							{now.percent}%
						</strong>
						<span>
							{now.completed} de {now.possible} no período
						</span>
						{prior.percent !== null && (
							<span className="text-sm text-night-muted">
								{prior.percent}% no período anterior ·{" "}
								{variation(now.percent, prior.percent)}
							</span>
						)}
					</div>
					<Progress
						aria-label={`Conclusão de ${title.toLowerCase()}`}
						value={now.percent}
					/>
				</div>
			)}
			{rows.length === 0 ? (
				<p className="text-night-muted">Nenhum dado para mostrar.</p>
			) : (
				<div className="overflow-hidden rounded-xl border border-night-border bg-night-surface">
					{rows.map(({ habit, current, previous }) => (
						<div
							key={habit.id}
							className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,auto)] sm:items-center sm:gap-5 border-b border-night-border px-4 py-4 last:border-0"
						>
							<span className="min-w-0 [overflow-wrap:anywhere] font-medium">
								{habit.name}
								<span className="block text-sm font-normal text-night-muted">
									{isSupportedSchedule(habit.schedule) &&
										(habit.schedule.type === "once"
											? "Em " + formatDayMonthYear(habit.schedule.date)
											: habit.schedule.type === "deadline"
												? "Até " + formatDayMonthYear(habit.schedule.due_date)
												: null)}
									{habit.archived_at !== null && " (arquivado)"}
								</span>
							</span>
							<div className="min-w-0 tabular-nums sm:text-right">
								<p>
									{current.possible
										? `${Math.round(current.ratio * 100)}% · ${current.completed} de ${current.possible}`
										: "Nada previsto no período"}
								</p>
								<p className="text-sm text-night-muted">
									{previous.possible
										? `Anterior: ${Math.round(previous.ratio * 100)}% · ${previous.completed} de ${previous.possible}`
										: "Sem dados no período anterior"}
								</p>
								{current.possible > 0 && previous.possible > 0 && (
									<p className="text-sm font-medium text-night-accent-text">
										{variation(
											Math.round(current.ratio * 100),
											Math.round(previous.ratio * 100)
										)}
									</p>
								)}
							</div>
						</div>
					))}
				</div>
			)}
		</section>
	);
}

function variation(current: number, previous: number) {
	const delta = percentagePointChange(current, previous);
	if (!delta) return "Sem variação";
	const points = Math.abs(delta);
	return (
		points +
		" " +
		(points === 1 ? "ponto percentual" : "pontos percentuais") +
		(delta > 0 ? " a mais" : " a menos")
	);
}
