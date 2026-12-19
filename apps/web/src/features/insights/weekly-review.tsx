import {
	formatDayMonthYear,
	reviewPeriod,
	weeklyReview,
	type ReviewRow,
} from "@habits/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { insightReportQuery } from "@/lib/insight-range.ts";
import { queryKeys } from "@/lib/queries.ts";
import { useServices } from "@/lib/services.ts";
import { useToday, useUserTimeZone } from "@/lib/use-today.ts";
import { DayDialog, WeekLink } from "./insight-detail.tsx";

const weekdays = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

export default function WeeklyReview() {
	const today = useToday(),
		timeZone = useUserTimeZone();
	const [selection, select] = useState<string>();
	const { week, previous, next, current } = reviewPeriod(today, selection);
	const { api } = useServices();
	const user = useQueryClient().getQueryData<{ id: string }>(queryKeys.session);
	const report = useQuery({
		...insightReportQuery(api, user?.id ?? "", timeZone, today, current),
		enabled: !!user,
	});
	const review = useMemo(
		() =>
			report.data &&
			weeklyReview(report.data.current, {
				today,
				timeZone,
				anchor: week.from,
			}),
		[report.data, today, timeZone, week.from]
	);
	return (
		<>
			<div className="flex flex-wrap items-center justify-between gap-1">
				<Button
					variant="outline"
					size="icon"
					aria-label="Semana anterior"
					disabled={!previous}
					onClick={() => previous && select(previous)}
				>
					<ChevronLeft aria-hidden />
				</Button>
				<p
					className="flex-1 text-center text-sm font-semibold tabular-nums"
					aria-live="polite"
				>
					{formatDayMonthYear(week.from)} a {formatDayMonthYear(week.end)}
					{week.open && (
						<span className="block text-night-accent-text">Em andamento</span>
					)}
				</p>
				<Button
					variant="outline"
					size="icon"
					aria-label="Próxima semana"
					disabled={!next}
					onClick={() => next && select(next)}
				>
					<ChevronRight aria-hidden />
				</Button>
				<Button
					variant="ghost"
					className="ml-auto"
					disabled={week.open}
					onClick={() => select("current")}
				>
					Semana atual
				</Button>
			</div>
			{!user ? (
				<p role="alert">Entre novamente para consultar a revisão.</p>
			) : report.isPending ? (
				<p role="status">Carregando revisão…</p>
			) : report.isError ? (
				<div role="alert">
					Não foi possível carregar a revisão.{" "}
					<Button variant="link" onClick={() => void report.refetch()}>
						Tentar novamente
					</Button>
				</div>
			) : !review ? (
				<p role="status">
					A revisão semanal requer uma atualização do servidor.
				</p>
			) : (
				<ReviewBody key={week.from} review={review} today={today} />
			)}
		</>
	);
}

function ReviewBody({
	review,
	today,
}: {
	review: ReturnType<typeof weeklyReview>;
	today: string;
}) {
	const [selected, select] = useState<{ date: string; id?: string }>();
	const {
		week,
		days,
		planned,
		missed,
		registeredMisses,
		recoveries,
		earlierRecoveries,
		excused,
		movedOut,
		goals,
		weekly,
	} = review;
	const current = days.find((day) => day.date === today);
	const active = days.find((day) => day.date === selected?.date);
	function group(title: string, rows: ReviewRow[], summary?: string) {
		return (
			<section className="border-t border-night-border pt-4">
				<h3 className="font-semibold">
					{title} · {rows.length}
				</h3>
				{summary && <p className="text-sm text-night-muted">{summary}</p>}
				<ul className="divide-y divide-night-border">
					{rows.map((row, i) => {
						const trigger = (
							<button
								type="button"
								className="grid min-h-touch w-full gap-1 rounded-md px-1 py-3 text-left text-sm hover:bg-night-surface-raised [overflow-wrap:anywhere]"
								onClick={
									row.weekly
										? undefined
										: () => select({ date: row.date, id: row.habitId })
								}
							>
								<Row row={row} />
							</button>
						);
						return (
							<li key={row.habitId + row.date + i}>
								{row.weekly ? (
									<WeekLink
										id={row.habitId}
										today={today}
										date={row.date}
										trigger={trigger}
									/>
								) : (
									trigger
								)}
							</li>
						);
					})}
				</ul>
			</section>
		);
	}
	return (
		<>
			<section className="rounded-xl bg-night-surface-raised p-3 tabular-nums">
				<h3 className="text-sm font-semibold">
					{week.open ? "Planejado até ontem" : "Planejado"}
				</h3>
				<p className="font-display text-2xl font-bold">{planned}</p>
				<div className="mt-3 grid grid-cols-4 gap-1 sm:grid-cols-7">
					{days.map(({ date, score }, i) => {
						const text = date === today ? "Hoje" : score;
						return (
							<button
								className="grid min-h-touch min-w-touch gap-1 rounded-md py-2 text-sm enabled:hover:bg-night-surface disabled:text-night-muted"
								key={date}
								type="button"
								aria-label={
									weekdays[i] +
									", " +
									formatDayMonthYear(date) +
									", " +
									(date > today
										? "Futuro"
										: text === "—"
											? "Sem previsão"
											: text)
								}
								onClick={() => select({ date })}
								disabled={date > today}
							>
								<span className="text-night-muted">{weekdays[i]}</span>
								<span className="font-semibold [overflow-wrap:anywhere]">
									{text}
								</span>
							</button>
						);
					})}
				</div>
			</section>
			{current &&
				group(
					"Hoje",
					current.rows,
					current.rows.length
						? "Fora do balanço até o fim do dia."
						: "Sem obrigações diárias"
				)}
			{group(
				"Sem cumprir",
				missed,
				registeredMisses
					? registeredMisses === 1
						? "1 falta registrada"
						: registeredMisses + " faltas registradas"
					: undefined
			)}
			{group(
				"Recuperações",
				recoveries,
				recoveries.length
					? recoveries.length -
							earlierRecoveries +
							" da própria semana · " +
							earlierRecoveries +
							" de semanas anteriores"
					: undefined
			)}
			{excused.length > 0 && group("Dispensas", excused)}
			{movedOut.length > 0 && group("Adiadas para outra semana", movedOut)}
			{group("Metas semanais", goals, weekly)}
			{active && (
				<DayDialog
					date={active.date}
					today={today}
					{...(selected?.id && { id: selected.id })}
					close={() => select(undefined)}
				>
					{active.rows.length > 0 && (
						<details>
							<summary className="min-h-touch cursor-pointer py-3 font-semibold text-night-accent-text">
								Ocorrências da revisão ({active.rows.length})
							</summary>
							<ul className="divide-y divide-night-border">
								{active.rows.map((row, i) => (
									<li
										key={i}
										className="grid gap-1 py-2 text-sm [overflow-wrap:anywhere]"
									>
										<Row row={row} />
									</li>
								))}
							</ul>
						</details>
					)}
				</DayDialog>
			)}
		</>
	);
}

function Row({ row }: { row: ReviewRow }) {
	return (
		<>
			<span className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
				<span className="font-semibold text-night-accent-text">{row.name}</span>
				<span>{row.result}</span>
			</span>
			<span className="text-night-muted">
				{[row.label, ...row.notes].join(" · ")}
			</span>
		</>
	);
}
