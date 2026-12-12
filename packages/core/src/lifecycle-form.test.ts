import type { Habit, RoutineLifecycle } from "@habits/contracts";
import { describe, it, expect } from "vitest";
import { initialEnd, formLifecycle, periodLabel } from "./lifecycle-form.ts";

const today = "2026-12-12";
const pause = { start_date: "2026-12-01", resume_date: "2026-12-04" };
const existing = { end_date: "2026-12-10", pauses: [pause] };
function routine(lifecycle: RoutineLifecycle): Habit {
	return {
		id: "r",
		name: "Ler",
		sort_key: "",
		description: "",
		schedule: { type: "weekdays", days: [1, 2, 3] },
		created_at: 0,
		updated_at: 0,
		archived_at: null,
		deleted_at: null,
		start_date: "2026-01-01",
		lifecycle,
	};
}

describe("routine lifecycle form", () => {
	it("keeps cancellation intact when editing or reopening a task", () => {
		const task: RoutineLifecycle = {
			end_date: null,
			pauses: [],
			cancelled: true,
		};
		expect(formLifecycle(initialEnd(task), task, today, today, true)).toEqual({
			changes: {},
		});
		expect(
			formLifecycle(
				initialEnd(),
				{ end_date: null, pauses: [] },
				today,
				today,
				true
			)
		).toEqual({ changes: {} });
		expect(
			formLifecycle(initialEnd(task), task, today, today, false).changes
		).toEqual({
			lifecycle: { end_date: null, pauses: [] },
			expected_lifecycle: task,
		});
	});
	it("omits untouched open or dated periods from edits", () => {
		for (const life of [undefined, existing]) {
			expect(
				formLifecycle(initialEnd(life), life, "2026-01-01", today, false)
			).toEqual({ changes: {} });
		}
	});
	it("resolves durations from the future start, even across New Year", () => {
		expect(
			formLifecycle(
				{ mode: "duration", days: "7", date: "" },
				undefined,
				"2026-12-28",
				today,
				false
			)
		).toEqual({
			changes: {
				lifecycle: { end_date: "2027-01-03", pauses: [] },
				expected_lifecycle: null,
			},
		});
	});
	it("preserves old pauses and skips days before resuming", () => {
		expect(
			formLifecycle(initialEnd(), existing, "2026-01-01", today, false)
		).toEqual({
			changes: {
				lifecycle: {
					end_date: null,
					pauses: [pause, { start_date: "2026-12-11", resume_date: today }],
				},
				expected_lifecycle: existing,
			},
		});
	});
	it("clears a previous period when changing a routine to a task", () => {
		expect(
			formLifecycle(initialEnd(existing), existing, "2026-01-01", today, true)
		).toEqual({
			changes: {
				lifecycle: { end_date: null, pauses: [] },
				expected_lifecycle: existing,
			},
		});
	});
	it("reports invalid durations and end dates", () => {
		for (const days of ["", "0", "2.5", "1e2"]) {
			expect(
				formLifecycle(
					{ mode: "duration", date: "", days },
					undefined,
					today,
					today,
					false
				).error
			).toBeTruthy();
		}
		expect(
			formLifecycle(initialEnd(existing), undefined, today, today, false).error
		).toBeTruthy();
	});
	it("distinguishes a pause from a permanent end", () => {
		expect(periodLabel(routine(existing), today)).toBe(
			"Encerrada em 10/12/2026"
		);
		expect(periodLabel(routine(existing), "2026-12-02")).toBe(
			"Pausada · Retoma em 04/12/2026"
		);
		expect(
			periodLabel(
				routine({ ...existing, end_date: "2026-12-03" }),
				"2026-12-02"
			)
		).toBe("Pausada até o término em 03/12/2026");
		expect(periodLabel(routine(existing), "2026-12-04")).toBe("Até 10/12/2026");
	});
});
