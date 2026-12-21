import type {
	ExportCsvSelection,
	Goal,
	InsightFacts,
	WeeklyGoal,
} from "@habits/contracts";
import { addDays, diffInDays, isCalendarDate, localDateAt } from "./dates.ts";
import { insightMetrics, type InsightOccurrence } from "./insight-metrics.ts";

const headers = {
	daily:
		"id;nome;data_original;data_efetiva;situacao;meta;valor;unidade;data_conclusao;recuperada;conta_na_taxa;dia_em_curso",
	weekly:
		"id;nome;domingo;sabado;modalidade;meta;saldo;unidade;resultado;fase;conta_na_taxa",
	entries:
		"id;item_id;nome;ambito;data_atividade;referencia;tipo;variacao;unidade;instante_utc;estorno_de;revisao_anterior",
};
const yes = (flag: boolean) => (flag ? "sim" : "nao");

// Quote untrusted text even when no delimiter is present. A spreadsheet
// might trim invisible characters or normalize full-width formula prefixes.
// Excel can split even quoted newlines on import. Keep the original in JSON.
function text(value: string) {
	const prefix = /^[\s\p{Cc}\p{Cf}]*[\t\r\n=+@\-＝＋＠－]/u.test(value)
		? "'"
		: "";
	return (
		'"' + prefix + value.replace(/\r\n?|\n/g, " ").replaceAll('"', '""') + '"'
	);
}
function line(...cells: (string | null | number)[]) {
	return cells.join(";") + "\r\n";
}
function unit(goal: Goal | WeeklyGoal) {
	switch (goal.type) {
		case "binary":
			return "";
		case "quantity":
			return text(goal.unit);
		case "duration":
			return "min";
		case "days":
			return "dias";
		case "sessions":
			return "sessoes";
	}
}
// Preserve integer precision even near MAX_SAFE_INTEGER. Numeric negatives
// are numeric cells and never go through text formula protection.
function amount(n: number, goal: Goal | WeeklyGoal) {
	if (goal.type !== "quantity") return String(n);
	const digits = String(Math.abs(n)).padStart(4, "0");
	const fraction = digits.slice(-3).replace(/0+$/, "");
	return (
		(n < 0 ? "-" : "") + digits.slice(0, -3) + (fraction ? "," + fraction : "")
	);
}

function dailyLine(row: InsightOccurrence, name: string, today: string) {
	const { goal, recoveredOn, date } = row;
	const status = recoveredOn
		? "recuperada"
		: row.done
			? "concluida"
			: row.status === "missed"
				? "falta"
				: row.status === "excused"
					? "dispensada"
					: row.actionable
						? "aberta"
						: "expirada";
	return line(
		row.habitId,
		text(name),
		row.originDate,
		date,
		status,
		goal.type === "binary" ? null : amount(goal.target, goal),
		row.total === null ? null : amount(row.total, goal),
		unit(goal),
		recoveredOn ?? (row.done ? date : null),
		yes(!!recoveredOn),
		yes(row.counted),
		yes(date === today)
	);
}

function* entries(
	facts: InsightFacts,
	from: string | undefined,
	to: string,
	timeZone: string
) {
	const names = new Map(
		[...facts.habits, ...facts.weeklyRoutines]
			.filter((h) => h.deleted_at === null)
			.map((h) => [h.id, h.name])
	);
	const versions = new Map<string, Goal | WeeklyGoal>();
	for (const s of [...facts.goalStates, ...facts.weeklyRoutines]) {
		const id = "habit_id" in s ? s.habit_id : s.id;
		for (const v of s.history) versions.set(id + "|" + v.id, v.goal);
	}
	// Preserve acceptance order within each ledger, including zero deltas.
	for (const ledger of [facts.goalEntries, facts.weeklyEntries]) {
		for (const { mutation: m, delta } of ledger) {
			const date = "date" in m ? m.date : localDateAt(m.created_at, timeZone);
			const name = names.get(m.habit_id);
			if (name === undefined || date > to || (from && date < from)) continue;
			const goal = versions.get(m.habit_id + "|" + m.goal_version_id);
			if (!goal) throw new RangeError("Unknown ledger goal version");
			const weekly = "week_start" in m;
			yield line(
				m.mutation_id,
				m.habit_id,
				text(name),
				weekly ? "semanal" : "diario",
				date,
				weekly ? m.week_start : m.origin_date,
				m.type === "weekly.excuse" && !m.excused ? "weekly.unexcuse" : m.type,
				amount(delta, goal),
				unit(goal),
				new Date(m.created_at).toISOString(),
				"entry_id" in m ? m.entry_id : null,
				"expected_revision" in m ? m.expected_revision : null
			);
		}
	}
}

/** First chunk is the BOM and header. Subsequent chunks are complete logical
 * rows, including quoted separators. Supply all facts for recovery links. */
export function* exportCsv(
	facts: InsightFacts,
	selection: ExportCsvSelection,
	today: string,
	timeZone: string
): Generator<string> {
	const { from, to = today, table } = selection;
	if (
		(from === undefined) !== (selection.to === undefined) ||
		!isCalendarDate(to) ||
		to > today ||
		(from !== undefined && (!isCalendarDate(from) || from > to))
	)
		throw new RangeError("Invalid CSV range");
	yield "\uFEFF" + headers[table] + "\r\n";
	if (table === "entries") {
		yield* entries(facts, from, to, timeZone);
		return;
	}
	const weekly = table === "weekly";
	const items = weekly ? facts.weeklyRoutines : facts.habits;
	const names = new Map<string, string>();
	let first = to;
	for (const item of items) {
		if (item.deleted_at !== null) continue;
		names.set(item.id, item.name);
		if (item.start_date < first) first = item.start_date;
	}
	if (!names.size) return;
	const start = from && from > first ? from : first;
	const subset = weekly
		? {
				...facts,
				habits: [],
				completions: [],
				reschedules: [],
				merges: [],
				goalStates: [],
				goalEntries: [],
			}
		: { ...facts, weeklyRoutines: [], weeklyEntries: [] };
	// Bound the derived timeline while retaining complete recovery and move
	// history. Newest first, as in the Insights detail view.
	for (let end = to; ;) {
		const begin = diffInDays(start, end) > 365 ? addDays(end, -365) : start;
		const report = insightMetrics(subset, {
			from: begin,
			to: end,
			today,
			timeZone,
		});
		for (const row of report.occurrences) {
			if (
				row.status === "postponed" ||
				row.status === "paused" ||
				row.status === "recovered"
			)
				continue;
			yield dailyLine(row, names.get(row.habitId)!, today);
		}
		for (const { summary: s, goal, habitId } of report.weeks) {
			if (s.end > end || s.end < begin || s.kind === "inactive") continue;
			const result = s.excused
				? "dispensada"
				: s.kind === "partial"
					? "parcial"
					: s.outcome === "met"
						? "atingida"
						: s.outcome === "missed"
							? "nao_atingida"
							: "aberta";
			yield line(
				habitId,
				text(names.get(habitId)!),
				s.start,
				s.end,
				goal.type,
				amount(goal.target, goal),
				amount(s.total, goal),
				unit(goal),
				result,
				s.phase === "open" ? "aberta" : "encerrada",
				yes(s.outcome !== null)
			);
		}
		if (begin === start) return;
		end = addDays(begin, -1);
	}
}
