import {
	annualPeriods,
	annualComparison,
	type AnnualSide,
	type HeatmapPeriod,
} from "@habits/core";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Select } from "@/components/ui/select.tsx";
import {
	insightReportQuery,
	isReportInterruption,
} from "@/lib/insight-range.ts";
import { sessionQuery } from "@/lib/queries.ts";
import { useServices } from "@/lib/services.ts";
import { useToday, useUserTimeZone } from "@/lib/use-today.ts";

interface Props {
	period: HeatmapPeriod;
	anchor: string;
	firstYear: number;
	habitIds: readonly string[];
}

export default function AnnualComparison({
	period,
	anchor,
	firstYear,
	habitIds,
}: Props) {
	const today = useToday();
	const [reference, setReference] = useState<number>();
	const [all, setAll] = useState(false);
	const { years, referenceYear, windows, message } = useMemo(
		() => annualPeriods(period, anchor, today, firstYear, reference),
		[period, anchor, today, firstYear, reference]
	);
	return (
		<>
			<div className="flex flex-wrap items-center justify-between gap-2">
				{referenceYear !== null && (
					<label className="flex flex-wrap items-center gap-2 text-sm font-semibold">
						Ano de referência
						<Select
							value={referenceYear}
							onChange={(e) => setReference(Number(e.target.value))}
						>
							{years.map((year) => (
								<option key={year} value={year}>
									{year}
								</option>
							))}
						</Select>
					</label>
				)}
				{habitIds.length > 0 && (
					<Button variant="link" onClick={() => setAll(!all)}>
						{all ? "Usar filtro do mapa" : "Limpar filtro da comparação"}
					</Button>
				)}
			</div>
			{windows ? (
				<Report windows={windows} today={today} ids={all ? [] : habitIds} />
			) : (
				<p role="status">{message}</p>
			)}
		</>
	);
}

function Report({
	windows,
	today,
	ids,
}: {
	windows: NonNullable<ReturnType<typeof annualPeriods>["windows"]>;
	today: string;
	ids: readonly string[];
}) {
	const { api, auth } = useServices();
	const timeZone = useUserTimeZone();
	const { data: user } = useQuery({ ...sessionQuery(auth), enabled: false });
	const query = useQuery({
		...insightReportQuery(
			api,
			user?.id ?? "",
			timeZone,
			today,
			windows.current,
			windows.previous
		),
		enabled: !!user,
	});
	const result = useMemo(() => {
		const data = query.data;
		return data?.previous &&
			(!query.isError || isReportInterruption(query.error))
			? annualComparison(
					{ current: data.current, previous: data.previous },
					windows,
					{ today, timeZone, habitIds: ids }
				)
			: null;
	}, [query.data, query.error, query.isError, windows, today, timeZone, ids]);
	if (!user) return <p role="alert">Entre novamente para comparar os anos.</p>;
	if (query.isPending)
		return (
			<p role="status" className="min-h-48">
				Carregando comparação…
			</p>
		);
	return (
		<>
			{query.isError && (
				<div role="alert">
					Não foi possível atualizar a comparação.{" "}
					<Button variant="link" onClick={() => void query.refetch()}>
						Tentar novamente
					</Button>
				</div>
			)}
			{!result ? (
				!query.isError && (
					<p role="status">A comparação exige uma atualização do servidor.</p>
				)
			) : (
				<div className="grid gap-5 text-sm tabular-nums [overflow-wrap:anywhere]">
					<div role="status" className="grid gap-1">
						<p className="font-semibold">{result.selection}</p>
						{result.warnings.map((line, i) => (
							<p key={i} className="text-night-muted">
								{line}
							</p>
						))}
					</div>
					{result.sections.map((section) => (
						<section key={section.id} className="grid gap-2">
							<h3 className="text-base font-semibold">{section.title}</h3>
							<div className="grid gap-2 sm:grid-cols-2">
								<Side side={section.current} />
								<Side side={section.previous} />
							</div>
							{section.changes.map((line, i) => (
								<p key={i} className="font-semibold text-night-accent-text">
									{line}
								</p>
							))}
							{section.warning && (
								<p className="text-night-muted">{section.warning}</p>
							)}
						</section>
					))}
				</div>
			)}
		</>
	);
}

function Side({ side }: { side: AnnualSide }) {
	return (
		<div className="min-w-0 rounded-lg bg-night-surface-raised p-3">
			<h4 className="font-semibold">{side.label}</h4>
			<p className="my-1 font-display text-xl font-semibold">{side.summary}</p>
			{side.notes.map((line, i) => (
				<p key={i} className="text-night-muted">
					{line}
				</p>
			))}
			{side.details.length > 0 && (
				<details>
					<summary className="min-h-touch cursor-pointer py-3 font-semibold text-night-accent-text">
						Composição<span className="sr-only"> de {side.label}</span>
					</summary>
					<ul className="grid gap-2">
						{side.details.map((line, i) => (
							<li key={i}>{line}</li>
						))}
					</ul>
				</details>
			)}
		</div>
	);
}
