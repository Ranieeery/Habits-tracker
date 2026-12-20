import { GOAL_QUANTITY_SCALE, type InsightFacts } from "@habits/contracts";
import { diffInDays, parseCalendarDate, weekdayOf } from "./dates.ts";
import { heatmapPeriod, type HeatmapPeriod } from "./heatmap.ts";
import { compareInsightMetrics } from "./insight-comparison.ts";
import {
	insightMetrics,
	type InsightMetrics,
	type InsightValue,
} from "./insight-metrics.ts";
import { calendarInsightPeriods } from "./insight-periods.ts";
import { formatDayMonthYear } from "./schedule-text.ts";
import type { DateWindow } from "./window.ts";

type Windows = { current: DateWindow; previous: DateWindow };
export interface AnnualSide {
	label: string;
	summary: string;
	notes: string[];
	details: string[];
}
export interface AnnualSection {
	id: string;
	title: string;
	current: AnnualSide;
	previous: AnnualSide;
	changes: string[];
	warning: string | null;
}
export interface AnnualComparison {
	selection: string;
	warnings: string[];
	sections: AnnualSection[];
}

export function annualPeriods(
	kind: HeatmapPeriod,
	anchor: string,
	today: string,
	firstYear: number,
	referenceYear?: number
) {
	const { year } = parseCalendarDate(anchor);
	const years = Array.from(
		{ length: year - Math.max(1970, firstYear) },
		(_, i) => year - i - 1
	);
	const reference =
		referenceYear && years.includes(referenceYear)
			? referenceYear
			: (years[0] ?? null);
	const periods =
		reference &&
		heatmapPeriod(kind, anchor, anchor, { first: year, last: year }).start <=
			today
			? calendarInsightPeriods(kind, anchor, today, reference)
			: null;
	const window = ({ from, to }: DateWindow) => ({ from, to });
	const windows = periods
		? { current: window(periods.current), previous: window(periods.previous) }
		: null;
	const message = windows
		? null
		: reference === null
			? "Não há histórico de anos anteriores."
			: "Ainda não há dias encerrados";
	return { years, referenceYear: reference, windows, message };
}

function dayCount(count: number) {
	return count + (count === 1 ? " dia" : " dias");
}
function calendar({ from, to }: DateWindow) {
	const days = diffInDays(from, to) + 1;
	const saturdays = Math.floor((days + weekdayOf(from)) / 7);
	return {
		days,
		saturdays,
		label: formatDayMonthYear(from) + " a " + formatDayMonthYear(to),
	};
}
type Rate = Pick<InsightValue, "completed" | "possible">;
function rate({ completed, possible }: Rate) {
	return possible
		? completed +
				"/" +
				possible +
				" · " +
				Math.round((completed / possible) * 100) +
				"%"
		: "Sem dados";
}
function signed(n: number) {
	return (n > 0 ? "+" : "") + n;
}
function points(n: number | null) {
	return n === null ? [] : [signed(n) + " p.p."];
}
function amount(value: InsightValue, raw: number, average = false) {
	const n = value.mode === "quantity" ? raw / GOAL_QUANTITY_SCALE : raw;
	const unit =
		value.unit ??
		(value.mode === "duration"
			? "min"
			: value.mode === "days"
				? Math.abs(n) === 1
					? "dia"
					: "dias"
				: Math.abs(n) === 1
					? "sessão"
					: "sessões");
	const digits = average && Math.abs(n) >= 1 ? 1 : 3;
	const text =
		n !== 0 && Math.abs(n) < 0.001
			? (n < 0 ? "−" : "") + "< 0,001"
			: n.toLocaleString("pt-BR", { maximumFractionDigits: digits });
	return text + " " + unit;
}
function contributors(metrics: InsightMetrics, weekly: boolean) {
	const counts = new Map<string, Rate>();
	function add(id: string, done: boolean) {
		const item = counts.get(id) ?? { completed: 0, possible: 0 };
		item.possible++;
		if (done) item.completed++;
		counts.set(id, item);
	}
	if (weekly) {
		for (const { habitId, summary } of metrics.weeks)
			if (summary.outcome !== null) add(habitId, summary.outcome === "met");
	} else {
		for (const row of metrics.occurrences)
			if (row.counted) add(row.habitId, row.done);
	}
	return counts;
}

/** Both windows are closed. The two account snapshots can have different
 * members, so never infer identity from a name or expand missing IDs. */
