// Morning digest (2.2.0): fixed 09:00 in the user's zone, independent of the
// reminder, at most once a day, titles only when the user allows them.
import {
	NotificationNotice,
	PushSubscriptionResponse,
	WEEKLY_VERSION_HEADER,
	type WeeklyMutation,
	type WeeklyGoal,
	SCHEDULE_VERSION_HEADER,
	GOAL_VERSION_HEADER,
	type GoalMutation,
} from "@habits/contracts";
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { pushTickets, reminderState } from "../src/db/schema.ts";
import { runScheduled } from "../src/scheduled.ts";
import {
	createUser,
	db,
	type EnvOverrides,
	json,
	makeApi,
	resetDb,
	type TestApi,
	type TestUser,
} from "./helpers.ts";
import { fakePushFetch, newVapidKeys, newWebPushKeys } from "./push-fakes.ts";

beforeEach(resetDb);

// Thursday 2026-11-19, São Paulo (UTC-3).
const TODAY = "2026-11-19";
const at = (date: string, time: string) =>
	new Date(Date.parse(`${date}T${time}:00-03:00`)).toISOString();
const AT_0900 = at(TODAY, "09:00");
const EXPO_TOKEN = "ExponentPushToken[pixel-9-token]";

let overrides: EnvOverrides;

function runCron(iso: string, fake: ReturnType<typeof fakePushFetch>) {
	return runScheduled({
		env: { ...env, ...overrides } as Env,
		now: Date.parse(iso),
		fetch: fake.fetch,
	});
}

async function createHabit(api: TestApi, user: TestUser, body: unknown) {
	const response = await api.request(
		"/v1/habits",
		json(body, { method: "POST", headers: user.auth() })
	);
	expect(response.status).toBe(201);
	return ((await response.json()) as { habit: { id: string } }).habit.id;
}

async function patchSettings(api: TestApi, user: TestUser, body: unknown) {
	const response = await api.request(
		"/v1/settings",
		json(body, { method: "PATCH", headers: user.auth() })
	);
	expect(response.status).toBe(200);
}

async function accountWithDevice() {
	const vapid = await newVapidKeys();
	overrides = {
		VAPID_PUBLIC_KEY: vapid.publicKey,
		VAPID_PRIVATE_KEY: vapid.privateKey,
		VAPID_SUBJECT: vapid.subject,
		ALLOW_SIGNUP: "true",
	};
	// Habits are created the day before, so single dates "tomorrow" are valid.
	const fake = fakePushFetch();
	const api = makeApi(at("2026-11-18", "12:00"), overrides, {
		fetch: fake.fetch,
	});
	const user = await createUser(api, "owner@example.com");
	const device = await api.request(
		"/v1/push/subscriptions",
		json(
			{ kind: "expo", token: EXPO_TOKEN },
			{ method: "POST", headers: user.auth() }
		)
	);
	expect(device.status).toBe(200);
	return { api, user, fake };
}
async function setup() {
	const { api, user, fake } = await accountWithDevice();
	const filter = await createHabit(api, user, {
		name: "Trocar filtro",
		schedule: { type: "interval", every: 8, anchor_date: TODAY },
		start_date: TODAY,
	});
	await createHabit(api, user, {
		name: "Consulta dermatologista",
		schedule: { type: "once", date: "2026-11-20" },
		start_date: "2026-11-20",
	});
	await createHabit(api, user, {
		name: "Ler",
		schedule: { type: "weekdays", days: [0, 1, 2, 3, 4, 5, 6] },
		start_date: "2026-11-18",
	});
	api.setNow(AT_0900);
	return { api, user, filter, fake };
}

const digestsOf = (fake: ReturnType<typeof fakePushFetch>) =>
	fake
		.expoSends()
		.flat()
		.filter((m) => (m.data as { kind?: string }).kind === "digest");

/** Interrupt the first habits query after the cron has loaded its candidates.
 * Use the unwrapped D1 binding for the competing write. */
