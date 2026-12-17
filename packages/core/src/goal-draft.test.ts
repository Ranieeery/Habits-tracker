import { describe, it, expect, vi } from "vitest";
import type { GoalHistory } from "@habits/contracts";
import { NO_RESCHEDULES } from "./reschedule-index.ts";
import type { SchedulableHabit } from "./schedule.ts";
import {
	goalDraft,
	goalFields,
	goalForm,
	goalSet,
	finishHabitSave,
	type GoalDraft,
} from "./goal-draft.ts";

const today = "2026-12-14";
const habit: SchedulableHabit = {
	id: "h",
	schedule: { type: "weekdays", days: [0, 1, 2, 3, 4, 5, 6] },
	start_date: today,
	archived_at: null,
	deleted_at: null,
};
const history: GoalHistory = [
	{
		id: "v",
		effective_date: today,
		goal: { type: "quantity", target: 1234567, step: 501, unit: "ml" },
	},
];
const build = (
	patch: Partial<GoalDraft>,
	versions: GoalHistory = [],
	current = habit
) =>
	goalForm(
		{ ...goalDraft(versions), ...patch },
		versions,
		current,
		today,
		new Set([today]),
		{ timeZone: "America/Sao_Paulo", reschedules: NO_RESCHEDULES }
	);
describe("goal form", () => {
	it("hydrates existing goals exactly and skips unchanged values", () => {
		expect(goalDraft(history)).toMatchObject({
			quantity: "1234,567",
			quantityStep: "0,501",
			unit: "ml",
		});
		expect(build({}, history).change).toBeNull();
		expect(build({ unit: " ml " }, history).change).toBeNull();
		expect(build({}).change).toBeNull();
		expect(goalFields(goalDraft([]), "")).toEqual([]);
	});
	it("proposes capped steps for decimal units and minutes", () => {
		const draft = {
			...goalDraft([]),
			type: "quantity" as const,
			quantity: "0,25",
			unit: " km ",
		};
		const model = build(draft);
		expect(goalFields(draft, model.suggestion).at(-1)?.value).toBe("0,25");
		expect(model.change?.goal).toEqual({
			type: "quantity",
			target: 250,
			unit: "km",
			step: 250,
		});
		expect(build({ type: "duration", minutes: "5" }).change?.goal).toEqual({
			type: "duration",
			target: 5,
			step: 5,
		});
		expect(
			build({ type: "duration", hours: "1", minutes: "30" }).summary
		).toContain("90 min por ocorrência · +15 min");
	});
	it("version changes skip touched days and include the previous rule", () => {
		const model = build({ type: "binary" }, history);
		expect(model.summary).toContain("Antes:");
		expect(model.change).toEqual({
			effective_date: "2026-12-15",
			expected_version_id: "v",
			goal: { type: "binary" },
		});
		const mutation = goalSet(model.change!, "h", {
			newId: () => "id",
			now: () => 123,
		});
		expect(mutation.version.id).toBe("id");
		expect(mutation.created_at).toBe(123);
		expect(
			build({ type: "binary" }, history, { ...habit, archived_at: 123 }).error
		).toContain("próxima ocorrência");
	});
	it("locates invalid fields", () => {
		expect(build({ quantity: "0" }, history).field).toBe("quantity");
		expect(build({ unit: " " }, history).field).toBe("unit");
		expect(build({ quantityStep: "2000" }, history).field).toBe("quantityStep");
		expect(build({ type: "duration", hours: "x" }).field).toBe("hours");
		expect(build({ type: "duration", hours: "1", minutes: "60" }).field).toBe(
			"minutes"
		);
		expect(
			build({ type: "duration", hours: "1", durationStep: "1,5" }).field
		).toBe("durationStep");
	});
	it("only closes a two-step save once the goal succeeds", () => {
		const finish = vi.fn(),
			save = vi.fn();
		finishHabitSave(save, "h", finish);
		expect(save).toHaveBeenCalledWith("h", finish);
		expect(finish).not.toHaveBeenCalled();
		finishHabitSave(undefined, "h", finish);
		expect(finish).toHaveBeenCalledTimes(1);
	});
});
