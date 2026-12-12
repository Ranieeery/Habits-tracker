import type { DesktopOrganization, Habit } from "@habits/contracts";
import { describe, expect, it } from "vitest";
import {
	activeMerges,
	classificationMenuState,
	findMergeWriteConflict,
	habitClassification,
	matchesHabitName,
	mergedSourceIds,
} from "./organization.ts";

function makeHabit(id: string, overrides: Partial<Habit> = {}): Habit {
	return {
		id,
		name: "Hábito",
		description: "",
		schedule: { type: "once", date: "2026-10-10" },
		start_date: "2026-10-10",
		archived_at: null,
		sort_key: "a0",
		created_at: 1,
		updated_at: 1,
		deleted_at: null,
		...overrides,
	};
}

const PRIMARY_ID = "00000000-0000-7000-8000-000000000001";
const SOURCE_ID = "00000000-0000-7000-8000-000000000002";
const OTHER_ID = "00000000-0000-7000-8000-000000000003";
const MERGE_ID = "00000000-0000-7000-8000-000000000099";

describe("organization helpers", () => {
	const org: DesktopOrganization = {
		version: 2,
		classifications: { [OTHER_ID]: "task" },
		merges: [
			{
				id: MERGE_ID,
				primaryId: PRIMARY_ID,
				sourceIds: [SOURCE_ID],
				effectiveDate: "2026-10-15",
				startDate: "2026-10-01",
			},
		],
	};

	it("classifies merge participants as task, then explicit override, then schedule default", () => {
		const routineSchedule = makeHabit(PRIMARY_ID, {
			schedule: { type: "weekdays", days: [1, 3, 5] },
		});
		expect(habitClassification(routineSchedule, org)).toBe("task");
		expect(
			habitClassification(
				makeHabit(OTHER_ID, {
					schedule: { type: "weekdays", days: [1, 3, 5] },
				}),
				org
			)
		).toBe("task");
		expect(
			habitClassification(
				makeHabit("00000000-0000-7000-8000-000000000004", {
					schedule: { type: "weekdays", days: [1] },
				}),
				org
			)
		).toBe("routine");
		expect(
			habitClassification(
				makeHabit("00000000-0000-7000-8000-000000000005", {
					schedule: { type: "future_v9" },
				}),
				org
			)
		).toBeNull();
	});

	it("suspends merges when primary is soft-deleted and reactivates on restore", () => {
		const livePrimary = makeHabit(PRIMARY_ID);
		const deletedPrimary = makeHabit(PRIMARY_ID, { deleted_at: 100 });
		const source = makeHabit(SOURCE_ID);

		expect(activeMerges([livePrimary, source], org.merges)).toHaveLength(1);
		expect([...mergedSourceIds([livePrimary, source], org)]).toEqual([
			SOURCE_ID,
		]);

		expect(activeMerges([deletedPrimary, source], org.merges)).toHaveLength(0);
		expect([...mergedSourceIds([deletedPrimary, source], org)]).toEqual([]);
	});

	it("matches habit names ignoring accents and case", () => {
		expect(matchesHabitName("Revisão médica", "revisao")).toBe(true);
		expect(matchesHabitName("Ação rápida", "  ACAO  ")).toBe(true);
		expect(matchesHabitName("Meditar", "correr")).toBe(false);
	});

	it("detects write conflicts on merged source and unified historical dates", () => {
		const habits = [makeHabit(PRIMARY_ID), makeHabit(SOURCE_ID)];
		expect(
			findMergeWriteConflict(SOURCE_ID, "2026-10-16", habits, org.merges)
		).toEqual({
			reason: "merged_source",
			merge_id: MERGE_ID,
			primary_id: PRIMARY_ID,
			effective_date: "2026-10-15",
		});
		expect(
			findMergeWriteConflict(PRIMARY_ID, "2026-10-14", habits, org.merges)
		).toEqual({
			reason: "merged_history",
			merge_id: MERGE_ID,
			primary_id: PRIMARY_ID,
			effective_date: "2026-10-15",
		});
		expect(
			findMergeWriteConflict(PRIMARY_ID, "2026-10-15", habits, org.merges)
		).toBeNull();
		expect(
			findMergeWriteConflict(
				SOURCE_ID,
				"2026-10-16",
				[makeHabit(PRIMARY_ID, { deleted_at: 50 }), makeHabit(SOURCE_ID)],
				org.merges
			)
		).toBeNull();
	});
});

describe("classification menu", () => {
	it.each(["task", "routine"] as const)(
		"pins and restores %s without offering the current category",
		(current) => {
			const opposite = current === "task" ? "routine" : "task";
			const auto = classificationMenuState(current, undefined);
			expect(auto.description).toContain("Automática");
			expect(auto.actions.map((a) => a.value)).toEqual([opposite, current]);
			expect(auto.actions[1]?.label).toBe("Fixar classificação atual");
			const manual = classificationMenuState(current, current);
			expect(manual.description).toContain("Manual");
			expect(manual.actions.map((a) => a.value)).toEqual([opposite, null]);
		}
	);
	it("allows both categories when no default exists", () => {
		expect(
			classificationMenuState(null, undefined).actions.map((a) => a.value)
		).toEqual(["task", "routine"]);
	});
});