function interruptRead(write: () => Promise<void>) {
	let pending = true;
	return new Proxy(env.DB, {
		get(target, key) {
			if (key === "prepare")
				return (sql: string) => {
					const statement = target.prepare(sql);
					if (!/from "habits"/i.test(sql) || !pending) return statement;
					return new Proxy(statement, {
						get(st, method) {
							if (method === "bind")
								return (...params: unknown[]) => {
									const bound = st.bind(...params);
									return new Proxy(bound, {
										get(inner, name) {
											const value = Reflect.get(inner, name, inner);
											if (name === "raw" || name === "all")
												return async (...args: unknown[]) => {
													if (pending) {
														pending = false;
														await write();
													}
													return value.apply(inner, args);
												};
											return typeof value === "function"
												? value.bind(inner)
												: value;
										},
									});
								};
							const value = Reflect.get(st, method, st);
							return typeof value === "function" ? value.bind(st) : value;
						},
					});
				};
			const value = Reflect.get(target, key, target);
			return typeof value === "function" ? value.bind(target) : value;
		},
	});
}

async function registerPhone(api: TestApi, user: TestUser) {
	const response = await api.request(
		"/v1/push/subscriptions",
		json(
			{ kind: "expo", token: EXPO_TOKEN, notification_version: 1 },
			{ method: "POST", headers: user.auth() }
		)
	);
	expect(response.status).toBe(200);
	return PushSubscriptionResponse.parse(await response.json()).subscription;
}

