import { expect, it, vi } from "vitest";
import {
	setup,
	settings,
	date,
	at,
	user,
} from "../../data/local/testing/projection.ts";
import {
	invalidateNotifications,
	refreshNotifications,
} from "../../data/notification-revision.ts";
import {
	invalidatePushRegistration,
	startNotificationSession,
} from "../../data/push-registration.ts";
import { reconcileTray, watchTray } from "./tray.ts";

async function fixture() {
	const { store, repo, newId } = await setup();
	const binding = newId();
	await store.setPushBinding(user, binding);
	await store.setSettings({ ...settings, reminder_time: "23:45" });
	const status = { clockSkewMs: 0 };
	const services = {
		local: store,
		now: () => at,
		auth: { getCookie: async () => "session" },
		sync: { getStatus: () => status },
	};
	function entry(
		identifier: string,
		extra: Record<string, unknown> = {},
		kind = "reminder"
	) {
		return {
			request: {
				identifier,
				content: {
					data: {
						kind,
						url: "/day/hoje",
						notice: JSON.stringify({
							v: 1,
							kind,
							binding,
							date,
							generated_at: at - 100,
							expires_at: at + 100,
							show_titles: true,
							facts_seq: 5,
							organization_version: 1,
							...extra,
						}),
					},
				},
			},
		};
	}
	const entries = [entry("one")];
	const tray = {
		list: vi.fn(async () => entries.slice()),
		dismiss: vi.fn(async (id: string) => {
			const i = entries.findIndex((e) => e.request.identifier === id);
			if (i >= 0) entries.splice(i, 1);
		}),
	};
	const create = () =>
		repo.createHabit({
			name: "Ler",
			description: "",
			start_date: date,
			schedule: { type: "once", date },
		});
	return {
		services,
		store,
		repo,
		newId,
		status,
		entries,
		entry,
		tray,
		create,
		run: () => reconcileTray(services, tray),
	};
}

it("withdraws an empty reminder after an offline completion without consuming receipts or reposting on undo", async () => {
	const { create, repo, tray, run, store } = await fixture();
	const habit = await create();
	await run();
	expect(tray.dismiss).not.toHaveBeenCalled();
	await repo.setCompletion(habit.id, date, true);
	const before = await store.counts();
	await run();
	expect(tray.dismiss).toHaveBeenCalledWith("one");
	expect(await store.counts()).toEqual(before);
	expect(await store.getMeta("notice_reminder")).toBeNull();
	await repo.setCompletion(habit.id, date, false);
	await run();
	expect(tray.dismiss).toHaveBeenCalledTimes(1);
});

it("leaves invalid, foreign, legacy, ambiguous and newer envelopes alone", async () => {
	const { entries, entry, run, tray, newId } = await fixture();
	entries.push(
		entry("new", { facts_seq: 6 }),
		entry("org", { organization_version: 2 }),
		entry("other", { binding: newId() }),
		entry("future", { generated_at: at + 1 }),
		entry("unsupported", { v: 2 }),
		entry("private", { name: "unexpected" }),
		entry(""),
		entry("expo-notifications://foreign_notifications?id=1"),
		entry("duplicate"),
		entry("duplicate"),
		entry("test", {}, "test")
	);
	for (const [key, patch] of Object.entries({
		bad: { notice: "{" },
		long: { notice: "x".repeat(1025) },
		legacy: { notice: undefined },
		url: { url: "/" },
		kind: { kind: "digest" },
	})) {
		const item = entry(key);
		Object.assign(item.request.content.data, patch);
		entries.push(item);
	}
	await run();
	expect(tray.dismiss.mock.calls).toEqual([["one"]]);
});

it("keeps incomplete snapshots, handles expiry and respects privacy independently of counts", async () => {
	const { store, entry, entries, run, tray } = await fixture();
	await store.setMeta("initial_sync_done", null);
	entries.push(
		entry("expired", { expires_at: at }),
		entry("generic", { show_titles: false }, "digest")
	);
	await run();
	expect(tray.dismiss.mock.calls).toEqual([["expired"]]);
	await store.setSettings({
		...settings,
		reminder_time: "23:45",
		show_titles_in_notifications: false,
	});
	await run();
	expect(tray.dismiss.mock.calls).toEqual([["expired"], ["one"]]);
	await store.setSettings({ ...settings, morning_digest_enabled: false });
	await run();
	expect(tray.dismiss).toHaveBeenCalledWith("generic");
});

it.each([
	"swipe",
	"replace",
	"edit",
	"logout",
	"binding",
	"skew",
	"cookie",
	"error",
])("abandons stale work after %s", async (reason) => {
	const { store, newId, entry, entries, run, tray, status, services } =
		await fixture();
	tray.list
		.mockImplementationOnce(async () => entries.slice())
		.mockImplementationOnce(async () => {
			if (reason === "swipe") entries.pop();
			if (reason === "replace")
				entries[0] = entry("one", { expires_at: at + 30 });
			if (reason === "edit") invalidateNotifications(store);
			if (reason === "logout") await invalidatePushRegistration(store);
			if (reason === "binding") await store.setPushBinding(user, newId());
			if (reason === "skew") status.clockSkewMs = 3600000;
			if (reason === "cookie") services.auth.getCookie = async () => "";
			if (reason === "error") throw Error("unavailable");
			return entries.slice();
		});
	await run();
	expect(tray.list).toHaveBeenCalledTimes(2);
	expect(tray.dismiss).not.toHaveBeenCalled();
});

it("coalesces notifications, removes only the outgoing binding and stops observing", async () => {
	const { services, store, entries, entry, tray, newId } = await fixture();
	const next = newId();
	entries.push(entry("other", { binding: next }));
	vi.useFakeTimers();
	const watcher = watchTray(services, tray);
	try {
		refreshNotifications(store);
		invalidateNotifications(store);
		await vi.advanceTimersByTimeAsync(250);
		expect(tray.list).toHaveBeenCalledTimes(2);
		entries.push(entry("outgoing"));
		await invalidatePushRegistration(store);
		startNotificationSession(store);
		await store.setPushBinding(user, next);
		await vi.advanceTimersByTimeAsync(1);
		expect(tray.dismiss.mock.calls).toEqual([["one"], ["outgoing"]]);
	} finally {
		watcher.stop();
		vi.useRealTimers();
	}
});

it("keeps a digest for tomorrow when today's reminder becomes empty", async () => {
	const { entries, entry, repo, run, tray } = await fixture();
	await repo.createHabit({
		name: "Pagar",
		description: "",
		start_date: date,
		schedule: { type: "deadline", due_date: "2026-12-27" },
	});
	entries.push(entry("tomorrow", {}, "digest"));
	await run();
	expect(tray.dismiss.mock.calls).toEqual([["one"]]);
});
it("isolates native errors and retries only still-visible entries on the next refresh", async () => {
	const { entries, entry, run, tray } = await fixture();
	entries.push(entry("second", {}, "digest"));
	tray.list.mockRejectedValueOnce(Error("busy"));
	await run();
	expect(tray.dismiss).not.toHaveBeenCalled();
	tray.dismiss.mockRejectedValueOnce(Error("busy"));
	await run();
	expect(entries.map((e) => e.request.identifier)).toEqual(["one"]);
	await run();
	expect(entries).toHaveLength(0);
});
