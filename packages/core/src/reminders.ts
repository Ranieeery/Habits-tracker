// Daily reminder decision. Pure: the current instant, the time zone and the
// user's state are parameters (the cron passes its scheduled time).
import type { CalendarDate } from "./dates.ts";
import { todayIn } from "./window.ts";

/** Local wall-clock time, `HH:MM` (24h). */
export type LocalTime = string;

const formatters = new Map<string, Intl.DateTimeFormat>();

function timeFormatterFor(timeZone: string): Intl.DateTimeFormat {
	let formatter = formatters.get(timeZone);
	if (!formatter) {
		formatter = new Intl.DateTimeFormat("en-US", {
			timeZone,
			hour: "2-digit",
			minute: "2-digit",
			hourCycle: "h23",
		});
		formatters.set(timeZone, formatter);
	}
	return formatter;
}

/** The local `HH:MM` of a UTC instant (ms) in an IANA time zone. */
export function localTimeAt(instantMs: number, timeZone: string): LocalTime {
	const parts = timeFormatterFor(timeZone).formatToParts(instantMs);
	const get = (type: Intl.DateTimeFormatPartTypes) =>
		parts.find((part) => part.type === type)?.value ?? "00";
	// Some runtimes print midnight as "24" even with h23.
	const hour = get("hour") === "24" ? "00" : get("hour");
	return `${hour.padStart(2, "0")}:${get("minute").padStart(2, "0")}`;
}

/**
 * How late a reminder may still go out after `reminderTime` (the cron runs
 * every 15 minutes and can be delayed). Turning reminders on long after the
 * time passed no longer sends one that day.
 */
export const REMINDER_GRACE_MINUTES = 60;

function minutesOf(time: LocalTime): number {
	const [hours = 0, minutes = 0] = time.split(":").map(Number);
	return hours * 60 + minutes;
}

/**
 * Rounds `HH:MM` down to the 15-minute step the cron runs on ("20:07" is
 * "20:00"; never crosses midnight). Times saved before 2.2.0 were rounded the
 * same way by migration `0005`.
 */
export function roundDownToQuarter(time: LocalTime): LocalTime {
	const total = minutesOf(time);
	const rounded = total - (total % 15);
	const hh = String(Math.floor(rounded / 60)).padStart(2, "0");
	const mm = String(rounded % 60).padStart(2, "0");
	return `${hh}:${mm}`;
}

export interface SendWindowInput {
	/** Current instant in UTC ms. */
	nowMs: number;
	/** The user's IANA time zone. */
	timeZone: string;
	/** Scheduled local time, `HH:MM`. */
	time: LocalTime;
	/** Minutes after `time` during which sending is still allowed. */
	graceMinutes: number;
}

/**
 * Whether the local time at `nowMs` is in `[time, time + graceMinutes)` on
 * the same local day: a window that would run past midnight ends there. A
 * time skipped by a DST jump still fires while the window lasts.
 */
export function isWithinSendWindow({
	nowMs,
	timeZone,
	time,
	graceMinutes,
}: SendWindowInput): boolean {
	const now = minutesOf(localTimeAt(nowMs, timeZone));
	const start = minutesOf(time);
	return now >= start && now < start + graceMinutes;
}

export interface ReminderTimingInput {
	/** Current instant in UTC ms (the cron's scheduled time). */
	nowMs: number;
	/** The user's IANA time zone (`user_settings.timezone`). */
	timeZone: string;
	/** `HH:MM` in `timeZone`; null means reminders are off. */
	reminderTime: LocalTime | null;
	/** Local date of the last reminder sent (or claimed), if any. */
	lastReminderDate: CalendarDate | null;
}

export interface ReminderDue {
	due: boolean;
	/** The user's local date at `nowMs`. */
	today: CalendarDate;
}

/**
 * Whether today's reminder is due by time alone: reminders are on, the local
 * time is within `REMINDER_GRACE_MINUTES` after `reminderTime` (rounded down
 * to the 15-minute step), and none was sent today.
 */
export function isReminderDue({
	nowMs,
	timeZone,
	reminderTime,
	lastReminderDate,
}: ReminderTimingInput): ReminderDue {
	const today = todayIn(timeZone, nowMs);
	if (reminderTime === null) return { due: false, today };
	if (lastReminderDate !== null && lastReminderDate >= today) {
		return { due: false, today };
	}
	return {
		due: isWithinSendWindow({
			nowMs,
			timeZone,
			time: roundDownToQuarter(reminderTime),
			graceMinutes: REMINDER_GRACE_MINUTES,
		}),
		today,
	};
}

export interface ShouldSendReminderInput extends ReminderTimingInput {
	/** Habits possible today and not completed yet. */
	pendingCount: number;
	weeklyPending?: number;
}

/**
 * At most one reminder per local day, only within `REMINDER_GRACE_MINUTES`
 * after `reminderTime` in the user's time zone, only with pending habits,
 * never when reminders are off. Independent of the morning digest.
 */
export function shouldSendReminder(input: ShouldSendReminderInput): boolean {
	return (
		(input.pendingCount > 0 || (input.weeklyPending ?? 0) > 0) &&
		isReminderDue(input).due
	);
}

export interface ReminderMessage {
	title: string;
	body: string;
}

/** pt-BR text with the count only: habit names never reach the lock screen. */
export function reminderMessage(
	pendingCount: number,
	weeklyPending = 0
): ReminderMessage {
	const habits = pendingCount === 1 ? "hábito pendente" : "hábitos pendentes";
	return {
		title: "Habits",
		body: [
			pendingCount || !weeklyPending
				? `Você tem ${pendingCount} ${habits} hoje.`
				: "",
			weeklyPending
				? `${weeklyPending} ${weeklyPending === 1 ? "meta semanal precisa" : "metas semanais precisam"} de atenção hoje.`
				: "",
		]
			.filter(Boolean)
			.join(" "),
	};
}
