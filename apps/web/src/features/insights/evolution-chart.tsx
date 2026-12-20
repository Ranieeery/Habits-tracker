import type { InsightSeries, InsightPoint } from "@habits/core";
import { useRef } from "react";
import { Button } from "@/components/ui/button.tsx";

export interface ChartSelection {
	seriesId: string;
	from: string;
	to: string;
}

export function EvolutionChart({
	series,
	values,
	hasValues,
	point,
	onMode,
	onSelect,
}: {
	series: readonly InsightSeries[];
	values: boolean;
	hasValues: boolean;
	point: InsightPoint | null;
	onMode: (values: boolean) => void;
	onSelect: (point: ChartSelection | null) => void;
}) {
	const active = useRef<HTMLButtonElement>(null);
	return (
		<section
			aria-label="Evolução"
			className="grid min-w-0 gap-3 text-sm tabular-nums [overflow-wrap:anywhere]"
		>
			{hasValues && (
				<div
					role="group"
					aria-label="Indicador"
					className="flex flex-wrap gap-1"
				>
					{["Cumprimento", "Valores"].map((label, i) => (
						<Button
							key={label}
							variant="ghost"
							className="px-3 underline-offset-4 aria-pressed:bg-night-surface-raised aria-pressed:text-night-accent-text aria-pressed:underline"
							aria-pressed={values === Boolean(i)}
							onClick={() => onMode(Boolean(i))}
						>
							{label}
						</Button>
					))}
				</div>
			)}
			{series.map((s) => (
				<div key={s.id} className="grid gap-1">
					<h3 className="text-base font-semibold">{s.title}</h3>
					<p>{s.summary}</p>
					{s.notes.map((note) => (
						<p key={note} className="text-night-muted">
							{note}
						</p>
					))}
					{s.points.length > 0 && (
						<ul
							aria-label={s.title}
							data-scrollbar="night"
							className={
								s.points.length > 6
									? "mt-1 max-h-96 space-y-1 overflow-y-auto p-1"
									: "mt-1 space-y-1 p-1"
							}
						>
							{s.points.map((p) => (
								<li key={p.from + p.to}>
									<button
										type="button"
										ref={p === point ? active : null}
										aria-pressed={p === point}
										className="grid min-h-touch w-full gap-1 rounded-md border border-transparent px-2 py-2 text-left hover:bg-night-surface-raised aria-pressed:border-night-accent-text aria-pressed:bg-night-surface-raised"
										onClick={() =>
											onSelect(
												p === point
													? null
													: { seriesId: s.id, from: p.from, to: p.to }
											)
										}
									>
										<span className="flex flex-wrap justify-between gap-x-2">
											<span className="text-night-muted">{p.label}</span>
											<strong>{p.text}</strong>
										</span>
										{p.ratio === null ? (
											<span
												aria-hidden
												className="my-0.5 border-t border-dashed border-night-border-strong"
											/>
										) : (
											<span
												aria-hidden
												className="h-1.5 rounded-full bg-night-border"
											>
												<span
													className="block h-full rounded-full bg-night-accent-text"
													style={{ width: p.ratio * 100 + "%" }}
												/>
											</span>
										)}
										{p.notes.map((note) => (
											<span key={note} className="text-night-muted">
												{note}
											</span>
										))}
									</button>
								</li>
							))}
						</ul>
					)}
				</div>
			))}
			<div className="flex flex-wrap items-center justify-between gap-x-2 text-night-muted">
				<p role="status">
					{point
						? "Trecho selecionado · " + point.label
						: "Selecione uma barra para filtrar a lista."}
				</p>
				{point && (
					<Button
						variant="link"
						onClick={() => {
							active.current?.focus();
							onSelect(null);
						}}
					>
						Limpar seleção
					</Button>
				)}
			</div>
		</section>
	);
}
