import type {
	ExportCsvSelection,
	Habit,
	InsightFacts,
} from "@habits/contracts";
import { it, expect } from "vitest";
import { exportCsv } from "./export-csv.ts";
import { insightMetrics } from "./insight-metrics.ts";
const sun = "2026-12-06",
	mon = "2026-12-07",
	tue = "2026-12-08",
	sat = "2026-12-12",
	next = "2026-12-13";
const base = { created_at: 1, updated_at: 1, deleted_at: null };
function habit(id: string, extra: Partial<Habit> = {}): Habit {
	return {
		...base,
		id,
		name: id,
		description: "privado",
		sort_key: "",
		archived_at: null,
		start_date: sun,
		schedule: { type: "weekdays", days: [0, 1, 2, 3, 4, 5, 6] },
		...extra,
	};
}
function facts(...habits: Habit[]): InsightFacts {
	return {
		habits,
		completions: [],
		reschedules: [],
		merges: [],
		goalStates: [],
		goalEntries: [],
		weeklyRoutines: [],
		weeklyEntries: [],
	};
}
function csv(
	f: InsightFacts,
	table: ExportCsvSelection["table"],
	from?: string,
	to?: string,
	today = next
) {
	return [
		...exportCsv(
			f,
			{ format: "csv", table, from, to },
			today,
			"America/Sao_Paulo"
		),
	];
}
function weekly() {
	const f = facts();
	f.weeklyRoutines.push({
		...base,
		id: "w",
		name: "Meditar",
		description: "privado",
		sort_key: "",
		start_date: sun,
		lifecycle: { end_date: null, pauses: [] },
		archived_at: null,
		revision: 1,
		quick_step: null,
		history: [
			{
				id: "v",
				effective_date: sun,
				goal: { type: "duration", target: 60, step: 15 },
			},
		],
	});
	f.weeklyEntries.push({
		mutation: {
			type: "weekly.add",
			date: sun,
			amount: 60,
			habit_id: "w",
			goal_version_id: "v",
			week_start: sun,
			mutation_id: "1",
			created_at: 1,
		},
		delta: 60,
	});
	return f;
}
it("exports a BOM + header even with no rows and rejects unbounded or future selections", () => {
	for (const table of ["daily", "weekly", "entries"] as const) {
		expect(csv(facts(), table)).toEqual([
			expect.stringMatching(/^\uFEFFid;.*\r\n$/),
		]);
		for (const [from, to] of [
			[sun, undefined],
			[undefined, sat],
			[sat, sun],
			[sun, "2026-12-30"],
		])
			expect(() => csv(facts(), table, from, to)).toThrow();
	}
});
it("keeps long histories including leap day and skips days with no forecast", () => {
	const f = facts(habit("h", { start_date: "2024-01-01" }));
	const rows = csv(f, "daily", undefined, undefined, "2025-01-02");
	expect(rows).toHaveLength(369);
	expect(new Set(rows).size).toBe(369);
	expect(rows.some((r) => r.includes("2024-02-29"))).toBe(true);
	expect(rows[1]).toBe(
		'h;"h";2025-01-02;2025-01-02;aberta;;;;;nao;sim;sim\r\n'
	);
	expect(rows.at(-1)).toContain("expirada");
});
it("shows effective dates and links a recovery across the range without counting it twice", () => {
	const f = facts(
		habit("p", { schedule: { type: "monthly_days", days: [6] } })
	);
	f.reschedules.push({
		...base,
		id: "move",
		habit_id: "p",
		original_date: sun,
		from_date: sun,
		to_date: mon,
		sequence: 1,
	});
	f.completions.push({ habit_id: "p", date: tue, deleted_at: null });
	expect(csv(f, "daily", sun, mon).slice(1)).toEqual([
		'p;"p";2026-12-06;2026-12-07;recuperada;;;;2026-12-08;sim;sim;nao\r\n',
	]);
	expect(csv(f, "daily", tue, tue)).toHaveLength(1);
});
it("does not count excuses or pauses, counts misses and skips deleted habits", () => {
	const f = facts(
		habit("x", {
			exceptions: [
				{ date: sun, kind: "missed" },
				{ date: mon, kind: "excused" },
			],
			lifecycle: {
				end_date: null,
				pauses: [{ start_date: tue, resume_date: next }],
			},
		}),
		habit("y", { deleted_at: 1 })
	);
	const rows = csv(f, "daily", sun, sat);
	expect(rows).toHaveLength(3);
	expect(rows[1]).toContain("dispensada;;;;;nao;nao;nao");
	expect(rows[2]).toContain("falta;;;;;nao;sim;nao");
});
it("filters weeks by Saturday, distinguishing open from closed", () => {
	const f = weekly();
	expect(csv(f, "weekly", sun, tue, tue)).toHaveLength(1);
	expect(csv(f, "weekly", sat, sat, sat)[1]).toContain(
		";duration;60;60;min;aberta;aberta;nao"
	);
	expect(csv(f, "weekly", sat, sat)[1]).toContain(
		";duration;60;60;min;atingida;encerrada;sim"
	);
	expect(csv(f, "entries", sun, sun)[1]).toContain(
		'w;"Meditar";semanal;2026-12-06;2026-12-06;weekly.add;60;min;'
	);
});
it("preserves exact scaled values, negative reversals and quoted text without exposing notes", () => {
	const f = facts(habit("h", { name: ' \t=1;"a"\nB' }));
	f.goalStates.push({
		habit_id: "h",
		revision: 1,
		history: [
			{
				id: "v",
				effective_date: sun,
				goal: { type: "quantity", target: 20000, step: 1000, unit: "@x" },
			},
		],
	});
	const fields = {
		date: mon,
		origin_date: mon,
		habit_id: "h",
		goal_version_id: "v",
		created_at: 0,
	};
	f.goalEntries.push({
		mutation: {
			...fields,
			type: "progress.add",
			amount: 12501,
			mutation_id: "a",
		},
		delta: 12501,
	});
	const partial = csv(f, "daily", mon, mon, mon)[1]!;
	expect(partial).toContain('"\' \t=1;""a"" B"');
	expect(partial).toContain('aberta;20;12,501;"\'@x"');
	expect(partial).not.toContain("privado");
	f.goalEntries.push({
		mutation: {
			...fields,
			type: "progress.reverse",
			entry_id: "a",
			mutation_id: "b",
		},
		delta: -12501,
	});
	expect(csv(f, "daily", mon, mon, mon)[1]).toContain("aberta;20;0;");
	expect(csv(f, "entries", mon, mon)[2]).toContain(
		'progress.reverse;-12,501;"\'@x";1970-01-01T00:00:00.000Z;a;'
	);
});
it.each([
	"=1",
	"+2",
	"-3",
	"@x",
	"  \r\n+5",
	"\u200B＝A1",
	"\ttexto",
	"\rtexto",
	" \ntexto",
])("neutralizes %s as a name", (name) => {
	expect(csv(facts(habit("h", { name })), "daily", mon, mon)[1]).toContain(
		"\"'" + name.replace(/\r\n?|\n/g, " ") + '"'
	);
});

