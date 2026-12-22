import { isDigestDue } from "@habits/core";
import type { UserSettings } from "@habits/contracts";
import type { Services } from "../../data/services.ts";
import { observeNotifications } from "../../data/notification-revision.ts";
import { notificationSession } from "../../data/push-registration.ts";

type Summary = {
	title: string;
	body: string;
	pending: boolean;
	daily: number;
	overdue: number;
	weekly: number;
};
type Preferences = Pick<
	UserSettings,
	"timezone" | "morning_digest_enabled" | "show_titles_in_notifications"
>;

// The subscription exists only while Hoje is mounted. Its snapshot never
// enters a persistent query cache or schedules a second notification.
export function createDaySummary(
	{ local, now }: Pick<Services, "local" | "now">,
	preferences: Preferences
) {
	let value: Summary | null = null;
	const getSnapshot = () => value;
	const windowDate = () => {
		const { today, due } = isDigestDue({
			nowMs: now(),
			timeZone: preferences.timezone,
			enabled: preferences.morning_digest_enabled,
			lastDigestDate: null,
		});
		return due ? today : null;
	};
	function subscribe(change: () => void) {
		const signal = notificationSession(local);
		if (!preferences.morning_digest_enabled || signal.aborted) return () => {};
		let timer: ReturnType<typeof setTimeout> | undefined;
		let generation = 0;
		let date = windowDate();
		function publish(next: Summary | null) {
			if (
				value?.title === next?.title &&
				value?.body === next?.body &&
				value?.pending === next?.pending &&
				value?.daily === next?.daily &&
				value?.overdue === next?.overdue &&
				value?.weekly === next?.weekly
			)
				return;
			value = next;
			change();
		}
		async function read(day: string): Promise<Summary | null> {
			const user = await local.getMeta("user_id");
			if (!user || signal.aborted) return null;
			const decision = await local.readNotification(user, {
				kind: "digest",
				date: day,
				nowMs: now(),
			});
			if (
				!decision?.inWindow ||
				decision.status !== "show" ||
				!decision.message
			)
				return null;
			// A switch may already reflect an optimistic preference before SQLite does.
			const settings = await local.getSettings();
			if (
				!settings?.morning_digest_enabled ||
				settings.timezone !== preferences.timezone ||
				settings.show_titles_in_notifications !==
					preferences.show_titles_in_notifications ||
				(await local.getMeta("user_id")) !== user
			)
				return null;
			const { daily, overdue, weekly } = decision;
			if (daily === null || overdue === null || weekly === null) return null;
			return {
				...decision.message,
				pending: decision.pending === true,
				daily,
				overdue,
				weekly,
			};
		}
		function refresh() {
			const revision = ++generation;
			clearTimeout(timer);
			date = windowDate();
			const day = date;
			if (!day || signal.aborted) {
				publish(null);
				return;
			}
			timer = setTimeout(() => {
				void read(day)
					.catch(() => null)
					.then((result) => {
						if (revision === generation && !signal.aborted)
							publish(windowDate() === day ? result : null);
					});
			}, 60);
		}
		function stop() {
			generation++;
			clearTimeout(timer);
			clearTimeout(clock);
			unsubscribe();
			signal.removeEventListener("abort", abort);
			value = null;
		}
		function abort() {
			stop();
			change();
		}
		const unsubscribe = observeNotifications(local, refresh);
		// Account windows start on whole minutes. Re-align after sleep or clock changes.
		let clock: ReturnType<typeof setTimeout>;
		function tick() {
			clock = setTimeout(tick, 60000 - (now() % 60000));
			if (date !== windowDate()) refresh();
		}
		tick();
		signal.addEventListener("abort", abort);
		refresh();
		return stop;
	}
	return { subscribe, getSnapshot };
}
