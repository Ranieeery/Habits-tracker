import { GOAL_QUANTITY_SCALE, type WeeklyGoal } from "@habits/contracts";
import { addDays, diffInDays } from "./dates.ts";
import type { InsightDetailPeriod } from "./insight-detail.ts";
import type { InsightMetrics } from "./insight-metrics.ts";
import { insightBuckets } from "./insight-periods.ts";
import { formatDayMonthYear } from "./schedule-text.ts";
import type { DateWindow } from "./window.ts";

export interface InsightPoint extends DateWindow {
	label: string;
	text: string;
	notes: string[];
	/** Compliance fraction or volume relative to the largest comparable bucket. */
	ratio: number | null;
}
export interface InsightSeries {
	id: string;
	title: string;
	summary: string;
	notes: string[];
	points: InsightPoint[];
}
export interface InsightChart {
	compliance: InsightSeries;
	values: InsightSeries[];
}

interface Sample {
	date: string;
	done: boolean;
	goal: WeeklyGoal | null;
	total: number;
	later: boolean;
}
type Quantitative = Sample & { goal: WeeklyGoal };

function label({ from, to }: DateWindow) {
	return from === to
		? formatDayMonthYear(from)
		: formatDayMonthYear(from) + " a " + formatDayMonthYear(to);
}
function fraction(done: number, possible: number) {
	return possible
		? done + "/" + possible + " · " + Math.round((100 * done) / possible) + "%"
		: "Sem dados";
}
function unit(goal: WeeklyGoal, amount: number) {
	switch (goal.type) {
		case "quantity":
			return goal.unit;
		case "duration":
			return "min";
		case "days":
			return amount === 1 ? "dia" : "dias";
		case "sessions":
			return amount === 1 ? "sessão" : "sessões";
	}
}
function value(raw: number, goal: WeeklyGoal, average = false) {
	const amount = goal.type === "quantity" ? raw / GOAL_QUANTITY_SCALE : raw;
	const digits = average && amount >= 1 ? 1 : 3;
	const number =
		amount > 0 && amount < 0.001
			? "< 0,001"
			: amount.toLocaleString("pt-BR", { maximumFractionDigits: digits });
	return number + " " + unit(goal, amount);
}
function targets(samples: Sample[]) {
	const changes: { date: string; target: string }[] = [];
	for (const { goal, date } of samples) {
		const target = goal ? value(goal.target, goal) : "Concluir";
		if (changes.at(-1)?.target !== target) changes.push({ date, target });
	}
	if (changes.length === 1 && !samples[0]?.goal) return [];
	return changes.map(({ date, target }) =>
		changes.length === 1
			? "Meta · " + target
			: "Meta em " + formatDayMonthYear(date) + " · " + target
	);
}

const laterNote = "Inclui valor recuperado depois do período";
function sum(samples: Quantitative[]) {
	return samples.reduce((total, sample) => total + sample.total, 0);
}
function volume(
	samples: Quantitative[],
	windows: DateWindow[],
	weekly: boolean,
	split: boolean
): InsightSeries {
	const first = samples[0]!,
		last = samples[samples.length - 1]!;
	const goal = first.goal;
	const possible = samples.length;
	const total = sum(samples);
	const basis = weekly ? "semana" : "ocorrência";
	const notes = [
		"Média de " + value(total / possible, goal, true) + " por " + basis,
		"Cobertura " +
			samples.filter((item) => item.total > 0).length +
			"/" +
			possible,
		"Cumprimento " +
			fraction(samples.filter((item) => item.done).length, possible),
	];
	if (samples.some((item) => item.later)) notes.push(laterNote);
	const buckets = windows
		.filter((w) => !split || (w.to >= first.date && w.from <= last.date))
		.map((w) => {
			// Don't overlap different units within one calendar bucket.
			const from =
				split && !weekly && first.date > w.from ? first.date : w.from;
			const to = split && !weekly && last.date < w.to ? last.date : w.to;
			const group = samples.filter((s) => s.date >= from && s.date <= to);
			return { from, to, group, amount: sum(group) };
		});
	const max = Math.max(0, ...buckets.map((b) => b.amount));
	if (max && buckets.length > 1)
		notes.push("Barra cheia · maior total da série (" + value(max, goal) + ")");
	return {
		id: JSON.stringify([goal.type, unit(goal, 0), first.date]),
		title:
			"Valores por " +
			basis +
			" · " +
			unit(goal, 0) +
			(split ? " · " + label({ from: first.date, to: last.date }) : ""),
		summary: value(total, goal),
		notes,
		points: buckets.map(({ from, to, group, amount }) => {
			const notes = targets(group);
			if (group.length)
				notes.push(
					"Cobertura " +
						group.filter((s) => s.total > 0).length +
						"/" +
						group.length
				);
			if (group.some((s) => s.later)) notes.push(laterNote);
			return {
				from,
				to,
				label: label({ from, to }),
				notes,
				text: group.length ? value(amount, goal) : "Sem dados",
				ratio: !group.length ? null : max ? amount / max : 0,
			};
		}),
	};
}

