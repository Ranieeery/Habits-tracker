import type {
	NotificationNotice,
	Completion,
	DesktopTaskMerge,
	GoalVersion,
	Habit,
	PushNotificationPayload,
	UserSettings,
	WeeklyProgressEntry,
	WeeklyRoutine,
} from "@habits/contracts";
import {
	digestMessage,
	hasDigestContent,
	isDigestDue,
	selectNotificationContent,
} from "./digest.ts";
import { goalAt } from "./goal.ts";
import {
	isReminderDue,
	reminderMessage,
	type ReminderMessage,
} from "./reminders.ts";
import {
	moveTo,
	rescheduleIndex,
	type RescheduleFacts,
} from "./reschedule-index.ts";
import { weeklyNotificationCounts } from "./weekly-view.ts";
import { sortHabits } from "./sort-key.ts";
import { todayIn } from "./window.ts";

/** A reference is valid only within its original calendar day and snapshot.
 * A newer local snapshot takes precedence even when the push was delayed. */
export function isCurrentNotice(
	notice: NotificationNotice,
	now: number,
	local: {
		timezone: string;
		factsSeq: number;
		organizationVersion: number;
	}
): boolean {
	return (
		notice.generated_at <= now &&
		now < notice.expires_at &&
		notice.date === todayIn(local.timezone, now) &&
		notice.date === todayIn(local.timezone, notice.generated_at) &&
		notice.facts_seq >= local.factsSeq &&
		notice.organization_version >= local.organizationVersion
	);
}

export const TEST_NOTIFICATION_MESSAGE = {
	title: "Habits",
	body: "Notificações funcionando neste aparelho.",
} as const;

export interface NotificationFacts {
	habits: readonly Habit[];
	completions: readonly Pick<Completion, "habit_id" | "date" | "deleted_at">[];
	reschedules: readonly RescheduleFacts[];
	merges: readonly DesktopTaskMerge[];
	weeklyRoutines: readonly WeeklyRoutine[];
	weeklyEntries: readonly WeeklyProgressEntry[];
	recurringOverdueFrom?: string;
	/** Missing history means the caller cannot establish that the goal is binary. */
	goalStates?: readonly { habit_id: string; history: readonly GoalVersion[] }[];
}

export interface NotificationInput {
	kind: PushNotificationPayload["kind"];
	nowMs: number;
	/** The reference date of the notice, in the account zone. */
	date: string;
	settings: Pick<
		UserSettings,
		| "timezone"
		| "reminder_time"
		| "morning_digest_enabled"
		| "show_titles_in_notifications"
	>;
	state: "ready" | "pending" | "incomplete" | "conflict" | "invalid";
	facts?: NotificationFacts;
	/** Only the local projection can opt in. Never authorizes a write. */
	allowCompletion?: boolean;
}

type Target = { habitId: string; date: string; originDate: string };
export interface NotificationDecision {
	status: "show" | "preserve" | "remove";
	/** Eligibility only. Delivery and a later tap must still verify identity. */
	action: "open" | "review" | "complete";
	target: Target | null;
	/** New delivery is subject to the server's independent daily claim. */
	inWindow: boolean;
	daily: number | null;
	overdue: number | null;
	weekly: number | null;
	message: ReminderMessage | null;
}

function unavailable(status: "remove" | "preserve"): NotificationDecision {
	return {
		status,
		action: "open",
		target: null,
		inWindow: false,
		daily: null,
		overdue: null,
		weekly: null,
		message: null,
	};
}

function targetFor(
	facts: NotificationFacts,
	id: string,
	date: string,
	reschedules: ReturnType<typeof rescheduleIndex>
): Target | null {
	if (!facts.goalStates) return null;
	const habit = facts.habits.find((h) => h.id === id);
	if (!habit) return null;
	const originDate = moveTo(habit, date, reschedules)?.original ?? date;
	const history = facts.goalStates.find((g) => g.habit_id === id)?.history;
	if (goalAt(history, originDate).type !== "binary") return null;
	const normalize = (name: string) =>
		name.normalize("NFKC").trim().toLowerCase();
	const name = normalize(habit.name);
	if (
		!name ||
		habit.name.length > 120 ||
		/[\r\n]/.test(habit.name) ||
		facts.habits.some(
			(h) =>
				h.id !== id &&
				h.deleted_at === null &&
				h.archived_at === null &&
				normalize(h.name) === name
		)
	)
		return null;
	return { habitId: id, date, originDate };
}

/** Evaluate both scheduled notices against one snapshot, including when
 * the two windows overlap. No reads, claims, identifiers in text or writes. */
export function scheduledNotifications(input: Omit<NotificationInput, "kind">) {
	const { settings, nowMs, date, state, facts } = input;
	const timeZone = settings.timezone;
	const invalid = state === "invalid" || date !== todayIn(timeZone, nowMs);
	const digestEnabled = settings.morning_digest_enabled;
	const reminderEnabled = settings.reminder_time !== null;
	if (invalid || !facts || state === "incomplete" || state === "conflict") {
		return {
			digest: unavailable(invalid || !digestEnabled ? "remove" : "preserve"),
			reminder: unavailable(
				invalid || !reminderEnabled ? "remove" : "preserve"
			),
		};
	}
	const reschedules = rescheduleIndex(facts.reschedules, facts.completions);
	const { content, singlePendingId } = selectNotificationContent(
		sortHabits(facts.habits),
		facts.completions,
		date,
		{
			timeZone,
			reschedules,
			merges: facts.merges,
			...(facts.recurringOverdueFrom && facts.recurringOverdueFrom <= date
				? { recurringOverdueFrom: facts.recurringOverdueFrom }
				: {}),
		}
	);
	const { inProgress, urgent } = weeklyNotificationCounts(
		facts.weeklyRoutines,
		facts.weeklyEntries,
		date
	);
	content.weeklyPending = inProgress;
	const daily = content.todayPending,
		overdue = content.overdue.length;
	const titles = settings.show_titles_in_notifications;
	const decision = (
		weekly: number,
		inWindow: boolean,
		message: ReminderMessage | null
	): NotificationDecision => ({
		daily,
		overdue,
		weekly,
		inWindow,
		message,
		status: message ? "show" : "remove",
		action: message && titles ? "review" : "open",
		target: null,
	});
	const digest = decision(
		inProgress,
		isDigestDue({
			nowMs,
			timeZone,
			enabled: digestEnabled,
			lastDigestDate: null,
		}).due,
		digestEnabled && hasDigestContent(content)
			? digestMessage(content, titles)
			: null
	);
	const reminder = decision(
		urgent,
		isReminderDue({
			nowMs,
			timeZone,
			reminderTime: settings.reminder_time,
			lastReminderDate: null,
		}).due,
		reminderEnabled && daily + overdue + urgent > 0
			? reminderMessage(daily + overdue, urgent)
			: null
	);
	if (
		input.allowCompletion &&
		titles &&
		reminder.inWindow &&
		singlePendingId &&
		!overdue &&
		!urgent
	) {
		reminder.target = targetFor(facts, singlePendingId, date, reschedules);
		if (reminder.target) reminder.action = "complete";
	}
	return { digest, reminder };
}

export function notificationDecision(
	input: NotificationInput
): NotificationDecision {
	if (input.kind === "test") {
		if (input.state === "invalid") return unavailable("remove");
		return {
			...unavailable("preserve"),
			status: "show",
			inWindow: true,
			message: TEST_NOTIFICATION_MESSAGE,
		};
	}
	return scheduledNotifications(input)[input.kind];
}
