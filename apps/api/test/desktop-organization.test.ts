import {
	DayResponse,
	DesktopOrganizationSchema,
	DesktopTaskMergePreview,
	type Habit,
	SummaryResponse,
} from "@habits/contracts";
import {
	dayItems,
	dayView,
	heatmapLevel,
	mergedDay,
	overviewStats,
	rescheduleIndex,
	summarizeMergedYear,
	todayView,
	completionRatio,
} from "@habits/core";
import { eq } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import {
	completions,
	desktopOrganization,
	habitReschedules,
	habits,
	syncState,
} from "../src/db/schema.ts";
import {
	createUser,
	db,
	json,
	makeApi,
	resetDb,
	type TestUser,
} from "./helpers.ts";

const path = "/v1/desktop-organization";
const mergePath = `${path}/merges`;
const archivedPath = "/v1/habits/archived-tasks";
const emptyOrganization = { version: 0, classifications: {}, merges: [] };
const initialTime = "2026-10-08T15:00:00Z";
const nextTime = "2026-10-09T15:00:00Z";
const api = makeApi(initialTime, { ALLOW_SIGNUP: "true" });

beforeEach(async () => {
	api.setNow(initialTime);
	await resetDb();
});

function request(user: TestUser, url: string, method = "GET", body?: unknown) {
	return api.request(
		url,
		json(body, {
			method,
			headers: { ...user.auth(), "X-Habits-Schedule-Version": "3" },
		})
	);
}

async function createHabit(
	user: TestUser,
	name: string,
	day = "2026-10-08",
	recurring = false
) {
	const response = await request(user, "/v1/habits", "POST", {
		name,
		schedule: recurring
			? { type: "weekdays", days: [4] }
			: { type: "once", date: day },
		start_date: day,
	});
	expect(response.status, await response.clone().text()).toBe(201);
	return ((await response.json()) as { habit: Habit }).habit;
}

async function preview(
	user: TestUser,
	primaryId: string,
	...sourceIds: string[]
) {
	const response = await request(user, `${path}/merge-preview`, "POST", {
		primaryId,
		sourceIds,
	});
	expect(response.status, await response.clone().text()).toBe(200);
	return DesktopTaskMergePreview.parse(await response.json());
}

async function mark(user: TestUser, habitId: string, date: string) {
	expect(
		(
			await request(user, `/v1/habits/${habitId}/completions/${date}`, "PUT", {
				completed: true,
			})
		).status
	).toBe(200);
}