it("counts merged tasks and early deadlines once, just like Insights", () => {
	const task = (id: string) =>
		habit(id, { name: "Relatório", schedule: { type: "once", date: sun } });
	const f = facts(
		task("a"),
		task("b"),
		habit("pay", { schedule: { type: "deadline", due_date: sat } })
	);
	f.merges = [
		{
			id: "m",
			primaryId: "a",
			sourceIds: ["b"],
			effectiveDate: mon,
			startDate: sun,
		},
	];
	f.completions = ["a", "b", "pay"].map((habit_id) => ({
		habit_id,
		date: sun,
		deleted_at: null,
	}));
	const report = insightMetrics(f, {
		from: sun,
		to: sat,
		today: next,
		timeZone: "America/Sao_Paulo",
	});
	const rows = csv(f, "daily", sun, sat).slice(1);
	expect(report.planned).toMatchObject({ possible: 2, completed: 2 });
	expect(rows).toHaveLength(report.planned.possible);
	expect(rows).toContain(
		'pay;"pay";2026-12-12;2026-12-06;concluida;;;;2026-12-06;nao;sim;nao\r\n'
	);
	expect(rows.some((row) => row.startsWith('a;"Relatório";'))).toBe(true);
	f.merges = [];
	expect(csv(f, "daily", sun, sat).slice(1)).toHaveLength(3);
});

