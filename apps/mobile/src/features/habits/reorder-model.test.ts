import { it, expect } from "vitest";
import {
	canMoveItems,
	orderVersion,
	dropIndex,
	edgeStep,
} from "./reorder-model.ts";
import { moveHabit, withSortKeys } from "@habits/core";

const rows = [
	{ y: 100, height: 60 },
	{ y: 160, height: 140 },
	{ y: 300, height: 60 },
];
it("keeps weekly and daily sections independent even without daily habits", () => {
	expect(canMoveItems(0, 0)).toBe(false);
	expect(canMoveItems(1, 1)).toBe(false);
	expect(canMoveItems(0, 2)).toBe(true);
	expect(canMoveItems(2, 0)).toBe(true);
});
it("respects wrapped rows, the source slot and both section boundaries", () => {
	expect(dropIndex(rows, 0, 229)).toBe(0);
	expect(dropIndex(rows, 0, 231)).toBe(1);
	expect(dropIndex(rows, 2, 130)).toBe(1);
	expect(dropIndex(rows, 1, 155)).toBe(1);
	expect(dropIndex(rows, 1, 99)).toBeNull();
	expect(dropIndex(rows, 1, 361)).toBeNull();
	expect(dropIndex([], 0, 0)).toBeNull();
});
it("yields the same order as arrow moves and skips a drop at the origin", () => {
	const items = ["a0", "a1", "a2"].map((sort_key) => ({
		id: sort_key,
		created_at: 1,
		sort_key,
	}));
	const move = (list: typeof items, to: number) =>
		withSortKeys(list, moveHabit(list, "a2", to));
	expect(move(items, dropIndex(rows, 2, 110)!)).toEqual(
		move(move(items, 1), 0)
	);
	expect(moveHabit(items, "a2", dropIndex(rows, 2, 320)!)).toEqual([]);
});
it("scrolls only near an edge and accelerates towards it", () => {
	expect(edgeStep(5, 500)).toBeLessThan(edgeStep(40, 500));
	expect(edgeStep(495, 500)).toBe(-edgeStep(5, 500));
	for (const y of [-1, 200, 501]) expect(edgeStep(y, 500)).toBe(0);
});
it("invalidates stale destinations when order, membership or revisions change", () => {
	const a = { id: "a", name: "A", revision: 1 },
		b = { ...a, id: "b" };
	const start = orderVersion([a, b]);
	for (const items of [
		[a],
		[b, a],
		[a, { ...b, name: "Uma descrição que muda a altura da linha" }],
		[a, { ...b, revision: 2 }],
		[a, { ...b, sort_key: "a0" }],
	])
		expect(orderVersion(items)).not.toBe(start);
	expect(orderVersion([{ ...a }, b])).toBe(start);
});
it("moves from the bottom to the top across a long list of variable heights", () => {
	let y = 200;
	const list = Array.from({ length: 250 }, (_, i) => {
		const row = { y, height: 60 + 20 * (i % 4) };
		y += row.height;
		return row;
	});
	expect(dropIndex(list, 249, 200)).toBe(0);
	expect(dropIndex(list, 249, 199)).toBeNull();
	expect(dropIndex(list, 0, y)).toBe(249);
	expect(dropIndex(list, 0, y + 1)).toBeNull();
});