it("reversibly projects an archived source under the primary without writing history or sync", async () => {
	const owner = await createUser(api, "owner@example.com");
	const primary = await createHabit(owner, "Consulta", "2026-10-09");
	const source = await createHabit(owner, "Consulta antiga");
	const sourcePath = `/v1/habits/${source.id}`;
	await mark(owner, source.id, "2026-10-08");
	expect(
		(await request(owner, sourcePath, "PATCH", { archived: true })).status
	).toBe(200);
	api.setNow(nextTime);

	const history = async () => ({
		habits: await db.select().from(habits).where(eq(habits.user_id, owner.id)),
		completions: await db
			.select()
			.from(completions)
			.where(eq(completions.user_id, owner.id)),
		reschedules: await db
			.select()
			.from(habitReschedules)
			.where(eq(habitReschedules.user_id, owner.id)),
		sync: await db
			.select()
			.from(syncState)
			.where(eq(syncState.user_id, owner.id)),
		day: await (await request(owner, "/v1/day?date=2026-10-08")).json(),
		summary: await (await request(owner, "/v1/summary?year=2026")).json(),
	});
	const before = await history();
	expect(await (await request(owner, path)).json()).toEqual(emptyOrganization);
	const plan = await preview(owner, primary.id, source.id);
	expect(plan).toMatchObject({
		effectiveDate: "2026-10-09",
		startDate: "2026-10-08",
		historicalCompletedDates: ["2026-10-08"],
		historicalAddedDates: ["2026-10-08"],
		impact: {
			fromYear: 2026,
			throughYear: 2026,
			before: { possible: 2, completed: 1 },
			after: { possible: 2, completed: 1 },
		},
	});
	const id = crypto.randomUUID();
	const saved = await request(owner, mergePath, "POST", { ...plan, id });
	expect(saved.status, await saved.clone().text()).toBe(200);
	const organization = DesktopOrganizationSchema.parse(await saved.json());
	expect(organization.merges).toEqual([
		{
			id,
			primaryId: primary.id,
			sourceIds: [source.id],
			effectiveDate: "2026-10-09",
			startDate: "2026-10-08",
		},
	]);
	expect(await (await request(owner, archivedPath)).json()).toEqual({
		tasks: [],
	});
	const oldSourceVersion = before.habits.find(
		(habit) => habit.id === source.id
	)?.server_seq;
	expect(
		(
			await request(owner, archivedPath, "POST", {
				id: crypto.randomUUID(),
				source_id: source.id,
				source_version: oldSourceVersion,
				name: "Tentativa de reutilização",
				description: "",
				schedule: { type: "once", date: "2026-10-09" },
			})
		).status
	).toBe(409);
	expect(
		await (await request(owner, "/v1/day?date=2026-10-08&merged=1")).json()
	).toMatchObject({
		possible_habits: [expect.objectContaining({ id: primary.id })],
		completed_habit_ids: [primary.id],
	});
	expect(await history()).toEqual(before);

	const undone = await request(
		owner,
		`${mergePath}/${id}?version=${organization.version}`,
		"DELETE"
	);
	expect(undone.status, await undone.clone().text()).toBe(200);
	expect(await undone.json()).toEqual({
		...emptyOrganization,
		version: organization.version + 1,
	});
	expect(
		await (await request(owner, "/v1/day?date=2026-10-08&merged=1")).json()
	).toEqual(before.day);
	expect(await history()).toEqual(before);
});

it("collapses duplicate completions by date and rejects a concurrent stale preview", async () => {
	const owner = await createUser(api, "owner@example.com");
	const primary = await createHabit(owner, "Consulta");
	const source = await createHabit(owner, "Duplicada");
	await mark(owner, primary.id, "2026-10-08");
	await mark(owner, source.id, "2026-10-08");
	api.setNow(nextTime);
	const oldPlan = await preview(owner, primary.id, source.id);
	expect(oldPlan).toMatchObject({
		historicalCompletedDates: ["2026-10-08"],
		historicalAddedDates: [],
		impact: {
			before: { possible: 2, completed: 2 },
			after: { possible: 1, completed: 1 },
		},
	});
	expect(
		(
			await request(owner, `/v1/habits/${source.id}`, "PATCH", {
				name: "Outra descrição",
			})
		).status
	).toBe(200);
	expect(
		(
			await request(owner, mergePath, "POST", {
				...oldPlan,
				id: crypto.randomUUID(),
			})
		).status
	).toBe(409);

	const plan = await preview(owner, primary.id, source.id);
	const payload = { ...plan, id: crypto.randomUUID() };
	const saves = await Promise.all([
		request(owner, mergePath, "POST", payload),
		request(owner, mergePath, "POST", { ...plan, id: crypto.randomUUID() }),
	]);
	expect(saves.map(({ status }) => status).sort()).toEqual([200, 409]);
	const [winner] = DesktopOrganizationSchema.parse(
		await (await request(owner, path)).json()
	).merges;
	expect(
		(await request(owner, mergePath, "POST", { ...payload, id: winner?.id }))
			.status
	).toBe(200);
	expect(
		await (await request(owner, "/v1/summary?year=2026&merged=1")).json()
	).toMatchObject({
		days: [
			expect.objectContaining({
				date: "2026-10-08",
				possible: 1,
				completed: 1,
			}),
		],
	});
});

