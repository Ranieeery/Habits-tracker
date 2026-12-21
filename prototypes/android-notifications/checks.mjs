// Local experiment only. No transport, clock-dependent fixtures or production data.
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { test } from "node:test";
import {
	setup,
	settings,
	date,
	at,
	user,
} from "../../apps/mobile/src/data/local/testing/projection.ts";

const prefs = { ...settings, reminder_time: "23:45" };
const reminder = { date, nowMs: at, kind: "reminder", allowCompletion: true };
const digest = {
	date,
	nowMs: Date.parse(date + "T09:00:00-03:00"),
	kind: "digest",
};
async function account() {
	const context = await setup();
	await context.store.setSettings(prefs);
	return {
		...context,
		create: (name = "Ler") =>
			context.repo.createHabit({
				name,
				description: "",
				schedule: { type: "once", date },
				start_date: date,
			}),
	};
}

// Model a visible remote alert separately from the local decision. Only a
// foreground callback can suppress presentation before a visible push.
function reconcile(
	decision,
	{ foreground = false, visible = false, canReplace = false } = {}
) {
	if (decision === null || decision.status === "remove")
		return foreground ? "suppress" : visible ? "dismiss" : "ignore";
	if (decision.status === "preserve") return "defer";
	if (foreground) return "toast";
	if (!visible) return "ignore";
	return canReplace ? "replace" : "review";
}

test("offline completion can prevent a foreground alert or remove an existing one", async () => {
	const { store, repo, create, open } = await account();
	const h = await create();
	const remote = await store.readNotification(user, reminder);
	assert.equal(remote.daily, 1);
	await repo.setCompletion(h.id, date, true);
	const offline = await open().readNotification(user, reminder);
	assert.equal(offline.daily, 0);
	assert.equal(reconcile(offline, { foreground: true }), "suppress");
	assert.equal(reconcile(offline, { visible: true }), "dismiss");
	await repo.setCompletion(h.id, date, false);
	const reopened = await store.readNotification(user, reminder);
	assert.equal(reconcile(reopened), "ignore"); // already dismissed
	assert.equal(reconcile(reopened, { foreground: true }), "toast");
});

// Inject a missed execution opportunity rather than relying on timing.
async function deliver(mode, callback) {
	const events = [];
	if (mode === "visible") events.push("system");
	if (callback) {
		const decision = await callback();
		if (mode === "data" && decision.status === "show" && decision.inWindow)
			events.push("local");
		if (mode === "visible") events.push(reconcile(decision, { visible: true }));
	}
	return events;
}

test("a missed callback leaves data-only delivery without a visible fallback", async () => {
	const { store, create } = await account();
	await create();
	const read = () => store.readNotification(user, reminder);
	assert.deepEqual(await deliver("visible"), ["system"]);
	assert.deepEqual(await deliver("data"), []);
	assert.deepEqual(await deliver("visible", read), ["system", "review"]);
	assert.deepEqual(await deliver("data", read), ["local"]);
	assert.deepEqual(
		await deliver("data", () =>
			store.readNotification(user, { ...reminder, nowMs: at + 600000 })
		),
		[]
	);
	const decision = await read();
	assert.equal(reconcile(decision, { visible: true }), "review");
	assert.equal(
		reconcile(decision, { visible: true, canReplace: true }),
		"replace"
	);
});

test("a delayed snapshot cannot replace an alert after logout or manual dismissal", async () => {
	const { store, create } = await account();
	await create();
	const snapshot = await store.readNotification(user, reminder);
	assert.equal(
		reconcile(snapshot, { visible: false, canReplace: true }),
		"ignore"
	);
	await store.ensureUser("new");
	const current = await store.readNotification(user, reminder);
	assert.equal(
		reconcile(current, { visible: true, canReplace: true }),
		"dismiss"
	);
});

test("an independent local digest can race a remote delivery after reconnect", async () => {
	const local = await account(),
		server = await account();
	assert.equal(
		(await server.store.readNotification(user, digest)).status,
		"remove"
	);
	await local.create("Consulta");
	const morning = await local.store.readNotification(user, digest);
	assert.equal(morning.daily, 1);
	assert.equal(reconcile(morning), "ignore");
	await server.create("Consulta");
	const later = await server.store.readNotification(user, {
		...digest,
		nowMs: digest.nowMs + 15 * 60000,
	});
	assert.equal(later.inWindow, true);
	assert.equal(later.status, "show");
	assert.deepEqual(morning.message, later.message);
	// Once local presentation happened, later cancellation cannot undo it.
	const attempts = [morning, later].filter(
		(d) => d.status === "show" && d.inWindow
	);
	assert.equal(attempts.length, 2);
	assert.equal(reconcile(later, { visible: false }), "ignore");
});

test("a repeated callback after an undo needs durable consumption, even for an idempotent write", async () => {
	const { store, create, repo, open } = await account();
	const h = await create();
	const notice = await store.readNotification(user, reminder);
	assert.equal(notice.action, "complete");
	const before = await store.counts();
	await repo.setCompletion(h.id, date, true);
	await repo.setCompletion(h.id, date, true);
	assert.equal((await store.counts()).pending, before.pending + 1);
	assert.equal((await open().readNotification(user, reminder)).target, null);
	await repo.setCompletion(h.id, date, false);
	const replay = await open().readNotification(user, reminder);
	assert.deepEqual(replay.target, notice.target);
	assert.equal(replay.action, "complete");
	// An old response could incorrectly reapply the completion. Do not write.
	assert.equal(replay.daily, 1);
});

test("missing history, hidden titles, account switches and the next day never give a target", async () => {
	const { store, create } = await account();
	await create();
	await store.setMeta("initial_sync_done", null);
	assert.equal(
		reconcile(await store.readNotification(user, reminder)),
		"defer"
	);
	await store.setMeta("initial_sync_done", "1");
	await store.setSettings({ ...prefs, show_titles_in_notifications: false });
	assert.equal((await store.readNotification(user, reminder)).target, null);
	await store.setSettings(prefs);
	assert.equal(
		(
			await store.readNotification(user, {
				...reminder,
				nowMs: at + 10 * 60000,
			})
		).status,
		"remove"
	);
	await store.ensureUser("other");
	assert.equal(await store.readNotification(user, reminder), null);
});

test("measure local projection with 50 unsynced items, without changing the outbox", async (t) => {
	const { store, create } = await account();
	for (let i = 1; i <= 50; i++) await create("Item " + i);
	const before = await store.counts();
	const durations = [];
	for (let i = 0; i < 51; i++) {
		const start = performance.now();
		const decision = await store.readNotification(user, reminder);
		const elapsed = performance.now() - start;
		assert.equal(decision.daily, 50);
		assert.equal(decision.action, "review");
		if (i) durations.push(elapsed);
	}
	assert.deepEqual(await store.counts(), before);
	durations.sort((a, b) => a - b);
	t.diagnostic(
		JSON.stringify({
			node: process.version,
			samples: durations.length,
			medianMs: +((durations[24] + durations[25]) / 2).toFixed(2),
			p95Ms: +durations[47].toFixed(2),
		})
	);
});
