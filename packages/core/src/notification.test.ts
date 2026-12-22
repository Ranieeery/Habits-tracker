import { expect, it } from "vitest";
import type { Habit } from "@habits/contracts";
import {
	isCurrentNotice,
	notificationDecision,
	scheduledNotifications,
	type NotificationInput,
	type NotificationFacts,
} from "./notification.ts";
import { createWeeklyRoutine } from "./weekly-routine.ts";

const date = "2026-12-26",
	yesterday = "2026-12-25",
	tomorrow = "2026-12-27";
const at = (time: string) => Date.parse(date + "T" + time + ":00-03:00");
const settings = {
	timezone: "America/Sao_Paulo",
	reminder_time: "09:00",
	morning_digest_enabled: true,
	show_titles_in_notifications: true,
};
it("bounds a notice by the account day even when delivery expiry is later", () => {
	const midnight = at("23:59") + 60_000;
	const notice = {
		v: 1,
		kind: "reminder",
		binding: "binding",
		generated_at: at("23:59"),
		expires_at: midnight + 60000,
		date,
		facts_seq: 2,
		organization_version: 0,
		show_titles: false,
	} as const;
	const local = {
		timezone: settings.timezone,
		factsSeq: 1,
		organizationVersion: 0,
	};
	expect(isCurrentNotice(notice, midnight - 1, local)).toBe(true);
	expect(isCurrentNotice(notice, midnight, local)).toBe(false);
	expect(
		isCurrentNotice(notice, midnight - 1, { ...local, timezone: "UTC" })
	).toBe(false);
});
const habit: Habit = {
	id: "h",
	name: "Ler",
	description: "privado",
	created_at: 1,
	updated_at: 1,
	archived_at: null,
	deleted_at: null,
	sort_key: "a1",
	schedule: { type: "once", date },
	start_date: yesterday,
};
const facts: NotificationFacts = {
	habits: [habit],
	completions: [],
	reschedules: [],
	merges: [],
	goalStates: [],
	weeklyEntries: [],
	weeklyRoutines: [],
};
const input: NotificationInput = {
	settings,
	kind: "reminder",
	nowMs: at("09:00"),
	date,
	state: "ready",
	allowCompletion: true,
	facts,
};

it.each([
	["2026-03-08", "13:00"],
	["2026-11-01", "14:00"],
])(
	"uses local Sunday morning across New York clock changes on %s",
	(day, utc) => {
		const atNine = Date.parse(day + "T" + utc + ":00Z");
		const check = (nowMs: number) =>
			scheduledNotifications({
				...input,
				date: day,
				settings: { ...settings, timezone: "America/New_York" },
				nowMs,
			}).digest.inWindow;
		expect(check(atNine - 1)).toBe(false);
		expect(check(atNine)).toBe(true);
		expect(check(atNine + 3 * 3600000 - 1)).toBe(true);
		expect(check(atNine + 3 * 3600000)).toBe(false);
	}
);

it.each([
	["08:59", false, false],
	["09:00", true, true],
	["09:59", true, true],
	["10:00", true, false],
	["11:59", true, false],
	["12:00", false, false],
] as const)(
	"separates delivery windows and visible content at %s",
	(time, due, active) => {
		const { digest, reminder } = scheduledNotifications({
			...input,
			nowMs: at(time),
		});
		expect(digest).toMatchObject({
			status: "show",
			inWindow: due,
			target: null,
			action: "review",
		});
		expect(reminder).toMatchObject({
			status: "show",
			inWindow: active,
			action: active ? "complete" : "review",
		});
		expect(reminder.target).toEqual(
			active ? { habitId: "h", date, originDate: date } : null
		);
	}
);

it("expires at the account's midnight even when a reminder's hour spans dates", () => {
	const late = { ...input, settings: { ...settings, reminder_time: "23:45" } };
	expect(notificationDecision({ ...late, nowMs: at("23:59") }).action).toBe(
		"complete"
	);
	expect(
		notificationDecision({ ...late, nowMs: at("23:59") + 60000 })
	).toMatchObject({ status: "remove", target: null });
});

it.each(["incomplete", "conflict"] as const)(
	"keeps an unknown count distinct from zero for %s",
	(state) => {
		expect(notificationDecision({ ...input, state })).toMatchObject({
			status: "preserve",
			daily: null,
			message: null,
			target: null,
		});
		expect(
			notificationDecision({
				...input,
				state,
				settings: { ...settings, reminder_time: null },
			}).status
		).toBe("remove");
	}
);

