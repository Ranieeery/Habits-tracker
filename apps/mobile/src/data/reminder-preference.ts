import type { LocalStore } from "./local/store.ts";
import { invalidateNotifications } from "./notification-revision.ts";
import { notificationSession } from "./push-registration.ts";

/** This opt-in belongs to the current account on this phone only. */
export async function reminderPreference(local: LocalStore) {
	const signal = notificationSession(local);
	const owner = await local.getMeta("user_id");
	const enabled = (await local.getMeta("reminder_confirmation")) === "1";
	if (!owner || (await local.getMeta("user_id")) !== owner || signal.aborted)
		throw new Error("Reminder session changed");
	return { owner, enabled };
}

export async function saveReminderPreference(
	local: LocalStore,
	owner: string,
	enabled: boolean
) {
	const signal = notificationSession(local);
	if (
		signal.aborted ||
		!(await local.setReminderConfirmation(owner, enabled)) ||
		signal.aborted
	)
		throw new Error("Reminder session changed");
	invalidateNotifications(local);
}