describe("morning digest cron", () => {
	it.each(["transfer", "disable"])(
		"rechecks the reminder after %s during digest delivery",
		async (scenario) => {
			const { api, user, fake } = await setup();
			const other = await createUser(api, "second@example.com");
			await registerPhone(api, user);
			await patchSettings(api, user, { reminder_time: "09:00" });
			const report = await runScheduled({
				env: { ...env, ...overrides } as Env,
				now: Date.parse(AT_0900),
				fetch: async (input, init) => {
					const response = await fake.fetch(input, init);
					if (scenario === "transfer") await registerPhone(api, other);
					else await patchSettings(api, user, { reminder_time: null });
					return response;
				},
			});
			expect(report).toMatchObject({ digests: 1, reminders: 0, sent: 1 });
			expect(fake.expoSends().flat()).toHaveLength(1);
			expect(await db.select().from(pushTickets)).toHaveLength(
				scenario === "transfer" ? 0 : 1
			);
			const [state] = await db
				.select()
				.from(reminderState)
				.where(eq(reminderState.user_id, user.id));
			expect(state?.last_reminder_date).toBeNull();
		}
	);
	it.each(["legacy privacy", "current privacy", "transfer", "facts"] as const)(
		"leaves the slot unclaimed after a concurrent change to %s",
		async (scenario) => {
			const { api, user, fake } = await setup();
			if (scenario !== "legacy privacy") await registerPhone(api, user);
			const other = await createUser(api, "second@example.com");
			let changed = false;
			const monitored = interruptRead(async () => {
				api.setNow(at(TODAY, "09:01"));
				if (scenario === "transfer") await registerPhone(api, other);
				else if (scenario === "facts")
					await createHabit(api, user, {
						name: "Chegou",
						schedule: { type: "once", date: TODAY },
						start_date: TODAY,
					});
				else
					await patchSettings(api, user, {
						show_titles_in_notifications: false,
					});
				changed = true;
			});
			const report = await runScheduled({
				env: { ...env, ...overrides, DB: monitored } as Env,
				now: Date.parse(AT_0900),
				fetch: fake.fetch,
			});
			expect(changed).toBe(true);
			expect(fake.expoSends().flat()).toHaveLength(0);
			expect(report.sent).toBe(0);
			expect(
				await db
					.select()
					.from(reminderState)
					.where(eq(reminderState.user_id, user.id))
			).toEqual([]);
			const next = await runCron(at(TODAY, "09:15"), fake);
			expect(next.sent).toBe(scenario === "transfer" ? 0 : 1);
			if (scenario.endsWith("privacy"))
				expect(JSON.stringify(digestsOf(fake))).not.toMatch(/filtro|Consulta/);
		}
	);
	it("caps a 23:45 reminder at the local midnight even when UTC is already Sunday", async () => {
		const { api, user, fake } = await setup();
		const device = await registerPhone(api, user);
		await patchSettings(api, user, { reminder_time: "23:45" });
		const date = "2026-11-21";
		const now = at(date, "23:45");
		expect((await runCron(now, fake)).sent).toBe(1);
		const [message] = fake.expoSends().flat();
		expect(message).toMatchObject({ ttl: 900 });
		expect(
			NotificationNotice.parse(
				JSON.parse((message!.data as { notice: string }).notice)
			)
		).toMatchObject({
			date,
			binding: device.notification_binding,
			kind: "reminder",
			expires_at: Date.parse(at("2026-11-22", "00:00")),
		});
		expect((await runCron(at("2026-11-22", "00:00"), fake)).sent).toBe(0);
	});
	it("delivers each slot once to mixed installs with constant D1 cost", async () => {
		async function measure(extra: number) {
			const { api, user, fake } = await setup();
			for (let i = 0; i < extra; i++) {
				await createHabit(api, user, {
					name: "Privado " + i,
					schedule: { type: "once", date: TODAY },
					start_date: TODAY,
				});
			}
			await patchSettings(api, user, {
				reminder_time: "09:00",
				show_titles_in_notifications: false,
			});
			const register = async (body: unknown) => {
				const response = await api.request(
					"/v1/push/subscriptions",
					json(body, { method: "POST", headers: user.auth() })
				);
				expect(response.status).toBe(200);
				return PushSubscriptionResponse.parse(await response.json())
					.subscription;
			};
			const token = "ExponentPushToken[new-phone]";
			const device = await register({
				kind: "expo",
				token,
				notification_version: 1,
			});
			await register({
				kind: "webpush",
				endpoint: "https://push.example.com/browser",
				keys: await newWebPushKeys(),
			});

			// Count individual prepared statements, including those in batches.
			let statements = 0;
			const monitored = new Proxy(env.DB, {
				get(target, key) {
					if (key === "prepare")
						return (sql: string) => {
							statements++;
							return target.prepare(sql);
						};
					const value = Reflect.get(target, key, target);
					return typeof value === "function" ? value.bind(target) : value;
				},
			});
			const now = Date.parse(AT_0900);
			const report = await runScheduled({
				env: { ...env, ...overrides, DB: monitored } as Env,
				now,
				fetch: fake.fetch,
			});
			expect(report).toMatchObject({ digests: 1, reminders: 1, sent: 6 });
			expect(statements).toBeGreaterThan(0);
			expect(statements).toBeLessThanOrEqual(50);
			expect(await runCron(AT_0900, fake)).toMatchObject({ sent: 0 });
			expect(fake.web().map((r) => r.headers.get("Topic"))).toEqual([
				"digest",
				"reminder",
			]);
			const messages = fake.expoSends().flat();
			expect(messages).toHaveLength(4);
			expect(JSON.stringify(messages)).not.toMatch(
				/filtro|Consulta|Privado|owner@/
			);
			expect(JSON.stringify(messages)).not.toContain(user.id);
			const legacy = messages.filter((m) => m.to === EXPO_TOKEN);
			expect(legacy.map((m) => m.data)).toEqual([
				{ kind: "digest", url: "/day/hoje" },
				{ kind: "reminder", url: "/day/hoje" },
			]);
			const modern = messages.filter((m) => m.to === token);
			expect(modern).toHaveLength(2);
			const sizes = modern.map((message, i) => {
				const kind = i === 0 ? "digest" : "reminder";
				expect(message.body).toBe(legacy[i]?.body);
				expect(String(message.body).length).toBeLessThanOrEqual(240);
				expect(message.data).toEqual({
					kind,
					url: "/day/hoje",
					notice: expect.any(String),
				});
				const notice = NotificationNotice.parse(
					JSON.parse((message.data as { notice: string }).notice)
				);
				expect(notice).toEqual({
					v: 1,
					kind,
					date: TODAY,
					binding: device.notification_binding,
					generated_at: now,
					expires_at: now + (i === 0 ? 6 : 12) * 3600000,
					facts_seq: expect.any(Number),
					organization_version: 0,
					show_titles: false,
				});
				expect(notice.facts_seq).toBeGreaterThan(0);
				return new TextEncoder().encode(JSON.stringify(message)).byteLength;
			});
			expect(Math.max(...sizes)).toBeLessThan(1024);
			return statements;
		}
		const baseline = await measure(0);
		expect(baseline).toBe(16);
		await resetDb();
		expect(await measure(9)).toBe(baseline);
	});

	it("keeps both slots open for a late sync and sends only the legacy payload once", async () => {
		const { api, user, fake } = await accountWithDevice();
		api.setNow(AT_0900);
		await patchSettings(api, user, { reminder_time: "09:00" });
		expect(await runCron(AT_0900, fake)).toMatchObject({
			digests: 0,
			reminders: 0,
		});
		const add = (name: string) =>
			createHabit(api, user, {
				name,
				schedule: { type: "once", date: TODAY },
				start_date: TODAY,
			});
		api.setNow(at(TODAY, "09:12"));
		await add("Ler");
		expect(await runCron(at(TODAY, "09:15"), fake)).toMatchObject({
			digests: 1,
			reminders: 1,
		});
		api.setNow(at(TODAY, "09:20"));
		await add("Estudar");
		expect(await runCron(at(TODAY, "09:30"), fake)).toMatchObject({
			digests: 0,
			reminders: 0,
		});
		const messages = fake.expoSends().flat();
		expect(messages.map((m) => m.data)).toEqual([
			{ kind: "digest", url: "/day/hoje" },
			{ kind: "reminder", url: "/day/hoje" },
		]);
		expect(messages[0]?.body).toContain("Ler");
		expect(messages[1]?.body).toBe("Você tem 1 hábito pendente hoje.");
	});

	it("sends today's highlights, the total and tomorrow's single date at 09:00", async () => {
		const { fake } = await setup();

		const early = await runCron(at(TODAY, "08:45"), fake);
		expect(early.digests).toBe(0);

		const report = await runCron(AT_0900, fake);
		expect(report).toMatchObject({ digests: 1, reminders: 0, sent: 1 });
		expect(digestsOf(fake)).toEqual([
			expect.objectContaining({
				to: EXPO_TOKEN,
				title: "Resumo do dia",
				body: "Hoje: Trocar filtro. 2 hábitos hoje. Amanhã: Consulta dermatologista.",
				data: { url: "/day/hoje", kind: "digest" },
			}),
		]);
	});

	it("sends at most once a day, also when two runs overlap", async () => {
		const { user, fake } = await setup();
		const reports = await Promise.all([
			runCron(AT_0900, fake),
			runCron(AT_0900, fake),
		]);
		expect(reports.map((r) => r.digests).sort()).toEqual([0, 1]);
		await runCron(at(TODAY, "09:15"), fake);
		expect(digestsOf(fake)).toHaveLength(1);

		const [state] = await db
			.select()
			.from(reminderState)
			.where(eq(reminderState.user_id, user.id));
		expect(state?.last_digest_date).toBe(TODAY);
		expect(state?.last_reminder_date ?? null).toBeNull();
	});

	it("catches up within the window when the cron is late, not after", async () => {
		const { fake } = await setup();
		await runCron(at(TODAY, "11:45"), fake);
		expect(digestsOf(fake)).toHaveLength(1);

		await resetDb();
		const other = await setup();
		await runCron(at(TODAY, "12:00"), other.fake);
		expect(digestsOf(other.fake)).toHaveLength(0);
	});

	it("hides habit names when the user turns titles off", async () => {
		const { api, user, fake } = await setup();
		await patchSettings(api, user, { show_titles_in_notifications: false });

		await runCron(AT_0900, fake);
		const [digest] = digestsOf(fake);
		expect(digest?.body).toBe("Você tem compromissos hoje e amanhã.");
		expect(JSON.stringify(fake.expoSends())).not.toMatch(/filtro|Consulta/);
	});

	it("is not sent when turned off, and the reminder still works", async () => {
		const { api, user, fake } = await setup();
		await patchSettings(api, user, {
			morning_digest_enabled: false,
			reminder_time: "09:00",
		});

		const report = await runCron(AT_0900, fake);
		expect(report).toMatchObject({ digests: 0, reminders: 1 });
	});

	it("sends both the digest and the reminder when they share a time", async () => {
		const { api, user, fake } = await setup();
		await patchSettings(api, user, { reminder_time: "09:00" });

		const report = await runCron(AT_0900, fake);
		expect(report).toMatchObject({
			digests: 1,
			reminders: 1,
			usersNotified: 1,
		});
		const tags = fake
			.expoSends()
			.flat()
			.map((m) => (m.data as { kind: string }).kind);
		expect(tags.sort()).toEqual(["digest", "reminder"]);
	});

	it("is not sent when everything today is done and nothing happens tomorrow", async () => {
		const { api, user, fake } = await setup();
		api.setNow(at("2026-11-20", "08:00"));
		// On the 20th: Ler (daily) and the appointment; the filter is not due.
		const habits = (await (
			await api.request("/v1/habits", {
				headers: { ...user.auth(), [SCHEDULE_VERSION_HEADER]: "2" },
			})
		).json()) as { habits: { id: string; name: string }[] };
		for (const habit of habits.habits) {
			if (habit.name === "Trocar filtro") continue;
			const done = await api.request(
				`/v1/habits/${habit.id}/completions/2026-11-20`,
				json({ completed: true }, { method: "PUT", headers: user.auth() })
			);
			expect(done.status).toBe(200);
		}
		await runCron(at("2026-11-20", "09:00"), fake);
		expect(digestsOf(fake)).toHaveLength(0);
	});

	it("reaches web devices too, and keeps going when one device fails", async () => {
		const { api, user } = await setup();
		for (const name of ["gone", "ok"]) {
			const response = await api.request(
				"/v1/push/subscriptions",
				json(
					{
						kind: "webpush",
						endpoint: `https://push.example.com/${name}`,
						keys: await newWebPushKeys(),
					},
					{ method: "POST", headers: user.auth() }
				)
			);
			expect(response.status).toBe(200);
		}
		const fake = fakePushFetch({
			web: { "https://push.example.com/gone": 410 },
		});
		const report = await runCron(AT_0900, fake);
		expect(report).toMatchObject({ digests: 1, sent: 2, removed: 1 });
	});
});