it("rejects foreign, ineligible and duplicate participants and leaves legacy groups untouched", async () => {
	const owner = await createUser(api, "owner@example.com");
	const other = await createUser(api, "other@example.com");
	const primary = await createHabit(owner, "Consulta");
	const recurring = await createHabit(owner, "Curso", undefined, true);
	const foreign = await createHabit(other, "Outra conta");
	const groups = JSON.stringify([
		{ id: crypto.randomUUID(), name: "Grupo antigo", habitIds: [primary.id] },
	]);
	await db
		.insert(desktopOrganization)
		.values({ user_id: owner.id, version: 1, classifications: {}, groups });
	expect((await api.request(path)).status).toBe(401);
	expect(await (await request(owner, path)).json()).toEqual({
		...emptyOrganization,
		version: 1,
	});
	expect(await (await request(other, path)).json()).toEqual(emptyOrganization);
	for (const sourceIds of [[foreign.id], [recurring.id], [primary.id]]) {
		expect(
			(
				await request(owner, `${path}/merge-preview`, "POST", {
					primaryId: primary.id,
					sourceIds,
				})
			).status
		).toBe(422);
	}

	const classifications = { [recurring.id]: "task" };
	const statuses = await Promise.all([
		request(owner, path, "PUT", { version: 1, classifications }),
		request(owner, path, "PUT", {
			version: 1,
			classifications: { ...classifications, [primary.id]: "task" },
		}),
	]);
	expect(statuses.map(({ status }) => status).sort()).toEqual([200, 409]);
	expect(
		(
			await db.query.desktopOrganization.findFirst({
				where: eq(desktopOrganization.user_id, owner.id),
			})
		)?.groups
	).toBe(groups);
	await preview(owner, primary.id, recurring.id);
	expect(
		(await request(other, path, "PUT", { version: 0, classifications })).status
	).toBe(422);
});

it("blocks suppressing an unmatched completion on the effective date", async () => {
	const owner = await createUser(api, "owner@example.com");
	const primary = await createHabit(owner, "Consulta");
	const source = await createHabit(owner, "Duplicada");
	await mark(owner, source.id, "2026-10-08");
	const selection = { primaryId: primary.id, sourceIds: [source.id] };
	const unmatchedResponse = await request(
		owner,
		`${path}/merge-preview`,
		"POST",
		selection
	);
	expect(unmatchedResponse.status).toBe(422);
	expect(await unmatchedResponse.json()).toEqual({
		error: {
			code: "validation_error",
			message:
				"A selected source has a completion on or after the effective date that the primary task does not have.",
			details: { reason: "unmatched_completion_after_effective" },
		},
	});
	await mark(owner, primary.id, "2026-10-08");
	await preview(owner, primary.id, source.id);
});

it("includes selected task history from other years in preview totals", async () => {
	const owner = await createUser(api, "owner@example.com");
	api.setNow("2025-12-31T15:00:00Z");
	const source = await createHabit(owner, "Consulta antiga", "2025-12-31");
	await mark(owner, source.id, "2025-12-31");
	api.setNow(initialTime);
	const primary = await createHabit(owner, "Consulta");
	await createHabit(owner, "Outra consulta fora da seleção");
	const plan = await preview(owner, primary.id, source.id);
	expect(plan).toMatchObject({
		startDate: "2025-12-31",
		historicalCompletedDates: ["2025-12-31"],
		historicalAddedDates: ["2025-12-31"],
		impact: {
			fromYear: 2025,
			throughYear: 2026,
			before: { possible: 2, completed: 1 },
			after: { possible: 2, completed: 1 },
		},
	});
});

