import type {
	GoalSetMutation,
	GoalProgressEntry,
	Completion,
} from "@habits/contracts";
import { beforeEach, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, resetDb, insertUser } from "./helpers.ts";
import { toHabitRow } from "../src/db/records.ts";
import { habits, completions } from "../src/db/schema.ts";
import {
	getGoalState,
	writeGoal,
	getGoalMutation,
	getGoalSeq,
	readGoalChanges,
	listGoalEntries,
	listTouchedGoalOrigins,
} from "../src/repos/goals.ts";

const user = "0199c9a0-0001-7000-8000-000000000001";
const other = "0199c9a0-0001-7000-8000-000000000002";
const habit_id = "0199c9a0-0001-7000-8000-000000000003";
const date = "2026-12-14";
const set: GoalSetMutation = {
	habit_id,
	mutation_id: crypto.randomUUID(),
	created_at: 1,
	type: "goal.set",
	expected_version_id: null,
	version: {
		id: crypto.randomUUID(),
		effective_date: date,
		goal: { type: "duration", step: 15, target: 60 },
	},
};
const history = [set.version];
const entry: GoalProgressEntry = {
	mutation: {
		type: "progress.add",
		habit_id,
		origin_date: date,
		date,
		goal_version_id: set.version.id,
		mutation_id: crypto.randomUUID(),
		created_at: 2,
		amount: 60,
	},
	delta: 60,
};
const completion: Completion = {
	id: crypto.randomUUID(),
	habit_id,
	date,
	completed_at: 2,
	created_at: 2,
	updated_at: 2,
	deleted_at: null,
};

beforeEach(async () => {
	await resetDb();
	await insertUser(user);
	await insertUser(other);
	await db.insert(habits).values(
		toHabitRow(user, {
			id: habit_id,
			name: "Estudar",
			description: "",
			schedule: { type: "weekdays", days: [1] },
			start_date: date,
			archived_at: null,
			sort_key: "a0",
			created_at: 1,
			updated_at: 1,
			deleted_at: null,
		})
	);
});

async function setup() {
	const seq = await getGoalSeq(db, user);
	const input = {
		expectedSeq: seq,
		revision: 0,
		history,
		change: set,
		completions: [],
	};
	expect(await writeGoal(db, other, { ...input, expectedSeq: 0 })).toBe(false);
	expect(await writeGoal(db, user, input)).toBe(true);
	const expectedSeq = await getGoalSeq(db, user);
	expect(expectedSeq).toBe(seq + 3);
	const [habit] = await db
		.select()
		.from(habits)
		.where(eq(habits.user_id, user));
	expect(habit!.server_seq).toBeGreaterThan(seq);
	expect(await getGoalMutation(db, user, set.mutation_id)).toEqual(set);
	expect(
		await writeGoal(db, user, { ...input, revision: 1, expectedSeq })
	).toBe(false);
	expect(await getGoalState(db, user, habit_id)).toEqual({
		history,
		revision: 1,
	});
	return {
		expectedSeq,
		revision: 1,
		history,
		change: entry,
		completions: [completion],
	};
}

it("commits exactly one concurrent projection and pages its history by account", async () => {
	const input = await setup();
	const race = {
		...input,
		change: {
			...entry,
			mutation: { ...entry.mutation, mutation_id: crypto.randomUUID() },
		},
	};
	const results = await Promise.all([
		writeGoal(db, user, input),
		writeGoal(db, user, race),
	]);
	expect([...results].sort()).toEqual([false, true]);
	const winner = results[0] ? input : race;
	const delta = await readGoalChanges(db, user, input.expectedSeq, 10);
	expect(delta.seq).toBe(input.expectedSeq + 3);
	expect(delta.entries.map((e) => e.entry)).toEqual([winner.change]);
	expect(delta.states).toMatchObject([{ habit_id, history, revision: 2 }]);
	expect(await listGoalEntries(db, user, habit_id, date)).toEqual([
		winner.change,
	]);
	expect(await listGoalEntries(db, user, habit_id, "2026-12-15")).toEqual([]);
	expect(await readGoalChanges(db, user, delta.seq, 10)).toMatchObject({
		entries: [],
		states: [],
	});
	expect(await readGoalChanges(db, other, 0, 10)).toMatchObject({
		entries: [],
		states: [],
	});
	expect(
		await getGoalMutation(db, other, winner.change.mutation.mutation_id)
	).toBeNull();
	const undo: GoalProgressEntry = {
		mutation: {
			habit_id,
			date,
			origin_date: date,
			created_at: 3,
			goal_version_id: set.version.id,
			type: "progress.reverse",
			mutation_id: crypto.randomUUID(),
			entry_id: winner.change.mutation.mutation_id,
		},
		delta: -60,
	};
	const next = {
		...input,
		change: undo,
		revision: 2,
		completions: [{ ...completion, deleted_at: 3, updated_at: 3 }],
	};
	expect(await writeGoal(db, user, next)).toBe(false);
	expect(
		await writeGoal(db, user, { ...next, expectedSeq: delta.seq, revision: 1 })
	).toBe(false);
	expect(await db.select().from(completions)).toMatchObject([
		{ deleted_at: null },
	]);
	expect(await writeGoal(db, user, { ...next, expectedSeq: delta.seq })).toBe(
		true
	);
	expect(await db.select().from(completions)).toMatchObject([
		{ deleted_at: 3 },
	]);
	expect(await listTouchedGoalOrigins(db, user, habit_id, date)).toEqual([
		date,
	]);
	expect(
		await listTouchedGoalOrigins(db, user, habit_id, "2026-12-15")
	).toEqual([]);
	expect(await listTouchedGoalOrigins(db, other, habit_id, date)).toEqual([]);
	expect((await readGoalChanges(db, user, 0, 1)).entries).toHaveLength(1);
});

it("rolls back every statement on a conflicting projection id", async () => {
	const input = await setup();
	await expect(
		writeGoal(db, user, {
			...input,
			completions: [completion, { ...completion, date: "2026-12-15" }],
		})
	).rejects.toThrow();
	expect(await getGoalSeq(db, user)).toBe(input.expectedSeq);
	expect(
		await getGoalMutation(db, user, entry.mutation.mutation_id)
	).toBeNull();
	expect(await getGoalState(db, user, habit_id)).toMatchObject({ revision: 1 });
	expect(await db.select().from(completions)).toHaveLength(0);
});
