import { expect, it } from "vitest";
import { notificationDecision } from "@habits/core";
import { at, date, user, settings, setup } from "./testing/projection.ts";
import { localWeekly } from "./weekly-projection.ts";

const reminder = {
	kind: "reminder",
	date,
	nowMs: at,
	allowCompletion: true,
} as const;
const digest = {
	kind: "digest",
	date,
	nowMs: Date.parse("2026-12-26T12:00:00Z"),
} as const;
const preferences = { ...settings, reminder_time: "23:45" };
const routine = {
	name: "Leitura",
	description: "Nota privada",
	start_date: date,
	schedule: { type: "weekdays" as const, days: [6] },
};

it("matches the shared decision with one offline creation, completion and undo across restarts", async () => {
	const { store, repo, open } = await setup();
	await store.setSettings(preferences);
	const habit = await repo.createHabit(routine);
	const expected = notificationDecision({
		...reminder,
		state: "ready",
		settings: preferences,
		facts: {
			habits: [habit],
			completions: [],
			reschedules: [],
			merges: [],
			weeklyRoutines: [],
			weeklyEntries: [],
			goalStates: [],
		},
	});
	const counts = await store.counts();
	const decision = await open().readNotification(user, reminder);
	expect(decision).toMatchObject({
		status: "show",
		daily: 1,
		overdue: 0,
		weekly: 0,
		inWindow: true,
		action: "complete",
		target: { habitId: habit.id },
	});
	expect(decision?.message).toEqual(expected.message);
	expect(JSON.stringify(decision)).not.toContain(routine.description);
	expect(await store.counts()).toEqual(counts);
	await repo.setCompletion(habit.id, date, true);
	expect(await open().readNotification(user, reminder)).toMatchObject({
		status: "remove",
		target: null,
	});
	await repo.setCompletion(habit.id, date, false);
	expect(await open().readNotification(user, reminder)).toEqual(decision);
	await store.setSettings({ ...preferences, timezone: "UTC" });
	expect(await store.readNotification(user, reminder)).toMatchObject({
		status: "remove",
		target: null,
	});
});

it("keeps tomorrow's deadline in a digest without daily obligations and honors hidden titles", async () => {
	const { store, repo } = await setup();
	await repo.createHabit({
		...routine,
		name: "Pagar",
		schedule: { type: "deadline", due_date: "2026-12-27" },
	});
	const decision = await store.readNotification(user, digest);
	expect(decision).toMatchObject({ status: "show", inWindow: true, daily: 0 });
	expect(decision?.message?.body).toContain("Pagar");
	await store.setSettings({ ...settings, show_titles_in_notifications: false });
	const hidden = await store.readNotification(user, digest);
	expect(hidden?.status).toBe("show");
	expect(JSON.stringify(hidden)).not.toContain("Pagar");
});

it("combines pending weekly and daily edits once and never completes a collective reminder", async () => {
	const { store, repo, newId, open } = await setup();
	await store.setSettings(preferences);
	await repo.createHabit(routine);
	const id = newId();
	await localWeekly(store, user, date, date, at, id, {
		type: "weekly.create",
		habit_id: id,
		name: "Treino",
		start_date: date,
		created_at: at,
		mutation_id: newId(),
		version: {
			id: newId(),
			effective_date: "2026-12-20",
			goal: { type: "days", target: 1 },
		},
	});
	const before = await store.counts();
	expect(await open().readNotification(user, reminder)).toMatchObject({
		status: "show",
		daily: 1,
		weekly: 1,
		action: "review",
		target: null,
	});
	expect(await store.counts()).toEqual(before);
});

it("withholds content for mixed cursors, failed writes and missing or replaced sessions", async () => {
	const { store, repo } = await setup();
	await store.setSettings(preferences);
	await repo.createHabit(routine);
	expect(await store.readNotification("other", reminder)).toBeNull();
	await store.setMeta("initial_sync_done", null);
	const withheld = {
		status: "preserve",
		message: null,
		daily: null,
		target: null,
	};
	expect(await store.readNotification(user, reminder)).toMatchObject(withheld);
	await store.setMeta("initial_sync_done", "1");
	await store.setDesktopOrganization(
		{ version: 2, classifications: {}, merges: [] },
		{ snapshotSeq: 6 }
	);
	expect(await store.readNotification(user, reminder)).toMatchObject(withheld);
	await store.setDesktopOrganization(
		{ version: 3, classifications: {}, merges: [] },
		{ snapshotSeq: 5 }
	);
	expect((await store.readNotification(user, reminder))?.daily).toBe(1);
	await store.failEntries([
		{
			mutationId: (await store.readOutbox())[0]!.mutation.mutation_id,
			error: { code: "conflict", message: "Failed" },
		},
	]);
	expect(await store.readNotification(user, reminder)).toMatchObject(withheld);
	await store.ensureUser("other");
	expect(await store.readNotification(user, reminder)).toBeNull();
	expect(await store.readNotification("other", reminder)).toBeNull();
});