export function annualComparison(
	facts: { current: InsightFacts; previous: InsightFacts },
	windows: Windows,
	options: { today: string; timeZone: string; habitIds: readonly string[] }
): AnnualComparison {
	const names = new Map<string, string>();
	const weeklyIds = new Set<string>();
	const starts = new Map<string, string>();
	for (const side of [facts.previous, facts.current]) {
		for (const h of [...side.habits, ...side.weeklyRoutines]) {
			if (h.deleted_at !== null) continue;
			names.set(h.id, h.name);
			starts.set(h.id, h.start_date);
			if ("history" in h) weeklyIds.add(h.id);
		}
	}
	// Disambiguate reused names without exposing internal identifiers.
	const duplicates = new Map<string, number>();
	for (const name of names.values())
		duplicates.set(name, (duplicates.get(name) ?? 0) + 1);
	for (const [id, name] of names) {
		if (duplicates.get(name)! > 1)
			names.set(
				id,
				name + " (início em " + formatDayMonthYear(starts.get(id)!) + ")"
			);
	}
	const ids = [...new Set(options.habitIds)];
	const weekly = ids.some((id) => weeklyIds.has(id));
	const title = (id: string) => names.get(id) ?? "Item indisponível";
	const selection = ids.length ? ids.map(title).join(", ") : "Todos os hábitos";
	const warnings: string[] = [],
		sections: AnnualSection[] = [];
	const result = { selection, warnings, sections };
	if (ids.some((id) => !names.has(id)) || (weekly && ids.length !== 1)) {
		warnings.push(
			"Seleção indisponível. Volte ao mapa e escolha os hábitos novamente."
		);
		return result;
	}
	const current = insightMetrics(facts.current, {
		...options,
		...windows.current,
	});
	const previous = insightMetrics(facts.previous, {
		...options,
		...windows.previous,
	});
	if (
		current.unavailableIds.some((id) => previous.unavailableIds.includes(id))
	) {
		warnings.push(
			"Seleção indisponível. Volte ao mapa e escolha os hábitos novamente."
		);
		return result;
	}
	const diff = compareInsightMetrics(current, previous);
	const calendars = {
		current: calendar(windows.current),
		previous: calendar(windows.previous),
	};
	if (calendars.current.days !== calendars.previous.days)
		warnings.push("Os períodos têm quantidades diferentes de dias.");
	if (calendars.current.saturdays !== calendars.previous.saturdays)
		warnings.push("Os períodos têm quantidades diferentes de sábados.");
	type Key = keyof Windows;
	function side(
		key: Key,
		summary: string,
		notes: string[],
		details: string[]
	): AnnualSide {
		const { label, days, saturdays } = calendars[key];
		return {
			label,
			summary,
			notes: [
				dayCount(days) +
					" · " +
					saturdays +
					(saturdays === 1 ? " sábado" : " sábados"),
				...notes,
			],
			details,
		};
	}
	function activity(block: "weekly" | "activity") {
		const isWeekly = block === "weekly";
		const composition = isWeekly
			? diff.weeklyComposition
			: diff.dailyComposition;
		const counts = {
			current: contributors(current, isWeekly),
			previous: contributors(previous, isWeekly),
		};
		const members = ids.length
			? ids
			: [...new Set([...counts.current.keys(), ...counts.previous.keys()])];
		function view(key: Key) {
			const n = composition[key];
			const details = members.map(
				(id) =>
					title(id) +
					" · " +
					(counts[key].has(id) ? rate(counts[key].get(id)!) : "Sem dados")
			);
			return side(
				key,
				rate(diff[block][key]),
				[
					n +
						(n === 1
							? " hábito com oportunidades"
							: " hábitos com oportunidades"),
				],
				details
			);
		}
		sections.push({
			id: block,
			title: isWeekly ? "Cumprimento semanal" : "Atividade diária",
			current: view("current"),
			previous: view("previous"),
			changes: points(diff[block].points),
			warning: composition.changed
				? "A composição dos hábitos mudou entre os períodos."
				: null,
		});
	}
	if (!weekly) activity("activity");
	if (weekly) {
		function recorded(key: Key, metrics: InsightMetrics) {
			const days = diff.weeklyDays[key];
			const details = metrics.weeklyRecordedDates.map(formatDayMonthYear);
			return side(
				key,
				days === null ? "Sem dados" : dayCount(days),
				[dayCount(metrics.weeklyTrackedDays) + " com acompanhamento"],
				details
			);
		}
		const delta = diff.weeklyDays.change;
		sections.push({
			id: "weeklyDays",
			title: "Dias com registro",
			current: recorded("current", current),
			previous: recorded("previous", previous),
			changes:
				delta === null
					? []
					: [signed(delta) + (Math.abs(delta) === 1 ? " dia" : " dias")],
			warning: null,
		});
	}
	if (weekly || !ids.length) activity("weekly");
	for (const change of diff.values) {
		const v = change.current ?? change.previous!;
		const basis = v.basis === "daily" ? "ocorrência" : "semana";
		function values(key: Key) {
			const item = change[key];
			if (!item) return side(key, "Sem dados", [], []);
			return side(
				key,
				amount(item, item.total),
				["Média de " + amount(item, item.average, true) + " por " + basis],
				[
					"Cobertura " + item.positive + "/" + item.possible,
					"Cumprimento " + rate(item),
				]
			);
		}
		const changes: string[] = [];
		if (change.totalChange !== null && change.averageChange !== null) {
			const delta = (n: number, average = false) =>
				(n > 0 ? "+" : "") + amount(v, n, average);
			changes.push(
				"Total · " + delta(change.totalChange),
				"Média · " + delta(change.averageChange, true),
				"Cumprimento · " + signed(change.points!) + " p.p."
			);
		}
		sections.push({
			id: "value:" + JSON.stringify([v.habitId, v.basis, v.mode, v.unit]),
			title: title(v.habitId) + " · por " + basis,
			current: values("current"),
			previous: values("previous"),
			changes,
			warning: null,
		});
	}
	return result;
}
