import { expect, it } from "vitest";
import { setup, user } from "./local/testing/projection.ts";
import { notificationRevision } from "./notification-revision.ts";
import { invalidatePushRegistration } from "./push-registration.ts";
import {
	reminderPreference,
	saveReminderPreference,
} from "./reminder-preference.ts";

it("defaults to off and persists a local opt-in across restarts without queuing a mutation", async () => {
	const { store, open } = await setup();
	const before = notificationRevision(store);
	expect(await reminderPreference(store)).toEqual({
		owner: user,
		enabled: false,
	});
	await saveReminderPreference(store, user, true);
	expect(notificationRevision(store)).toBeGreaterThan(before);
	expect((await reminderPreference(open())).enabled).toBe(true);
	await saveReminderPreference(store, user, false);
	expect((await reminderPreference(open())).enabled).toBe(false);
	expect(await store.readOutbox()).toEqual([]);
});

it("never carries the preference or stale saves into another account or expired session", async () => {
	const { store } = await setup();
	await saveReminderPreference(store, user, true);
	await store.ensureUser("another");
	await expect(saveReminderPreference(store, user, true)).rejects.toThrow();
	expect((await reminderPreference(store)).enabled).toBe(false);
	await invalidatePushRegistration(store);
	await expect(
		saveReminderPreference(store, "another", true)
	).rejects.toThrow();
	await expect(reminderPreference(store)).rejects.toThrow();
	expect(await store.getMeta("reminder_confirmation")).toBeNull();
});