describe("quantitative notifications", () => {
	async function setupGoal(showTitles: boolean) {
		const { api, user, fake } = await accountWithDevice();
		const habit_id = await createHabit(api, user, {
			name: "Hidratação",
			schedule: { type: "interval", every: 8, anchor_date: TODAY },
			start_date: TODAY,
		});
		await patchSettings(api, user, {
			show_titles_in_notifications: showTitles,
			reminder_time: "09:00",
		});
		api.setNow(at(TODAY, "08:30"));
		const push = async (mutation: GoalMutation) => {
			const response = await api.request(
				"/v1/sync/goals/push",
				json(
					{ protocol: 1, goal_version: 1, mutation },
					{
						method: "POST",
						headers: { ...user.auth(), [GOAL_VERSION_HEADER]: "1" },
					}
				)
			);
			expect(response.status).toBe(200);
		};
		const goal_version_id = crypto.randomUUID();
		const base = { habit_id, created_at: Date.parse(at(TODAY, "08:30")) };
		await push({
			...base,
			type: "goal.set",
			mutation_id: crypto.randomUUID(),
			expected_version_id: null,
			version: {
				id: goal_version_id,
				effective_date: TODAY,
				goal: { type: "quantity", unit: "copos", target: 8000, step: 1000 },
			},
		});
		const fields = {
			...base,
			goal_version_id,
			date: TODAY,
			origin_date: TODAY,
		};
		const add = (amount: number) =>
			push({
				...fields,
				type: "progress.add",
				mutation_id: crypto.randomUUID(),
				amount,
			});
		await add(7000);
		return {
			add,
			api,
			correct: () =>
				push({
					...fields,
					type: "progress.correct",
					mutation_id: crypto.randomUUID(),
					expected_total: 9000,
					expected_revision: 2,
					total: 4000,
				}),
			fake,
		};
	}
	it.each([true, false])(
		"counts a partial as one pending habit and respects privacy (titles=%s)",
		async (showTitles) => {
			const { fake } = await setupGoal(showTitles);
			expect(await runCron(AT_0900, fake)).toMatchObject({
				digests: 1,
				reminders: 1,
				sent: 2,
			});
			const messages = fake.expoSends().flat();
			expect(messages.map((m) => m.body)).toEqual(
				expect.arrayContaining([
					showTitles
						? "Hoje: Hidratação. 1 hábito hoje."
						: "Você tem compromissos hoje.",
					"Você tem 1 hábito pendente hoje.",
				])
			);
			expect(JSON.stringify(messages)).not.toMatch(/copos|8000|7000/);
			if (!showTitles)
				expect(JSON.stringify(messages)).not.toContain("Hidratação");
			expect(await runCron(at(TODAY, "09:15"), fake)).toMatchObject({
				digests: 0,
				reminders: 0,
			});
		}
	);
	it("suppresses both notifications above target and only reopens through the scheduled job after correction", async () => {
		const { fake, add, api, correct } = await setupGoal(true);
		await add(2000);
		expect(await runCron(AT_0900, fake)).toMatchObject({
			digests: 0,
			reminders: 0,
			sent: 0,
		});
		api.setNow(at(TODAY, "09:05"));
		await correct();
		expect(fake.expoSends()).toHaveLength(0);
		expect(await runCron(at(TODAY, "09:15"), fake)).toMatchObject({
			digests: 1,
			reminders: 1,
			sent: 2,
		});
	});

	it("does not send a late notification after both delivery windows close", async () => {
		const { fake, add, api, correct } = await setupGoal(false);
		await add(2000);
		api.setNow(at(TODAY, "12:00"));
		await correct();
		expect(await runCron(at(TODAY, "12:15"), fake)).toMatchObject({
			digests: 0,
			reminders: 0,
			sent: 0,
		});
		expect(fake.expoSends()).toHaveLength(0);
	});
});