it("does not disclose a target without consent, a matching goal history or an unambiguous title", () => {
	const hidden = scheduledNotifications({
		...input,
		settings: { ...settings, show_titles_in_notifications: false },
	});
	expect(JSON.stringify(hidden)).not.toContain(habit.name);
	for (const result of [
		hidden.reminder,
		hidden.digest,
		notificationDecision({ ...input, allowCompletion: false }),
		notificationDecision({
			...input,
			facts: { ...facts, goalStates: undefined },
		}),
		notificationDecision({
			...input,
			facts: {
				...facts,
				habits: [
					habit,
					{
						...habit,
						id: "other",
						name: " LER ",
						schedule: { type: "once", date: tomorrow },
					},
				],
			},
		}),
	]) {
		expect(result.target).toBeNull();
		expect(result.action).not.toBe("complete");
	}
	expect(notificationDecision({ ...input, state: "invalid" })).toMatchObject({
		status: "remove",
		message: null,
		target: null,
	});
});

it("uses manual order for highlights, independent of storage order", () => {
	const first = { ...habit, id: "b", sort_key: "a0", name: "Anotar" };
	const local = scheduledNotifications({
		...input,
		state: "pending",
		facts: { ...facts, habits: [habit, first] },
	});
	expect(local).toEqual(
		scheduledNotifications({
			...input,
			facts: { ...facts, habits: [first, habit] },
		})
	);
	expect(local.digest.message?.body).toContain("Anotar e Ler");
	expect(local.reminder).toMatchObject({ daily: 2, action: "review" });
});

it("resolves the original date and goal after postponement", () => {
	const postponed = {
		...facts,
		habits: [
			{ ...habit, schedule: { type: "once" as const, date: yesterday } },
		],
		reschedules: [
			{
				id: "m",
				habit_id: "h",
				original_date: yesterday,
				from_date: yesterday,
				to_date: date,
				sequence: 1,
				deleted_at: null,
			},
		],
	};
	expect(notificationDecision({ ...input, facts: postponed }).target).toEqual({
		habitId: "h",
		originDate: yesterday,
		date,
	});
	expect(
		notificationDecision({
			...input,
			facts: {
				...postponed,
				goalStates: [
					{
						habit_id: "h",
						history: [
							{
								id: "v",
								effective_date: yesterday,
								goal: { type: "duration", target: 30, step: 5 },
							},
							{ id: "w", effective_date: date, goal: { type: "binary" } },
						],
					},
				],
			},
		}).action
	).toBe("review");
});

it("keeps an overdue recovery separate and never selects it for direct completion", () => {
	const late = {
		...habit,
		schedule: { type: "once" as const, date: yesterday },
	};
	const pending = { ...facts, habits: [late] };
	expect(notificationDecision({ ...input, facts: pending })).toMatchObject({
		daily: 0,
		overdue: 1,
		action: "review",
		target: null,
	});
	expect(
		notificationDecision({
			...input,
			facts: {
				...pending,
				completions: [{ habit_id: "h", date, deleted_at: null }],
			},
		})
	).toMatchObject({ status: "remove", daily: 0, overdue: 0 });
});

it("preserves tomorrow's digest even when there is nothing to do today", () => {
	const { digest, reminder } = scheduledNotifications({
		...input,
		facts: {
			...facts,
			habits: [
				{ ...habit, schedule: { type: "deadline", due_date: tomorrow } },
			],
		},
	});
	expect(digest).toMatchObject({ daily: 0, status: "show", action: "review" });
	expect(reminder).toMatchObject({ daily: 0, status: "remove", target: null });
});

it("blocks an individual action when a weekly goal is also urgent on Saturday", () => {
	const routine = createWeeklyRoutine(
		{
			type: "weekly.create",
			name: "Treino",
			habit_id: "weekly",
			mutation_id: "m",
			created_at: 1,
			start_date: "2026-12-20",
			version: {
				id: "v",
				effective_date: "2026-12-20",
				goal: { type: "duration", target: 60, step: 15 },
			},
		},
		"2026-12-20",
		1
	)!;
	const result = notificationDecision({
		...input,
		facts: { ...facts, weeklyRoutines: [routine] },
	});
	expect(result).toMatchObject({
		daily: 1,
		weekly: 1,
		action: "review",
		target: null,
	});
	expect(result.message?.body).not.toContain("Treino");
});

it("never turns a test push into a completion", () => {
	expect(notificationDecision({ ...input, kind: "test" })).toMatchObject({
		action: "open",
		target: null,
		message: { body: "Notificações funcionando neste aparelho." },
	});
});
