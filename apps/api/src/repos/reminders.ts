// Reminder bookkeeping. The cron is a system job, so `listReminderCandidates`
// and `listDueTickets` read across users by design; every write is still
// scoped by the user it concerns.
import type { CalendarDate } from "@habits/contracts";
import { and, eq, exists, inArray, isNotNull, lte, or, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import {
	syncState,
	desktopOrganization,
	pushSubscriptions,
	pushTickets,
	reminderState,
	userSettings,
} from "../db/schema.ts";

const reference = {
	facts_seq: sql<number>`coalesce(${syncState.seq}, 0)`,
	organization_version: sql<number>`coalesce(${desktopOrganization.version}, 0)`,
	settings_updated_at: userSettings.updated_at,
};

export interface ReminderCandidate {
	facts_seq: number;
	organization_version: number;
	settings_updated_at: number;
	user_id: string;
	timezone: string;
	reminder_time: string | null;
	morning_digest_enabled: boolean;
	show_titles_in_notifications: boolean;
	last_reminder_date: CalendarDate | null;
	last_digest_date: CalendarDate | null;
}

/** Users with the reminder or the morning digest on and at least one device. */
export async function listReminderCandidates(
	db: Db
): Promise<ReminderCandidate[]> {
	return db
		.select({
			...reference,
			user_id: userSettings.user_id,
			timezone: userSettings.timezone,
			reminder_time: userSettings.reminder_time,
			morning_digest_enabled: userSettings.morning_digest_enabled,
			show_titles_in_notifications: userSettings.show_titles_in_notifications,
			last_reminder_date: reminderState.last_reminder_date,
			last_digest_date: reminderState.last_digest_date,
		})
		.from(userSettings)
		.leftJoin(syncState, eq(syncState.user_id, userSettings.user_id))
		.leftJoin(
			desktopOrganization,
			eq(desktopOrganization.user_id, userSettings.user_id)
		)
		.leftJoin(reminderState, eq(reminderState.user_id, userSettings.user_id))
		.where(
			and(
				or(
					isNotNull(userSettings.reminder_time),
					eq(userSettings.morning_digest_enabled, true)
				),
				exists(
					db
						.select({ id: pushSubscriptions.id })
						.from(pushSubscriptions)
						.where(eq(pushSubscriptions.user_id, userSettings.user_id))
				)
			)
		)
		.orderBy(userSettings.user_id);
}

/** Recheck before each claim, including legacy and browser-only deliveries. */
export async function noticeStillCurrent(db: Db, candidate: ReminderCandidate) {
	const [row] = await db
		.select({
			...reference,
			timezone: userSettings.timezone,
			titles: userSettings.show_titles_in_notifications,
			digest: userSettings.morning_digest_enabled,
			reminder: userSettings.reminder_time,
		})
		.from(userSettings)
		.leftJoin(syncState, eq(syncState.user_id, userSettings.user_id))
		.leftJoin(
			desktopOrganization,
			eq(desktopOrganization.user_id, userSettings.user_id)
		)
		.where(eq(userSettings.user_id, candidate.user_id));
	return (
		row &&
		row.facts_seq === candidate.facts_seq &&
		row.organization_version === candidate.organization_version &&
		row.settings_updated_at === candidate.settings_updated_at &&
		row.timezone === candidate.timezone &&
		row.digest === candidate.morning_digest_enabled &&
		row.reminder === candidate.reminder_time &&
		row.titles === candidate.show_titles_in_notifications
	);
}

/**
 * Claims today's reminder for the user: true only for the first caller of
 * the day. Runs BEFORE sending, so overlapping or repeated cron runs cannot
 * send twice (a failed send loses that day's reminder instead).
 */
export async function claimReminderDay(
	db: Db,
	userId: string,
	today: CalendarDate,
	now: number
): Promise<boolean> {
	const claimed = await db
		.insert(reminderState)
		.values({ user_id: userId, last_reminder_date: today, updated_at: now })
		.onConflictDoUpdate({
			target: reminderState.user_id,
			set: { last_reminder_date: today, updated_at: now },
			setWhere: sql`${reminderState.last_reminder_date} IS NULL OR ${reminderState.last_reminder_date} < ${today}`,
		})
		.returning({ user_id: reminderState.user_id });
	return claimed.length > 0;
}

/**
 * Claims today's morning digest for the user, like `claimReminderDay`
 * (independent of it): true only for the first caller of the day.
 */
export async function claimDigestDay(
	db: Db,
	userId: string,
	today: CalendarDate,
	now: number
): Promise<boolean> {
	const claimed = await db
		.insert(reminderState)
		.values({ user_id: userId, last_digest_date: today, updated_at: now })
		.onConflictDoUpdate({
			target: reminderState.user_id,
			set: { last_digest_date: today, updated_at: now },
			setWhere: sql`${reminderState.last_digest_date} IS NULL OR ${reminderState.last_digest_date} < ${today}`,
		})
		.returning({ user_id: reminderState.user_id });
	return claimed.length > 0;
}

/**
 * Rate limit of `POST /v1/push/test`: true (and recorded) when the last test
 * was at least `intervalMs` ago. Atomic, so concurrent requests get one true.
 */
export async function claimTestPush(
	db: Db,
	userId: string,
	now: number,
	intervalMs: number
): Promise<boolean> {
	const claimed = await db
		.insert(reminderState)
		.values({ user_id: userId, last_test_push_at: now, updated_at: now })
		.onConflictDoUpdate({
			target: reminderState.user_id,
			set: { last_test_push_at: now, updated_at: now },
			setWhere: sql`${reminderState.last_test_push_at} IS NULL OR ${reminderState.last_test_push_at} <= ${now - intervalMs}`,
		})
		.returning({ user_id: reminderState.user_id });
	return claimed.length > 0;
}

export interface PendingTicket {
	id: string;
	user_id: string;
	subscription_id: string;
	created_at: number;
}

/** Expo tickets sent at or before `sentBefore`, oldest first. */
export function listDueTickets(
	db: Db,
	sentBefore: number,
	limit: number
): Promise<PendingTicket[]> {
	return db
		.select()
		.from(pushTickets)
		.where(lte(pushTickets.created_at, sentBefore))
		.orderBy(pushTickets.created_at)
		.limit(limit);
}

export async function deleteTickets(db: Db, ids: string[]): Promise<void> {
	// One parameter per id; D1 allows 100 per statement.
	for (let i = 0; i < ids.length; i += 100) {
		await db
			.delete(pushTickets)
			.where(inArray(pushTickets.id, ids.slice(i, i + 100)));
	}
}
