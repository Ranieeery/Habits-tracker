import { expect, it, beforeEach } from "vitest";
import {
	GOAL_VERSION_HEADER,
	DayResponse,
	SummaryResponse,
	InsightsFactsResponse,
	type GoalMutation,
	type Habit,
} from "@habits/contracts";
import {
	buildYearGrid,
	dayItems,
	heatmapProgress,
	heatmapState,
	heatmapSummary,
	overviewStats,
	insightPeriods,
	summarizeMergedYear,
	rescheduleIndex,
} from "@habits/core";
import { makeApi, createUser, resetDb, json } from "./helpers.ts";

const monday = "2026-12-14";
const tuesday = "2026-12-15";
const wednesday = "2026-12-16";
const id = () => crypto.randomUUID();
beforeEach(resetDb);

async function setup() {
	const api = makeApi(monday + "T15:00:00Z", {
		ALLOW_SIGNUP: "true",
		RECURRING_OVERDUE_FROM: "2026-12-01",
	});
	const user = await createUser(api, "reader@example.com");
	const headers = { ...user.auth(), [GOAL_VERSION_HEADER]: "1" };
	async function request(path: string, body?: object, method = "POST") {
		const response = await api.request(
			"/v1/" + path,
			body ? json(body, { method, headers }) : { headers }
		);
		expect(response.ok, path + " returned " + response.status).toBe(true);
		return response.json();
	}
	async function create(name: string) {
		const { habit } = (await request("habits", {
			name,
			start_date: monday,
			schedule: { type: "weekdays", days: [1, 4] },
		})) as { habit: Habit };
		return habit.id;
	}
	const habit_id = await create("Ler");
	const version = {
		id: id(),
		effective_date: monday,
		goal: { type: "quantity", unit: "páginas", target: 20000, step: 1000 },
	} as const;
	const push = (mutation: GoalMutation) =>
		request("sync/goals/push", { protocol: 1, goal_version: 1, mutation });
	await push({
		habit_id,
		mutation_id: id(),
		created_at: 1,
		type: "goal.set",
		version,
		expected_version_id: null,
	});
	const common = {
		habit_id,
		goal_version_id: version.id,
		origin_date: monday,
		date: monday,
	};
	async function add(amount: number, date = monday) {
		const mutation_id = id();
		await push({
			...common,
			mutation_id,
			type: "progress.add",
			created_at: 2,
			date,
			amount,
		});
		return mutation_id;
	}
	const day = async (date: string) =>
		dayItems(
			DayResponse.parse(
				await request("day?date=" + date + "&overdue_policy=recurring&merged=1")
			)
		);
	const summary = async () =>
		SummaryResponse.parse(await request("summary?year=2026&merged=1")).days;
	const advance = (date: string) => api.setNow(date + "T15:00:00Z");
	return { request, create, advance, common, add, push, day, summary };
}

it("keeps a four-of-five streak while the last page changes the perfect-day marker and undo restores it", async () => {
	const { request, create, day, add, summary, common, push } = await setup();
	for (let n = 1; n <= 4; n++) {
		const habit = await create("Rotina " + n);
		await request(
			"habits/" + habit + "/completions/" + monday,
			{ completed: true, id: id() },
			"PUT"
		);
	}
	async function check(completed: number, state: "perfect" | "partial") {
		const days = await summary();
		const current = await day(monday);
		expect(current.progress).toEqual({ completed, possible: 5 });
		expect(days).toContainEqual({ date: monday, ...heatmapProgress(current) });
		const grid = buildYearGrid({ year: 2026, today: monday, summary: days });
		const cell = grid.weeks
			.flatMap((w) => w.days)
			.find((d) => d.date === monday)!;
		expect(heatmapState(cell)).toBe(state);
		expect(heatmapSummary(grid)).toMatchObject({
			completed,
			possible: 5,
			percent: completed * 20,
		});
		expect(overviewStats({ year: 2026, today: monday, days })).toMatchObject({
			current_streak: 1,
			longest_streak: 1,
			week: { completed, possible: 5 },
		});
	}
	await add(19000);
	await check(4, "partial");
	const entry_id = await add(1000);
	await check(5, "perfect");
	await push({
		...common,
		entry_id,
		type: "progress.reverse",
		mutation_id: id(),
		created_at: 3,
	});
	await check(4, "partial");
});

it("keeps a recovery outside today's target and moves its single credit in the map and Insights after backfill", async () => {
	const { request, advance, day, add, summary, common, push } = await setup();
	await add(19000);
	advance(tuesday);
	await add(1000, tuesday);
	const recovery = await day(tuesday);
	expect(recovery.progress).toEqual({ completed: 0, possible: 0 });
	expect(recovery.recovered).toBe(1);
	expect(heatmapProgress(recovery)).toEqual({ completed: 1, possible: 1 });
	advance(wednesday);
	async function check(possible: number) {
		const days = await summary();
		const facts = InsightsFactsResponse.parse(await request("insights"));
		const insightDays = summarizeMergedYear(
			facts.habits,
			facts.completions,
			{
				year: 2026,
				today: tuesday,
				timeZone: "America/Sao_Paulo",
				reschedules: rescheduleIndex(facts.reschedules, facts.completions),
			},
			[]
		);
		expect(insightPeriods(insightDays, wednesday, 4).current).toEqual({
			completed: 1,
			possible,
			ratio: 1 / possible,
		});
		expect(days.filter((d) => d.completed)).toEqual([
			{ date: possible === 2 ? tuesday : monday, completed: 1, possible: 1 },
		]);
		expect(
			heatmapSummary(
				buildYearGrid({ year: 2026, today: wednesday, summary: days })
			)
		).toMatchObject({ completed: 1, possible });
	}
	await check(2);
	await push({
		...common,
		type: "progress.correct",
		expected_revision: 2,
		expected_total: 19000,
		total: 20000,
		created_at: 3,
		mutation_id: id(),
	});
	await check(1);
});
