import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
	date,
	settings,
	setup,
	user,
} from "../../data/local/testing/projection.ts";
import {
	invalidateNotifications,
	refreshNotifications,
} from "../../data/notification-revision.ts";
import { invalidatePushRegistration } from "../../data/push-registration.ts";
import { createDaySummary } from "./day-summary.ts";

const nine = Date.parse(date + "T09:00:00-03:00");
const routine = {
	name: "Leitura",
	description: "Não exibir",
	start_date: date,
	schedule: { type: "once" as const, date },
};
beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(nine);
});
afterEach(() => {
	vi.useRealTimers();
});
const settle = () => vi.advanceTimersByTimeAsync(100);
async function mount() {
	const { store, repo } = await setup();
	const source = createDaySummary({ local: store, now: Date.now }, settings);
	const changed = vi.fn();
	const stop = source.subscribe(changed);
	return { store, repo, stop, changed, read: source.getSnapshot };
}

it("includes offline changes only in the local morning and never schedules a second alert", async () => {
	vi.setSystemTime(nine - 30000);
	const { repo, store, read, stop } = await mount();
	const habit = await repo.createHabit(routine);
	await settle();
	expect(read()).toBeNull();
	await vi.advanceTimersByTimeAsync(30000);
	expect(read()).toMatchObject({
		pending: true,
		title: "Resumo do dia",
		daily: 1,
		overdue: 0,
		weekly: 0,
	});
	expect(JSON.stringify(read())).not.toContain(routine.description);
	await repo.setCompletion(habit.id, date, true);
	invalidateNotifications(store);
	await settle();
	expect(read()).toBeNull();
	await repo.createHabit({
		...routine,
		name: "Pagar",
		schedule: { type: "deadline", due_date: "2026-12-27" },
	});
	invalidateNotifications(store);
	await settle();
	expect(read()?.daily).toBe(0);
	expect(read()?.body).toContain("Pagar");
	await vi.advanceTimersByTimeAsync(nine + 3 * 3600000 - Date.now());
	expect(read()).toBeNull();
	stop();
});

it("clears the pending indicator after the server confirms an offline creation without counting it twice", async () => {
	const { repo, store, read, stop } = await mount();
	const habit = await repo.createHabit(routine);
	await settle();
	expect(read()).toMatchObject({ pending: true, daily: 1 });
	const sent = await store.readOutbox();
	await store.applyPushResults(sent, [
		{
			mutation_id: sent[0]!.mutation.mutation_id,
			status: "applied",
			canonical_id: habit.id,
		},
	]);
	await store.applyPullPage({
		changes: { habits: [habit], completions: [] },
		cursor: "next",
		has_more: false,
	});
	invalidateNotifications(store);
	await settle();
	expect(read()).toMatchObject({ pending: false, daily: 1 });
	stop();
});

it("coalesces writes and deliveries, hides incomplete mirrors, and stops on logout", async () => {
	const { repo, store, read, stop } = await mount();
	const spy = vi.spyOn(store, "readNotification");
	await repo.createHabit(routine);
	invalidateNotifications(store);
	refreshNotifications(store);
	invalidateNotifications(store);
	await settle();
	expect(spy).toHaveBeenCalledTimes(1);
	expect(read()).toBeTruthy();
	await store.setMeta("initial_sync_done", null);
	invalidateNotifications(store);
	await settle();
	expect(read()).toBeNull();
	await store.setMeta("initial_sync_done", "1");
	invalidateNotifications(store);
	await settle();
	expect(read()).toBeTruthy();
	await invalidatePushRegistration(store);
	expect(read()).toBeNull();
	invalidateNotifications(store);
	await settle();
	expect(read()).toBeNull();
	stop();
});

it("discards an in-flight read superseded by a newer write", async () => {
	const { repo, store, read, changed, stop } = await mount();
	await repo.createHabit(routine);
	const result = await store.readNotification(user, {
		date,
		kind: "digest",
		nowMs: nine,
	});
	expect(result?.message).toBeTruthy();
	const deferred = Promise.withResolvers<typeof result>();
	vi.spyOn(store, "readNotification").mockImplementationOnce(
		() => deferred.promise
	);
	await settle();
	invalidateNotifications(store);
	deferred.resolve(result);
	await vi.advanceTimersByTimeAsync(1);
	expect(changed).not.toHaveBeenCalled();
	await settle();
	expect(read()).toBeTruthy();
	stop();
});

it("removes stale content on a changed title preference, timezone or digest switch", async () => {
	const { repo, store, read, stop } = await mount();
	await repo.createHabit(routine);
	await settle();
	expect(read()).toBeTruthy();
	for (const change of [
		{ show_titles_in_notifications: false },
		{ timezone: "UTC" },
		{ morning_digest_enabled: false },
	]) {
		await store.setSettings({ ...settings, ...change });
		await settle();
		expect(read()).toBeNull();
		await store.setSettings(settings);
		await settle();
		expect(read()).toBeTruthy();
	}
	stop();
});