it("preserves merge links for restore and prunes them at permanent removal", async () => {
	const owner = await createUser(api, "owner@example.com");
	const primary = await createHabit(owner, "Consulta");
	const source = await createHabit(owner, "Outra consulta");
	const remaining = await createHabit(owner, "Consulta remanescente");
	const primaryPath = `/v1/habits/${primary.id}`;
	const sourcePath = `/v1/habits/${source.id}`;
	for (const habitPath of [primaryPath, sourcePath]) {
		expect(
			(await request(owner, habitPath, "PATCH", { archived: true })).status
		).toBe(200);
	}
	const plan = await preview(owner, primary.id, source.id, remaining.id);
	const saved = await request(owner, mergePath, "POST", {
		...plan,
		id: crypto.randomUUID(),
	});
	expect(saved.status, await saved.clone().text()).toBe(200);
	const organization = DesktopOrganizationSchema.parse(await saved.json());
	expect((await request(owner, primaryPath, "DELETE")).status).toBe(200);
	expect(await (await request(owner, path)).json()).toEqual(organization);
	expect(await (await request(owner, archivedPath)).json()).toMatchObject({
		tasks: [
			expect.objectContaining({
				habit: expect.objectContaining({ id: source.id }),
			}),
		],
	});
	expect((await request(owner, `${primaryPath}/restore`, "POST")).status).toBe(
		200
	);
	expect(await (await request(owner, archivedPath)).json()).toMatchObject({
		tasks: [
			expect.objectContaining({
				habit: expect.objectContaining({ id: primary.id }),
			}),
		],
	});
	expect((await request(owner, sourcePath, "DELETE")).status).toBe(200);
	await db.delete(habits).where(eq(habits.id, source.id));
	expect(await (await request(owner, path)).json()).toEqual({
		...organization,
		version: organization.version + 1,
		merges: [{ ...organization.merges[0], sourceIds: [remaining.id] }],
	});
	expect((await request(owner, primaryPath, "DELETE")).status).toBe(200);
	await db.delete(habits).where(eq(habits.id, primary.id));
	expect(await (await request(owner, path)).json()).toEqual({
		...emptyOrganization,
		version: organization.version + 2,
	});
});

