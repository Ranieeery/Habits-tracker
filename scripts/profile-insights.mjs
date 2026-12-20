// Synthetic projections only. No network, database or application state.
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import {
	annualComparison,
	annualPeriods,
	eachDay,
	insightPeriods,
	summarizeMergedYear,
	rescheduleIndex,
} from "../packages/core/src/index.ts";

const today = "2027-01-01";
const timeZone = "America/Sao_Paulo";
const windows = annualPeriods("year", "2026-01-01", today, 2025).windows;
const habits = Array.from({ length: 100 }, (_, i) => ({
	id: "item-" + i,
	name: "Rotina " + i,
	description: "",
	sort_key: String(i),
	start_date: "2020-01-01",
	created_at: 1,
	updated_at: 1,
	archived_at: null,
	deleted_at: null,
	schedule: { type: "weekdays", days: [0, 1, 2, 3, 4, 5, 6] },
}));
function facts({ from, to }) {
	const days = eachDay(from, to);
	const completions = habits.flatMap(({ id }, i) =>
		days
			.filter((_, d) => (i + d) % 5 !== 0)
			.map((date) => ({ habit_id: id, date, deleted_at: null }))
	);
	return {
		habits,
		completions,
		reschedules: [],
		merges: [],
		goalStates: [],
		goalEntries: [],
		weeklyEntries: [],
		weeklyRoutines: [],
	};
}
const pair = {
	current: facts(windows.current),
	previous: facts(windows.previous),
};
const recent = facts({
	from: insightPeriods([], today, 12).previousFrom,
	to: windows.current.to,
});
function list() {
	const byHabit = Map.groupBy(recent.completions, (c) => c.habit_id);
	const options = {
		year: 2026,
		today: windows.current.to,
		timeZone,
		reschedules: rescheduleIndex([], recent.completions),
	};
	return habits.map((h) =>
		insightPeriods(
			summarizeMergedYear([h], byHabit.get(h.id) ?? [], options, []),
			today,
			12
		)
	);
}
function compare() {
	return annualComparison(pair, windows, { today, timeZone, habitIds: [] });
}
function medianMs(run) {
	run();
	const samples = Array.from({ length: 5 }, () => {
		const start = performance.now();
		run();
		return performance.now() - start;
	});
	return Math.round(samples.sort((a, b) => a - b)[2]);
}
assert.equal(compare().sections[0].current.summary, "29200/36500 · 80%");
assert.equal(list().length, habits.length);
console.log(
	JSON.stringify({
		habits: habits.length,
		annualCompletions:
			pair.current.completions.length + pair.previous.completions.length,
		recentCompletions: recent.completions.length,
		annualMs: medianMs(compare),
		listMs: medianMs(list),
	})
);
