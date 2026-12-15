import { beforeEach, describe, expect, it, vi } from "vitest";
import Storage from "expo-sqlite/kv-store";
import type { DayItem } from "@habits/core";
import type { Habit } from "@habits/contracts";
import { dayRows, dayRowKey, readDayOrder, saveDayOrder } from "./day-order.ts";

vi.mock("expo-sqlite/kv-store", () => ({
	default: { getItemSync: vi.fn(), setItemSync: vi.fn() },
}));

describe("device day order", () => {
	beforeEach(() => vi.resetAllMocks());
	it("persists the preference outside of the account and the sync queue", () => {
		const data = new Map<string, string>();
		vi.mocked(Storage.getItemSync).mockImplementation(
			(key) => data.get(key) ?? null
		);
		vi.mocked(Storage.setItemSync).mockImplementation((key, value) => {
			data.set(key, String(value));
		});
		expect(readDayOrder()).toBe("pending");
		expect(saveDayOrder("custom")).toBe(true);
		expect(readDayOrder()).toBe("custom");
		expect(saveDayOrder("pending")).toBe(true);
		expect(readDayOrder()).toBe("pending");
	});
	it("keeps the default when storage is unavailable", () => {
		vi.mocked(Storage.getItemSync).mockImplementation(() => {
			throw new Error();
		});
		vi.mocked(Storage.setItemSync).mockImplementation(() => {
			throw new Error();
		});
		expect(readDayOrder()).toBe("pending");
		expect(saveDayOrder("custom")).toBe(false);
	});
});

const example = (id: string, done = false): DayItem => ({
	habit: { id } as Habit,
	done,
	dueDate: null,
	completedOn: null,
	overdueSince: null,
});
const recovered = {
	...example("recovered", true),
	overdueSince: "2026-12-11",
} as const;
const pending = example("pending");
const deadline = { ...example("deadline"), dueDate: "2026-12-13" } as const;
const doneDeadline = {
	...example("other", true),
	dueDate: "2026-12-15",
} as const;
const items = [recovered, pending, deadline, doneDeadline];
describe("virtualized day list", () => {
	it("keeps one deadline heading and stable keys when the completed group expands", () => {
		const expanded = dayRows(items, "pending", true);
		const collapsed = dayRows(items, "pending", false);
		expect(expanded.dueStart).toBe(1);
		expect(expanded.rows).toEqual([
			pending,
			deadline,
			{ completedCount: 2 },
			recovered,
			doneDeadline,
		]);
		expect(collapsed.rows.map(dayRowKey)).toEqual([
			"pending",
			"deadline",
			"completed-heading",
		]);
		expect(expanded.rows.slice(0, 3).map(dayRowKey)).toEqual(
			collapsed.rows.map(dayRowKey)
		);
	});
	it("keeps an expander after the last completion and no heading after undo", () => {
		expect(dayRows([doneDeadline], "pending", false)).toEqual({
			rows: [{ completedCount: 1 }],
			dueStart: -1,
		});
		expect(dayRows([deadline], "pending", false)).toEqual({
			rows: [deadline],
			dueStart: 0,
		});
	});
	it("keeps custom order and preserves the position of optimistic checks until feedback completes", () => {
		expect(dayRows(items, "custom", false)).toEqual({
			rows: items,
			dueStart: 2,
		});
		const holding = new Set(["deadline"]);
		const checked = { ...deadline, done: true };
		expect(dayRows([checked], "pending", false, holding).rows).toEqual([
			checked,
		]);
		expect(dayRows([deadline], "pending", false, holding).rows).toEqual([
			deadline,
		]);
		expect(dayRows([checked], "pending", false).rows).toEqual([
			{ completedCount: 1 },
		]);
	});
});
