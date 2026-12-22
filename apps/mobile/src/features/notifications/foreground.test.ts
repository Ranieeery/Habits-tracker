import { describe, it, expect } from "vitest";
import {
	setup,
	date,
	user,
	at,
	settings,
} from "../../data/local/testing/projection.ts";
import { notificationPath } from "../../data/push-logic.ts";
import { invalidateNotifications } from "../../data/notification-revision.ts";
import { createReminderReview } from "./reminder-review.ts";
import { invalidatePushRegistration } from "../../data/push-registration.ts";
import { foregroundNotice } from "./foreground.ts";

async function fixture() {
	const { store, open, newId, repo } = await setup();
	await store.setSettings({ ...settings, reminder_time: "23:45" });
	const habit = await repo.createHabit({
		name: "Ler",
		description: "private note",
		start_date: date,
		schedule: { type: "once", date },
	});
	const binding = newId();
	await store.setPushBinding(user, binding);
	const services = {
		local: store,
		now: () => at,
		auth: { getCookie: async () => "session" },
	};
	const message = (extra: Record<string, unknown> = {}, kind = "digest") => ({
		data: {
			kind,
			url: "/day/hoje",
			notice: JSON.stringify({
				v: 1,
				binding,
				kind,
				date,
				generated_at: at - 100,
				expires_at: at + 1000,
				show_titles: true,
				organization_version: 1,
				facts_seq: 5,
				...extra,
			}),
		},
		title: "Habits",
		body: "Private",
	});
	return { services, message, binding, newId, open, repo, habit };
}
async function delivered() {
	const { services, habit, message, newId, open } = await fixture();
	const local = services.local;
	const queue = await local.readOutbox();
	await local.applyPushResults(queue, [
		{
			mutation_id: queue[0]!.mutation.mutation_id,
			status: "applied",
			canonical_id: habit.id,
		},
	]);
	await local.applyPullPage({
		changes: { habits: [habit], completions: [] },
		cursor: "c2",
		has_more: false,
	});
	await local.setReminderConfirmation(user, true);
	const notice = message({}, "reminder");
	const result = await foregroundNotice(services, notice);
	if (!result?.preview) throw Error("Expected a reviewable reminder");
	let active = true;
	const status = { clockSkewMs: 0 };
	const review = createReminderReview(
		{ ...services, newId, sync: { getStatus: () => status } },
		result.preview,
		() => active
	);
	return {
		services,
		local,
		review,
		notice,
		open,
		status,
		background: () => {
			active = false;
		},
	};
}
describe("in-app review", () => {
	it("does not write on delivery, confirms once and cancels the unsent action even if a push reappears", async () => {
		const { local, review, notice, services, open } = await delivered();
		expect(await local.readOutbox()).toEqual([]);
		expect(review.preview.name).toBe("Ler");
		const undo = await review.confirm();
		if (!undo) throw Error("Expected an undo");
		expect(await review.confirm()).toBeNull();
		expect(await undo()).toBe(true);
		expect(await undo()).toBe(false);
		expect(
			await foregroundNotice({ ...services, local: open() }, notice)
		).toBeNull();
		expect(await local.readOutbox()).toEqual([]);
	});
	it.each([
		"background",
		"logout",
		"write",
		"cookie",
		"preference",
		"clock drift",
	])("rejects the captured action after %s", async (reason) => {
		const { local, review, services, background, status } = await delivered();
		if (reason === "clock drift") status.clockSkewMs = -3600000;
		if (reason === "background") background();
		if (reason === "logout") await invalidatePushRegistration(local);
		if (reason === "write") invalidateNotifications(local);
		if (reason === "cookie") services.auth.getCookie = async () => "";
		if (reason === "preference")
			await local.setReminderConfirmation(user, false);
		expect(await review.confirm()).toBeNull();
		expect(await local.readOutbox()).toEqual([]);
	});
	it("keeps a local queue or newer remote snapshot navigation-only", async () => {
		for (const facts_seq of [5, 6]) {
			const { services, message } = await fixture();
			await services.local.setReminderConfirmation(user, true);
			const result = await foregroundNotice(
				services,
				message({ facts_seq }, "reminder")
			);
			expect(result).toBeTruthy();
			expect(result?.preview).toBeUndefined();
		}
	});
});
describe("foreground notifications", () => {
	it("respects a switch to hidden titles before the preference is saved", async () => {
		const { services, message } = await fixture();
		expect(
			(await foregroundNotice(services, message(), false))?.body
		).toContain("Abra Hoje");
	});
	it("ignores a projection if another local write finished before display", async () => {
		const { services, message, repo, habit } = await fixture();
		const claim = services.local.claimPushNotice;
		services.local.claimPushNotice = async (...args) => {
			const result = await claim(...args);
			await repo.setCompletion(habit.id, date, true);
			invalidateNotifications(services.local);
			return result;
		};
		expect(
			await foregroundNotice(services, message({}, "reminder"))
		).toBeNull();
	});
	it("remembers one toast per kind and day across restarts and registration refreshes", async () => {
		const { services, message, binding, open } = await fixture();
		const receive = () => foregroundNotice(services, message());
		expect(
			(await Promise.all([receive(), receive()])).filter(Boolean)
		).toHaveLength(1);
		await services.local.setPushBinding(user, binding);
		services.local = open();
		expect(await receive()).toBeNull();
		expect(
			await foregroundNotice(services, message({}, "reminder"))
		).toBeTruthy();
		expect(notificationPath(message().data)).toBe("/");
	});
	it("drops unknown, expired, future, stale and foreign notices without consuming today's slot", async () => {
		const { services, message, newId } = await fixture();
		for (const invalid of [
			{ v: 2 },
			{ target: "x" },
			{ date: "2026-12-25" },
			{ expires_at: at },
			{ generated_at: at + 1 },
			{ facts_seq: 4 },
			{ organization_version: 0 },
			{ binding: newId() },
		]) {
			expect(await foregroundNotice(services, message(invalid))).toBeNull();
		}
		expect(await foregroundNotice(services, message())).toEqual(
			(
				await services.local.readNotification(user, {
					kind: "digest",
					date,
					nowMs: at,
				})
			)?.message
		);
	});
	it("invalidates the old installation and rejects stale account writes", async () => {
		const { services, message, binding, newId } = await fixture();
		const next = newId();
		await services.local.setPushBinding(user, next);
		expect(await foregroundNotice(services, message())).toBeNull();
		expect(
			await foregroundNotice(services, message({ binding: next }))
		).toBeTruthy();
		await services.local.ensureUser("other");
		expect(await services.local.readPushBinding("other")).toBeNull();
		expect(await services.local.setPushBinding(user, binding)).toBe(false);
		expect(await foregroundNotice(services, message())).toBeNull();
	});
	it("uses the more restrictive title preference, including unbound legacy summaries", async () => {
		const { services, message } = await fixture();
		expect(
			(await foregroundNotice(services, message({ show_titles: false })))?.body
		).toContain("Hoje");
		await services.local.setSettings({
			...settings,
			reminder_time: "23:45",
			show_titles_in_notifications: false,
		});
		expect(
			(await foregroundNotice(services, message({}, "reminder")))?.body
		).toContain("Hoje");
		expect(
			(
				await foregroundNotice(services, {
					data: { kind: "digest" },
					body: "Private",
				})
			)?.body
		).toContain("Hoje");
		expect(
			(await foregroundNotice(services, { data: { kind: "test" }, body: "OK" }))
				?.body
		).toBe("OK");
	});
	it("consumes a reminder made empty offline without reviving it on undo, and retains tomorrow's digest", async () => {
		const { services, message, repo, habit, open } = await fixture();
		await repo.createHabit({
			name: "Pagar",
			description: "private note",
			start_date: date,
			schedule: { type: "deadline", due_date: "2026-12-27" },
		});
		await repo.setCompletion(habit.id, date, true);
		services.local = open();
		const reminder = message({}, "reminder");
		expect(await foregroundNotice(services, reminder)).toBeNull();
		expect((await foregroundNotice(services, message()))?.body).toContain(
			"Pagar"
		);
		await repo.setCompletion(habit.id, date, false);
		expect(await foregroundNotice(services, reminder)).toBeNull();
	});
	it.each(["incomplete", "newer facts", "newer organization", "conflict"])(
		"preserves a generic alert with %s despite an empty local day",
		async (state) => {
			const { services, message, repo, habit } = await fixture();
			await repo.setCompletion(habit.id, date, true);
			if (state === "incomplete")
				await services.local.setMeta("initial_sync_done", null);
			if (state === "conflict")
				await services.local.failEntries([
					{
						mutationId: (await services.local.readOutbox())[0]!.mutation
							.mutation_id,
						error: { code: "conflict", message: "failed" },
					},
				]);
			const incoming = message(
				{
					facts_seq: state === "newer facts" ? 6 : 5,
					organization_version: state === "newer organization" ? 2 : 1,
				},
				"reminder"
			);
			const result = await foregroundNotice(services, incoming);
			expect(result?.body).toContain("Hoje");
			expect(result?.body).not.toContain("Private");
		}
	);
	it("respects disabled reminders and avoids replaying legacy remote counts", async () => {
		const { services, message } = await fixture();
		await services.local.setSettings(settings);
		expect(
			await foregroundNotice(services, message({}, "reminder"))
		).toBeNull();
		expect(
			(
				await foregroundNotice(services, {
					data: { kind: "reminder" },
					body: "3 pending",
				})
			)?.body
		).toContain("Hoje");
	});
	it("keeps the standard tap for corrupt or unfamiliar data", async () => {
		const { services } = await fixture();
		const data = { notice: "{", url: "/history" };
		expect(await foregroundNotice(services, { data })).toBeNull();
		expect((await foregroundNotice(services, {}))?.body).toContain("Hoje");
		expect(notificationPath(data)).toBe("/");
	});
});
