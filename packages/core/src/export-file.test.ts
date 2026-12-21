import { ExportPage, type ExportData } from "@habits/contracts";
import { it, expect } from "vitest";
import {
	exportSelection,
	initialExportForm,
	prepareExportFile,
	exportErrorMessage,
} from "./export-form.ts";
import { exportFile } from "./export-file.ts";

const id = (n: number) =>
	"00000000-0000-7000-8000-" + String(n).padStart(12, "0");
const today = "2026-12-08",
	original = "2026-12-06",
	due = "2026-12-07";
const common = { created_at: 100, updated_at: 200, deleted_at: null };
function fixture(): ExportData {
	const habit = {
		...common,
		id: id(1),
		start_date: original,
		archived_at: null,
		name: '=Ler "ação"; ☀',
		description: "nota\nprivada",
		schedule: { type: "monthly_days", days: [6] },
		exceptions: [{ kind: "missed", date: "2025-01-06", reason: "Motivo" }],
	};
	const weekly = {
		...common,
		id: id(5),
		start_date: original,
		archived_at: null,
		name: "Correr",
		description: "",
		sort_key: "a1",
		lifecycle: { end_date: null, pauses: [] },
		history: [
			{
				id: id(6),
				effective_date: original,
				goal: { type: "quantity", target: 2500, step: 500, unit: "km" },
			},
		],
		quick_step: null,
		revision: 2,
	};
	const entry = {
		habit_id: weekly.id,
		week_start: original,
		goal_version_id: id(6),
		date: today,
		created_at: 150,
	};
	const page = ExportPage.parse({
		reference: "opaque",
		user_id: "owner",
		generated_at: 300,
		today,
		timezone: "UTC",
		has_more: false,
		metadata: {
			groups: [{ id: id(4), name: "Grupo", habitIds: [habit.id] }],
			classifications: { [habit.id]: "routine" },
			placements: { [habit.id]: false },
		},
		reuses: [],
		facts: {
			habits: [habit],
			completions: [
				{
					...common,
					id: id(2),
					habit_id: habit.id,
					date: today,
					completed_at: 150,
				},
			],
			reschedules: [
				{
					...common,
					id: id(3),
					habit_id: habit.id,
					original_date: original,
					from_date: original,
					to_date: due,
					sequence: 1,
				},
			],
			merges: [],
			goalStates: [],
			goalEntries: [],
			weeklyRoutines: [weekly],
			weeklyEntries: [
				{
					mutation: {
						...entry,
						type: "weekly.add",
						mutation_id: id(7),
						amount: 1250,
					},
					delta: 1250,
				},
				{
					mutation: {
						...entry,
						type: "weekly.reverse",
						entry_id: id(7),
						mutation_id: id(8),
					},
					delta: -1250,
				},
			],
		},
	});
	return { ...page, metadata: page.metadata!, selection: { format: "json" } };
}
it("produces independently readable JSON preserving source text, dates, links and scales without transport state", () => {
	const data = fixture();
	const text = [...exportFile(data)].join("");
	const file = JSON.parse(text);
	expect(file.metadata).toMatchObject({
		version: 1,
		timezone: "UTC",
		today,
		generated_at: "1970-01-01T00:00:00.300Z",
		quantity_scale: 1000,
		duration_unit: "minute",
	});
	for (const [key, count] of Object.entries(file.metadata.counts))
		expect(file[key].length).toBe(count);
	expect(file.habits[0]).toMatchObject({
		id: id(1),
		name: data.facts.habits[0]!.name,
		description: "nota\nprivada",
		exceptions: [{ reason: "Motivo" }],
	});
	expect(file.completions[0]).toMatchObject({
		completed_at: "1970-01-01T00:00:00.150Z",
		recovery: { origin_date: original, due_date: due },
	});
	expect(file.weeklyEntries[1].mutation.entry_id).toBe(
		file.weeklyEntries[0].mutation.mutation_id
	);
	expect(file.weeklyEntries[1].delta).toBe(-1250);
	expect(file.placements).toEqual([{ habit_id: id(1), archived: false }]);
	expect(file.groups[0].habitIds).toEqual([id(1)]);
	expect(text).not.toMatch(
		/deleted_at|user_id|owner|opaque|cursor|has_more|reference/
	);
});
it("delivers only the requested CSV table", () => {
	const data = fixture();
	const rows = [
		...exportFile({ ...data, selection: { format: "csv", table: "entries" } }),
	];
	expect(rows).toHaveLength(3);
	expect(rows[1]).toContain(';1,25;"km";');
	expect(rows[2]).toContain(';-1,25;"km";');
	expect(rows.join("")).not.toMatch(/Motivo|privada|owner|opaque/);
});

it("uses inclusive local dates and ignores CSV controls for JSON", () => {
	const day = "2024-03-29",
		form = initialExportForm(day);
	expect(exportSelection(form, day)).toMatchObject({
		from: "2024-02-29",
		to: day,
	});
	expect(exportSelection({ ...form, period: "90" }, day)).toMatchObject({
		from: "2023-12-31",
	});
	expect(exportSelection({ ...form, period: "all" }, day)).toEqual({
		format: "csv",
		table: "daily",
	});
	for (const from of ["", "2024-02-30", "2024-03-30"])
		expect(
			exportSelection({ ...form, period: "custom", from }, day)
		).toBeNull();
	expect(
		exportSelection(
			{ ...form, format: "json", period: "custom", from: "" },
			day
		)
	).toEqual({ format: "json" });
	expect(exportErrorMessage(Error("private"))).not.toContain("private");
});
it("reports UTF-8 size, data rows excluding BOM/header and cooperative cancellation", async () => {
	const data = fixture(),
		progress: number[] = [];
	const signal = { aborted: false };
	const options = {
		signal,
		onProgress: (n: number) => progress.push(n),
		yieldControl: async () => {},
	};
	const csv = await prepareExportFile(
		{
			...data,
			selection: { format: "csv", table: "entries", from: today, to: today },
		},
		options
	);
	expect(csv.records).toBe(2);
	const empty = await prepareExportFile(
		{
			...data,
			selection: { format: "csv", table: "entries", from: due, to: due },
		},
		options
	);
	expect(empty.records).toBe(0);
	expect(empty.chunks.join("").trim().split("\n")).toHaveLength(1);
	expect(csv.chunks.join("")[0]).toBe("\uFEFF");
	data.facts.habits = Array.from({ length: 300 }, (_, i) => ({
		...data.facts.habits[0]!,
		id: id(i + 100),
		name: "🎉 ação",
	}));
	const file = await prepareExportFile(data, options);
	expect(file.chunks.length).toBeGreaterThan(1);
	expect(file.bytes).toBe(
		encodeURIComponent(file.chunks.join("")).replace(/%[0-9A-F]{2}/g, ".")
			.length
	);
	expect(progress.at(-1)).toBe(file.records);
	expect(file.records).toBeGreaterThanOrEqual(300);
	await expect(
		prepareExportFile(data, {
			...options,
			onProgress: (n) => {
				signal.aborted = n > 0;
			},
		})
	).rejects.toThrow("cancelled");
});
