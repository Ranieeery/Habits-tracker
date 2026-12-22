import { DatabaseSync } from "node:sqlite";
import { expect, it, vi } from "vitest";
import { dayItems, scheduledNotifications } from "@habits/core";
import { at, date, user, settings, setup } from "./testing/projection.ts";
import { localWeekly } from "./weekly-projection.ts";

const yesterday = "2026-12-25",
	tomorrow = "2026-12-27";
const preferences = { ...settings, reminder_time: "23:45" };
const routine = {
	name: "Task",
	description: "Private text",
	start_date: date,
	schedule: { type: "once" as const, date },
};

async function compare(
	ctx: Awaited<ReturnType<typeof setup>>,
	daily: number,
	overdue: number,
	weekly = 0,
	urgent = weekly
) {
	const { repo, open } = ctx;
	const store = open();
	const count = await store.counts();
	const day = dayItems(await repo.getDay(date));
	const pending = day.items.filter(
		(item) => !item.done && !item.completedOn && !item.mergedHistory
	);
	expect(
		pending.filter(
			(item) => !item.overdueSince && (!item.dueDate || item.dueDate === date)
		)
	).toHaveLength(daily);
	expect(pending.filter((item) => item.overdueSince)).toHaveLength(overdue);
	expect(await store.readWidget(user, at)).toMatchObject({
		daily,
		overdue,
		weekly,
	});
	const snapshot = await store.readInsightRange(
		user,
		{ from: date, to: date },
		at,
		ctx.newId
	);
	if (snapshot.status !== "ready") throw Error("No snapshot");
	const { facts } = snapshot;
	// The cron sees the equivalent facts after sync, without local target metadata.
	const server = scheduledNotifications({
		date,
		nowMs: at,
		state: "ready",
		settings: preferences,
		facts: { ...facts, goalStates: [] },
	});
	for (const kind of ["digest", "reminder"] as const) {
		const local = await store.readNotification(user, { kind, date, nowMs: at });
		expect(local).toMatchObject({
			daily,
			overdue,
			weekly: kind === "digest" ? weekly : urgent,
			message: server[kind].message,
		});
		expect(JSON.stringify(local)).not.toContain(routine.description);
	}
	expect(await store.counts()).toEqual(count);
}

it("keeps tomorrow, paused, merged, missed, excused and postponed rows out of daily actions while counting recovery separately", async () => {
	const ctx = await setup();
	const { repo, store, newId } = ctx;
	await store.setSettings(preferences);
	const due = await repo.createHabit({
		...routine,
		name: "Due",
		schedule: { type: "deadline", due_date: tomorrow },
	});
	await store.applyPullPage({
		changes: {
			habits: [
				{
					...routine,
					id: newId(),
					name: "Yesterday",
					start_date: yesterday,
					schedule: { type: "once", date: yesterday },
					created_at: at - 86400000,
					updated_at: at - 86400000,
					archived_at: null,
					deleted_at: null,
					sort_key: "a0",
				},
			],
			completions: [],
		},
		cursor: "p",
		has_more: false,
	});
	await repo.createHabit({
		...routine,
		schedule: { type: "weekdays", days: [6] },
		lifecycle: {
			end_date: null,
			pauses: [{ start_date: date, resume_date: tomorrow }],
		},
	});
	for (const kind of ["missed", "excused"] as const) {
		const item = await repo.createHabit(routine);
		await repo.setException(item.id, {
			date,
			exception: { kind, date },
			expected: null,
		});
	}
	const move = await repo.createHabit(routine);
	const postponement = await repo.rescheduleHabit(move.id, {
		id: newId(),
		original_date: date,
		from_date: date,
		to_date: tomorrow,
		sequence: 1,
	});
	const main = await repo.createHabit(routine);
	const source = await repo.createHabit(routine);
	await store.setDesktopOrganization(
		{
			version: 2,
			classifications: {},
			merges: [
				{
					id: newId(),
					primaryId: main.id,
					sourceIds: [source.id],
					effectiveDate: date,
					startDate: date,
				},
			],
		},
		{ snapshotSeq: 5 }
	);
	await compare(ctx, 1, 1);
	await repo.setCompletion(due.id, date, true);
	await compare(ctx, 1, 1);
	await repo.undoReschedule(move.id, postponement.id);
	await compare(ctx, 2, 1);
});

it("distinguishes weekly work from the daily goal and only reminds for urgent weeks", async () => {
	const ctx = await setup();
	const { store, newId } = ctx;
	await store.setSettings(preferences);
	for (const target of [1, 2]) {
		const habit_id = newId();
		await localWeekly(store, user, date, date, at, habit_id, {
			type: "weekly.create",
			habit_id,
			name: "Workout",
			start_date: date,
			created_at: at,
			mutation_id: newId(),
			version: {
				id: newId(),
				effective_date: "2026-12-20",
				goal: { type: "days", target },
			},
		});
	}
	await compare(ctx, 0, 0, 2, 1);
});

it("does not add a SQL read per habit when projecting the digest", async () => {
	async function measure(size: number) {
		const { store, repo } = await setup();
		await store.setSettings(preferences);
		for (let i = 0; i < size; i++)
			await repo.createHabit({ ...routine, name: "Sample " + i });
		const read = () =>
			store.readNotification(user, { kind: "digest", date, nowMs: at });
		await read();
		const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
		try {
			expect((await read())?.daily).toBe(size);

			return prepare.mock.calls.length;
		} finally {
			prepare.mockRestore();
		}
	}
	const small = await measure(1);
	expect(small).toBeGreaterThan(0);
	expect(await measure(30)).toBe(small);
});
