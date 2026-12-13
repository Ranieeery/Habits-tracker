import { newHabit } from "@habits/core";
import { expect, it, vi } from "vitest";
import { savePauses } from "./lifecycle-model.ts";

const today = "2026-12-12";
const resume = "2026-12-19";
const read = newHabit(
	{
		id: "read",
		name: "Ler",
		schedule: { type: "weekdays", days: [1, 2, 3] },
		start_date: today,
		sort_key: "a0",
	},
	1
);

it("preserves the existing end and only retries failed vacation writes", async () => {
	const lifecycle = { end_date: "2026-12-15", pauses: [] };
	const run = { ...read, id: "run", lifecycle };
	const write = vi
		.fn()
		.mockResolvedValueOnce({})
		.mockRejectedValueOnce(new Error("conflict"));
	const failed = await savePauses([read, run], today, resume, write);
	expect(failed).toEqual([run]);
	expect(write).toHaveBeenLastCalledWith({
		habitId: run.id,
		changes: {
			expected_lifecycle: lifecycle,
			lifecycle: {
				end_date: lifecycle.end_date,
				pauses: [{ start_date: today, resume_date: resume }],
			},
		},
	});
	write.mockResolvedValueOnce({});
	expect(await savePauses(failed, today, resume, write)).toEqual([]);
	expect(write.mock.calls.map(([input]) => input.habitId)).toEqual([
		"read",
		"run",
		"run",
	]);
});

it("does not queue a vacation that ends today", async () => {
	const write = vi.fn();
	expect(await savePauses([read], today, today, write)).toEqual([read]);
	expect(write).not.toHaveBeenCalled();
});