it("preserves goal versions and units for an archived routine recovered after a period boundary", () => {
	const f = facts(
		habit("p", {
			schedule: { type: "monthly_days", days: [6, 10] },
			archived_at: Date.parse(next + "T18:00Z"),
		})
	);
	const thu = "2026-12-10";
	f.goalStates.push({
		habit_id: "p",
		revision: 2,
		history: [
			{
				id: "v",
				effective_date: sun,
				goal: { type: "quantity", target: 20000, step: 1000, unit: "páginas" },
			},
			{
				id: "v2",
				effective_date: thu,
				goal: { type: "quantity", target: 5000, step: 500, unit: "km" },
			},
		],
	});
	f.reschedules.push({
		...base,
		id: "move",
		habit_id: "p",
		original_date: sun,
		from_date: sun,
		to_date: mon,
		sequence: 1,
	});
	function add(date: string, amount: number, origin = sun, version = "v") {
		f.goalEntries.push({
			mutation: {
				type: "progress.add",
				mutation_id: date,
				habit_id: "p",
				origin_date: origin,
				goal_version_id: version,
				date,
				amount,
				created_at: 1,
			},
			delta: amount,
		});
	}
	add(mon, 5000);
	add(tue, 15000);
	add(thu, 2500, thu, "v2");
	f.completions.push({ habit_id: "p", date: tue, deleted_at: null });
	const report = insightMetrics(f, {
		from: sun,
		to: sat,
		today: next,
		timeZone: "America/Sao_Paulo",
	});
	expect(report.planned).toMatchObject({ possible: 2, completed: 0 });
	const rows = csv(f, "daily", sun, sat).slice(1);
	expect(rows).toHaveLength(report.planned.possible);
	expect(rows[0]).toContain(';5;2,5;"km";');
	expect(rows[1]).toContain(
		';2026-12-06;2026-12-07;recuperada;20;20;"páginas";2026-12-08;sim;sim;nao'
	);
	expect(csv(f, "daily", sun, mon).slice(1)).toEqual([rows[1]]);
	expect(csv(f, "entries", tue, tue)[1]).toContain(
		';2026-12-08;2026-12-06;progress.add;15;"páginas";'
	);
	expect(csv(f, "entries", thu, thu)[1]).toContain(';progress.add;2,5;"km";');
});

it("filters undated weekly adjustments by local day and preserves the UTC instant", () => {
	const f = weekly();
	f.weeklyRoutines[0]!.history[0]!.goal.target = 90;
	f.weeklyEntries.push({
		mutation: {
			type: "weekly.excuse",
			excused: true,
			expected_revision: 1,
			habit_id: "w",
			goal_version_id: "v",
			week_start: sun,
			mutation_id: "2",
			created_at: Date.parse("2026-12-08T01:00:00Z"),
		},
		delta: 0,
	});
	expect(csv(f, "entries", mon, mon)[1]).toContain(
		";2026-12-07;2026-12-06;weekly.excuse;0;min;2026-12-08T01:00:00.000Z;;1"
	);
	expect(csv(f, "entries", tue, tue)).toHaveLength(1);
	expect(csv(f, "weekly", sat, sat)[1]).toContain(";dispensada;encerrada;nao");
});
