import { GOAL_QUANTITY_SCALE, type ExportData } from "@habits/contracts";
import { exportCsv } from "./export-csv.ts";
import { recoveryLinks } from "./insight-metrics.ts";

function iso(key: string, value: unknown) {
	if (key === "deleted_at") return undefined;
	if (typeof value === "number" && key.endsWith("_at"))
		return new Date(value).toISOString();
	return value;
}

// The wire model is allowlisted by ExportPage. Serialize one source record
// at a time so a writer can discard its temporary file on cancellation.
function* jsonChunks(
	data: ExportData,
	onRecord?: () => void
): Generator<string> {
	const { today, timezone, generated_at, facts, metadata, reuses } = data;
	const links = recoveryLinks(facts, today, timezone);
	const collections = {
		habits: facts.habits,
		classifications: Object.entries(metadata.classifications).map(
			([habit_id, kind]) => ({ habit_id, kind })
		),
		groups: metadata.groups,
		placements: Object.entries(metadata.placements).map(
			([habit_id, archived]) => ({ habit_id, archived })
		),
		merges: facts.merges,
		reuses,
		reschedules: facts.reschedules,
		completions: facts.completions,
		goalStates: facts.goalStates,
		goalEntries: facts.goalEntries,
		weeklyRoutines: facts.weeklyRoutines,
		weeklyEntries: facts.weeklyEntries,
	};
	const counts = Object.fromEntries(
		Object.entries(collections).map(([key, rows]) => [key, rows.length])
	);
	const header = {
		version: 1,
		generated_at,
		today,
		timezone,
		recurringOverdueFrom: facts.recurringOverdueFrom ?? null,
		quantity_scale: GOAL_QUANTITY_SCALE,
		duration_unit: "minute",
		counts,
	};
	yield '{"metadata":' + JSON.stringify(header, iso);
	for (const [key, rows] of Object.entries(collections)) {
		yield ',"' + key + '":[';
		let first = true;
		for (const row of rows) {
			onRecord?.();
			const record =
				key === "completions" && "habit_id" in row && "date" in row
					? {
							...row,
							recovery: links.get(row.habit_id + "|" + row.date) ?? null,
						}
					: row;
			yield (first ? "" : ",") + JSON.stringify(record, iso);
			first = false;
		}
		yield "]";
	}
	yield "}\n";
}

/** Consume only a complete readExport result. A CSV selection never yields
 * the full JSON if its date range or table is unavailable. */
export function* exportFile(
	data: ExportData,
	onRecord?: () => void
): Generator<string> {
	if (data.selection.format === "json") yield* jsonChunks(data, onRecord);
	else {
		let header = true;
		for (const row of exportCsv(
			data.facts,
			data.selection,
			data.today,
			data.timezone
		)) {
			if (!header) onRecord?.();
			header = false;
			yield row;
		}
	}
}