it("matches @habits/core across two time zones and merge/undo edge cases", async () => {
	// 2026-03-01T02:00:00Z is 2026-02-28 in Sao Paulo and 2026-03-01 in Tokyo.
	const instant = "2026-03-01T02:00:00Z";
	const tzApi = makeApi(instant, {
		ALLOW_SIGNUP: "true",
		RECURRING_OVERDUE_FROM: "2026-01-01",
	});

	async function req(
		user: TestUser,
		url: string,
		method = "GET",
		body?: unknown
	) {
		return tzApi.request(
			url,
			json(body, {
				method,
				headers: { ...user.auth(), "X-Habits-Schedule-Version": "3" },
			})
		);
	}

	for (const [index, { timeZone, today }] of [
		{ timeZone: "America/Sao_Paulo", today: "2026-02-28" },
		{ timeZone: "Asia/Tokyo", today: "2026-03-01" },
	].entries()) {
		await resetDb();
		tzApi.setNow(instant);
		const user = await createUser(tzApi, `tz${index}@example.com`);
		expect(
			(await req(user, "/v1/settings", "PATCH", { timezone: timeZone })).status
		).toBe(200);

		tzApi.setNow("2026-01-01T10:00:00Z");
		const primaryRes = await req(user, "/v1/habits", "POST", {
			name: "Fechar",
			schedule: { type: "monthly_days", days: [10, 12] },
			start_date: "2026-01-01",
		});
		expect(primaryRes.status).toBe(201);
		const primary = ((await primaryRes.json()) as { habit: Habit }).habit;

		const sourceRes = await req(user, "/v1/habits", "POST", {
			name: "Fechar dup",
			schedule: { type: "monthly_days", days: [10, 14] },
			start_date: "2026-01-01",
		});
		const source = ((await sourceRes.json()) as { habit: Habit }).habit;

		const otherRes = await req(user, "/v1/habits", "POST", {
			name: "Diário",
			schedule: { type: "weekdays", days: [0, 1, 2, 3, 4, 5, 6] },
			start_date: "2026-01-01",
		});
		const other = ((await otherRes.json()) as { habit: Habit }).habit;

		tzApi.setNow("2026-01-10T10:00:00Z");
		expect(
			(
				await req(
					user,
					`/v1/habits/${source.id}/completions/2026-01-10`,
					"PUT",
					{
						completed: true,
					}
				)
			).status
		).toBe(200);
		tzApi.setNow("2026-02-10T10:00:00Z");
		expect(
			(
				await req(
					user,
					`/v1/habits/${primary.id}/completions/2026-02-10`,
					"PUT",
					{
						completed: true,
					}
				)
			).status
		).toBe(200);
		expect(
			(
				await req(
					user,
					`/v1/habits/${source.id}/completions/2026-02-10`,
					"PUT",
					{
						completed: true,
					}
				)
			).status
		).toBe(200);

		tzApi.setNow(instant);
		expect(
			(
				await req(user, path, "PUT", {
					version: 0,
					classifications: { [primary.id]: "task", [source.id]: "task" },
				})
			).status
		).toBe(200);
		const previewRes = await req(user, `${path}/merge-preview`, "POST", {
			primaryId: primary.id,
			sourceIds: [source.id],
		});
		expect(previewRes.status).toBe(200);
		const plan = DesktopTaskMergePreview.parse(await previewRes.json());
		const mergeRes = await req(user, mergePath, "POST", {
			...plan,
			id: crypto.randomUUID(),
		});
		expect(mergeRes.status).toBe(200);
		const org = DesktopOrganizationSchema.parse(await mergeRes.json());

		const dayRes = await req(
			user,
			`/v1/day?date=${today}&merged=1&overdue_policy=recurring`
		);
		const apiToday = DayResponse.parse(await dayRes.json());
		const apiSummary = SummaryResponse.parse(
			await (await req(user, "/v1/summary?year=2026&merged=1")).json()
		);

		const allHabits = [primary, source, other];
		const allCompletions = [
			{
				id: "c1",
				habit_id: source.id,
				date: "2026-01-10",
				completed_at: 1,
				created_at: 1,
				updated_at: 1,
				deleted_at: null,
			},
			{
				id: "c2",
				habit_id: primary.id,
				date: "2026-02-10",
				completed_at: 1,
				created_at: 1,
				updated_at: 1,
				deleted_at: null,
			},
			{
				id: "c3",
				habit_id: source.id,
				date: "2026-02-10",
				completed_at: 1,
				created_at: 1,
				updated_at: 1,
				deleted_at: null,
			},
		];
		const coreToday = mergedDay(
			todayView(allHabits, allCompletions, today, {
				timeZone,
				reschedules: rescheduleIndex([], []),
				recurringOverdueFrom: "2026-01-01",
			}),
			allHabits,
			org.merges
		);
		const coreSummary = summarizeMergedYear(
			allHabits,
			allCompletions,
			{ year: 2026, today, timeZone, reschedules: rescheduleIndex([], []) },
			org.merges
		);

		expect(apiToday.possible_habits.map((h) => h.id)).toEqual(
			coreToday.possible_habits.map((h) => h.id)
		);
		expect(dayItems(apiToday).progress).toEqual(dayItems(coreToday).progress);
		expect(apiSummary.days).toEqual(coreSummary);
		expect(
			apiSummary.days.map((d) =>
				heatmapLevel(completionRatio(d.completed, d.possible))
			)
		).toEqual(
			coreSummary.map((d) =>
				heatmapLevel(completionRatio(d.completed, d.possible))
			)
		);
		expect(overviewStats({ days: apiSummary.days, today, year: 2026 })).toEqual(
			overviewStats({ days: coreSummary, today, year: 2026 })
		);

		// Also check historical merged day 2026-01-10 (1/2 -> 1/1)
		const jan10 = DayResponse.parse(
			await (await req(user, "/v1/day?date=2026-01-10&merged=1")).json()
		);
		const coreJan10 = mergedDay(
			dayView(allHabits, allCompletions, "2026-01-10", {
				timeZone,
				reschedules: rescheduleIndex([], []),
			}),
			allHabits,
			org.merges
		);
		expect(jan10.completed_habit_ids).toEqual(coreJan10.completed_habit_ids);
		expect(jan10.merged_history_ids).toEqual(coreJan10.merged_history_ids);
		expect(dayItems(jan10).progress).toEqual({ possible: 2, completed: 1 });
	}
});