async function weeklyGoal(api: TestApi, user: TestUser, goal: WeeklyGoal) {
	const id = () => crypto.randomUUID();
	const base = { habit_id: id(), created_at: 1 };
	const sunday = "2026-11-15";
	const version = { id: id(), effective_date: sunday, goal };
	async function push(mutation: WeeklyMutation) {
		const res = await api.request(
			"/v1/sync/weekly/push",
			json(
				{ protocol: 1, weekly_version: 1, mutation },
				{
					method: "POST",
					headers: { ...user.auth(), [WEEKLY_VERSION_HEADER]: "1" },
				}
			)
		);
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({ status: "applied" });
	}
	await push({
		...base,
		type: "weekly.create",
		mutation_id: id(),
		name: "Meta confidencial",
		start_date: sunday,
		version,
	});
	return (excused: boolean, expected_revision: number) =>
		push({
			...base,
			type: "weekly.excuse",
			mutation_id: id(),
			week_start: sunday,
			goal_version_id: version.id,
			excused,
			expected_revision,
		});
}

describe("weekly notification integration", () => {
	it("shares existing claims across concurrent runs and a reopened week, even without daily habits", async () => {
		const { api, user, fake } = await accountWithDevice();
		api.setNow(AT_0900);
		await patchSettings(api, user, {
			reminder_time: "09:00",
			show_titles_in_notifications: false,
		});
		const excuse = await weeklyGoal(api, user, { type: "days", target: 3 });
		await weeklyGoal(api, await createUser(api, "other@example.com"), {
			type: "days",
			target: 3,
		});
		await Promise.all([runCron(AT_0900, fake), runCron(AT_0900, fake)]);
		const messages = fake.expoSends().flat();
		expect(messages).toHaveLength(2);
		expect(messages).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					body: "1 meta semanal em andamento.",
					data: { kind: "digest", url: "/day/hoje" },
				}),
				expect.objectContaining({
					body: "1 meta semanal precisa de atenção hoje.",
					data: { kind: "reminder", url: "/day/hoje" },
				}),
			])
		);
		await excuse(true, 0);
		await excuse(false, 1);
		expect(await runCron(at(TODAY, "09:15"), fake)).toMatchObject({ sent: 0 });
	});

	it("keeps daily counts separate and only adds duration to the Saturday reminder", async () => {
		const { api, user, fake } = await setup();
		await patchSettings(api, user, {
			reminder_time: "09:00",
			show_titles_in_notifications: true,
		});
		await weeklyGoal(api, user, { type: "duration", target: 135, step: 15 });
		const excuse = await weeklyGoal(api, user, { type: "days", target: 3 });
		await excuse(true, 0);
		await runCron(AT_0900, fake);
		expect(digestsOf(fake)[0]?.body).toBe(
			"Hoje: Trocar filtro. 2 hábitos hoje. Amanhã: Consulta dermatologista. 1 meta semanal em andamento."
		);
		expect(
			fake
				.expoSends()
				.flat()
				.map((m) => m.body)
		).toContain("Você tem 2 hábitos pendentes hoje.");
		await runCron(at("2026-11-21", "09:00"), fake);
		expect(
			fake
				.expoSends()
				.flat()
				.some((m) =>
					String(m.body).endsWith(
						"hoje. 1 meta semanal precisa de atenção hoje."
					)
				)
		).toBe(true);
		expect(JSON.stringify(fake.expoSends())).not.toMatch(
			/confidencial|135 min/
		);
	});
});