/** Use the already resolved obligations. Recoveries add activity but never
 * create another opportunity or a second copy of the original balance. */
export function insightChart(
	metrics: InsightMetrics,
	window: DateWindow,
	period: InsightDetailPeriod,
	today: string,
	weekly: boolean,
	task: boolean
): InsightChart | null {
	const to = window.to < today ? window.to : addDays(today, -1);
	if (to < window.from) return null;
	const days = diffInDays(window.from, to) + 1;
	const kind =
		typeof period === "number"
			? "rolling"
			: (period.kind ??
				(days <= 31 ? "month" : days <= 92 ? "quarter" : "year"));
	const windows: DateWindow[] = weekly
		? metrics.weeks
				.filter((w) => w.summary.end <= to)
				.map(({ summary }) => ({ from: summary.start, to: summary.end }))
				.reverse()
		: insightBuckets({ from: window.from, to }, kind);
	const samples: Sample[] = weekly
		? metrics.weeks
				.filter((w) => w.summary.outcome !== null)
				.map(({ summary, goal }) => ({
					date: summary.end,
					goal,
					done: summary.outcome === "met",
					total: summary.total,
					later: false,
				}))
		: metrics.occurrences
				.filter(
					(row) => row.date <= to && row.counted && row.status !== "recovered"
				)
				.map((row) => ({
					date: row.date,
					goal: row.goal.type === "binary" ? null : row.goal,
					done: row.done,
					total: row.total ?? 0,
					later: row.includesLaterProgress,
				}));
	samples.sort((a, b) => a.date.localeCompare(b.date));
	const groups: Quantitative[][] = [];
	let previous = "";
	for (const sample of samples) {
		const goal = sample.goal;
		if (!goal) {
			previous = "";
			continue;
		}
		const key = JSON.stringify([goal.type, unit(goal, 0)]);
		if (key !== previous) groups.push([]);
		groups[groups.length - 1]!.push({ ...sample, goal });
		previous = key;
	}
	if (!windows.length || (task && samples.length <= 1 && !groups.length))
		return null;
	const buckets =
		task && samples.length === 1
			? [{ from: samples[0]!.date, to: samples[0]!.date }]
			: windows;
	const rate = weekly ? metrics.weekly : metrics.planned;
	return {
		compliance: {
			id: "compliance",
			title: weekly ? "Cumprimento semanal" : "Cumprimento no prazo",
			summary: fraction(rate.completed, rate.possible),
			notes: weekly
				? ["Somente semanas completas e elegíveis."]
				: ["Recuperações não alteram o cumprimento no prazo."],
			points: buckets.map(({ from, to }) => {
				const group = samples.filter((s) => s.date >= from && s.date <= to);
				const notes = targets(group);
				if (weekly && !group.length) notes.push("Semana fora da taxa");
				const done = group.filter((s) => s.done).length;
				return {
					from,
					to,
					label: label({ from, to }),
					text: fraction(done, group.length),
					ratio: group.length ? done / group.length : null,
					notes,
				};
			}),
		},
		values: groups.map((group) =>
			volume(group, buckets, weekly, groups.length > 1)
		),
	};
}
