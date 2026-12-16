import { describe, it, expect } from "vitest";
import type { Habit, DesktopOrganization } from "@habits/contracts";
import {
	managementLists,
	filterManagementHistory,
	isHistoryArchived,
} from "./management.ts";
import { NO_RESCHEDULES, rescheduleIndex } from "./reschedule-index.ts";
import { todayView } from "./overdue.ts";
import { newHabit } from "./sync.ts";

const today = "2026-01-10";
const options = { timeZone: "America/Sao_Paulo", reschedules: NO_RESCHEDULES };
const task = (id: string, date = "2026-01-09") =>
	newHabit(
		{
			id,
			name: "Revisão",
			start_date: date,
			schedule: { type: "once", date },
			sort_key: "a0",
		},
		1
	);
const input = { today, options, firsts: {} };
const routine: Habit = {
	...task("r"),
	schedule: { type: "weekdays", days: [1, 2] },
};
describe("management", () => {
	it("keeps today's actionable overdue tasks until day 15, including across a year boundary", () => {
		const habits = [
			task("a", "2025-12-26"),
			task("b", "2025-12-25"),
			{
				...task("c"),
				schedule: { type: "deadline" as const, due_date: "2026-01-09" },
			},
		];
		const day = todayView(habits, [], today, options);
		const lists = managementLists({ ...input, habits, day });
		expect(lists.active.map((row) => row.habit.id)).toEqual(["a", "c"]);
		expect(lists.active.every((row) => row.status === "overdue")).toBe(true);
		expect(lists.history[0]?.status).toBe("expired");
		expect(managementLists({ ...input, habits })).toEqual(lists);
	});
	it("respects postponed dates and early completion", () => {
		const habits = [task("a")];
		const reschedules = rescheduleIndex(
			[
				{
					id: "m",
					habit_id: "a",
					original_date: "2026-01-09",
					from_date: "2026-01-09",
					to_date: "2026-01-12",
					sequence: 1,
					deleted_at: null,
				},
			],
			[]
		);
		const args = { ...input, options: { ...options, reschedules }, habits };
		expect(managementLists(args).active[0]?.status).toBe("scheduled");
		expect(
			managementLists({ ...args, firsts: { a: today } }).history[0]?.status
		).toBe("completed");
	});
	it("moves a late check to history and an undo back to Active", () => {
		const habits = [task("a")];
		const day = todayView(
			habits,
			[{ habit_id: "a", date: today, deleted_at: null }],
			today,
			options
		);
		expect(managementLists({ ...input, habits, day }).history[0]).toMatchObject(
			{ completedOn: today, status: "completed" }
		);
		expect(
			managementLists({
				...input,
				habits,
				day: todayView(habits, [], today, options),
			}).active[0]?.status
		).toBe("overdue");
	});
	it("distinguishes pauses, inclusive end dates, cancellation and legacy archives", () => {
		const habits = [
			routine,
			{
				...routine,
				id: "p",
				lifecycle: {
					end_date: null,
					pauses: [{ start_date: today, resume_date: "2026-01-11" }],
				},
			},
			{
				...routine,
				id: "e",
				lifecycle: { end_date: "2026-01-09", pauses: [] },
			},
			{ ...routine, id: "i", lifecycle: { end_date: today, pauses: [] } },
			{
				...task("c"),
				archived_at: 2,
				lifecycle: { end_date: null, pauses: [], cancelled: true as const },
			},
			{ ...task("a"), archived_at: 3 },
			{ ...task("gone"), deleted_at: 1 },
		];
		const { active, history } = managementLists({ ...input, habits });
		expect(active.map((i) => i.status)).toEqual(["active", "paused", "active"]);
		expect(history.map((i) => i.status)).toEqual([
			"ended",
			"cancelled",
			"archived",
		]);
	});
	it("separates legacy archives from cancellations and moves cards without changing status", () => {
		const habits = [
			{ ...task("archived"), archived_at: 2 },
			{
				...task("cancelled"),
				archived_at: 2,
				lifecycle: { end_date: null, pauses: [], cancelled: true as const },
			},
			task("done"),
		];
		const { history } = managementLists({
			...input,
			habits,
			firsts: { done: today },
		});
		const filters = { kind: null, status: null, search: "  ", archived: true };
		expect(filterManagementHistory(history, filters)).toEqual([history[0]]);
		const placements = { archived: false, done: true };
		expect(
			filterManagementHistory(history, { ...filters, placements })
		).toEqual([history[2]]);
		expect(
			filterManagementHistory(history, {
				...filters,
				placements,
				archived: false,
			})
		).toEqual([history[0], history[1]]);
		for (const archived of [true, false]) {
			expect(
				filterManagementHistory(history, {
					...filters,
					archived,
					placements,
					search: " revisao ",
				})
			).toEqual(history);
			expect(
				filterManagementHistory(history, {
					...filters,
					archived,
					placements,
					search: "revisão",
					status: "completed",
				})
			).toEqual([history[2]]);
		}
		expect(history.map((row) => row.status)).toEqual([
			"archived",
			"cancelled",
			"completed",
		]);
	});
	it("groups only explicit links, keeps history with a live primary and matches filters on a single occurrence", () => {
		const habits = [
			task("a", today),
			{ ...task("b"), name: "Médico" },
			task("c"),
			task("d"),
		];
		const organization: DesktopOrganization = {
			version: 1,
			classifications: { d: "routine" },
			merges: [
				{
					id: "m",
					primaryId: "a",
					sourceIds: ["b", "c"],
					effectiveDate: today,
					startDate: "2026-01-09",
				},
			],
		};
		const args = {
			...input,
			organization,
			habits,
			firsts: { b: "2026-01-09", d: today },
		};
		const { active, history } = managementLists(args);
		expect(active[0]?.occurrences).toHaveLength(3);
		expect(history).toHaveLength(2);
		expect(history[0]?.occurrences).toHaveLength(2);
		const filters = {
			search: " MEDICO ",
			kind: "task" as const,
			status: "completed" as const,
		};
		expect(filterManagementHistory(history, filters)).toEqual([history[0]]);
		expect(
			filterManagementHistory(history, { ...filters, status: "linked" })
		).toEqual([]);
		expect(
			filterManagementHistory(history, {
				...filters,
				search: "",
				kind: "routine",
			})
		).toEqual([history[1]]);
		const done = managementLists({
			...args,
			firsts: { ...args.firsts, a: today },
		});
		expect(done.history[0]?.occurrences).toHaveLength(3);
		expect(done.active).toHaveLength(0);
		const placements = { a: true, b: false };
		for (const cards of [history, done.history]) {
			expect(isHistoryArchived(cards[0]!, placements)).toBe(true);
			expect(
				filterManagementHistory(cards, {
					...filters,
					archived: false,
					placements,
				})
			).toEqual([cards[0]]);
			expect(
				filterManagementHistory(cards, {
					kind: null,
					status: null,
					search: "",
					archived: true,
					placements,
				})
			).toEqual([cards[0]]);
		}
	});
});
