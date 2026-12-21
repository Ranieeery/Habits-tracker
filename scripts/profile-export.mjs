// Node 24, synthetic account. No I/O, network or storage in the measured path.
import assert from "node:assert/strict";
import { eachDay, prepareExportFile } from "../packages/core/src/index.ts";
import { setImmediate } from "node:timers/promises";

const today = "2026-12-31",
	start = "2022-01-01";
const days = eachDay(start, today);
const id = (n) => "00000000-0000-7000-8000-" + String(n).padStart(12, "0");
const common = { created_at: 1, updated_at: 1, deleted_at: null };
const habits = Array.from({ length: 20 }, (_, i) => ({
	...common,
	id: id(i + 1),
	name: "Leitura diária " + i,
	description: "",
	start_date: start,
	archived_at: null,
	schedule: { type: "weekdays", days: [0, 1, 2, 3, 4, 5, 6] },
}));
const completions = habits.flatMap((h, i) =>
	days.flatMap((date, j) =>
		(i + j) % 5
			? [
					{
						...common,
						id: id(100 + i * days.length + j),
						habit_id: h.id,
						date,
						completed_at: Date.parse(date + "T15:00:00Z"),
					},
				]
			: []
	)
);
const data = {
	today,
	timezone: "America/Sao_Paulo",
	generated_at: 1,
	metadata: { groups: [], placements: {}, classifications: {} },
	reuses: [],
	facts: {
		habits,
		completions,
		reschedules: [],
		goalEntries: [],
		goalStates: [],
		weeklyEntries: [],
		weeklyRoutines: [],
		merges: [],
	},
};
console.log({
	days: days.length,
	habits: habits.length,
	completions: completions.length,
});
for (const selection of [
	{ format: "csv", table: "daily" },
	{ format: "json" },
]) {
	const samples = [];
	for (let i = 0; i < 4; i++) {
		const begin = performance.now();
		let last = begin,
			maxSlice = 0;
		function checkpoint() {
			const now = performance.now();
			maxSlice = Math.max(maxSlice, now - last);
		}
		const file = await prepareExportFile(
			{ ...data, selection },
			{
				signal: { aborted: false },
				onProgress: () => {},
				yieldControl: async () => {
					checkpoint();
					await setImmediate();
					last = performance.now();
				},
			}
		);
		checkpoint();
		const elapsed = performance.now() - begin;
		assert.equal(
			file.records,
			selection.format === "csv"
				? habits.length * days.length
				: habits.length + completions.length
		);
		assert.equal(file.bytes, Buffer.byteLength(file.chunks.join("")));
		if (i)
			samples.push({
				ms: Math.round(elapsed),
				maxSliceMs: Math.round(maxSlice),
				records: file.records,
				bytes: file.bytes,
			});
	}
	console.log(selection.format, samples);
}
