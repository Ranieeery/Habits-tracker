import type { Habit, SummaryResponse } from "@habits/contracts";
import { beforeEach, expect, it } from "vitest";
import { createUser, json, makeApi, resetDb } from "./helpers.ts";

beforeEach(resetDb);

const tasksPath = "/v1/habits/archived-tasks";
const executionId = "0199c9a0-2222-7000-8000-000000000001";

async function setup() {
	const api = makeApi("2026-10-08T15:00:00Z", { ALLOW_SIGNUP: "true" });
	const owner = await createUser(api, "owner@example.com");
	const other = await createUser(api, "other@example.com");
	const request = (path: string, method = "GET", body?: unknown) =>
		api.request(
			path,
			json(body, {
				method,
				headers: { ...owner.auth(), "X-Habits-Schedule-Version": "3" },
			})
		);
	const response = await request("/v1/habits", "POST", {
		name: "Consulta",
		description: "Histórico",
		start_date: "2026-10-08",
		schedule: { type: "once", date: "2026-10-08" },
	});
	expect(response.status).toBe(201);
	const { habit } = (await response.json()) as { habit: Habit };
	const sourcePath = `/v1/habits/${habit.id}`;
	expect(
		(
			await request(`${sourcePath}/completions/2026-10-08`, "PUT", {
				completed: true,
			})
		).status
	).toBe(200);
	expect((await request(sourcePath, "PATCH", { archived: true })).status).toBe(
		200
	);
	api.setNow("2026-10-09T15:00:00Z");
	const { tasks } = (await (await request(tasksPath)).json()) as {
		tasks: { habit: Habit; version: number }[];
	};
	return {
		api,
		owner,
		other,
		request,
		habit,
		sourcePath,
		tasks,
		body: {
			id: executionId,
			source_id: habit.id,
			source_version: tasks[0]?.version,
			name: "Próxima consulta",
			description: "Descrição atualizada",
			schedule: { type: "deadline", due_date: "2026-10-09" },
		},
	};
}

it("resgata com idempotência concorrente e preserva todos os dias anteriores", async () => {
	const { api, habit, request, tasks, body } = await setup();
	expect(tasks.map(({ habit }) => habit.id)).toEqual([habit.id]);
	const historical = async () => {
		const summary = (await (
			await request("/v1/summary?year=2026")
		).json()) as SummaryResponse;
		return {
			days: summary.days.filter(({ date }) => date < "2026-10-09"),
			day: await (await request("/v1/day?date=2026-10-08")).json(),
		};
	};
	const before = await historical();
	const [first, retry] = await Promise.all([
		request(tasksPath, "POST", body),
		request(tasksPath, "POST", body),
	]);
	expect([first.status, retry.status].sort()).toEqual([200, 201]);
	expect(await first.json()).toEqual({ id: executionId });
	expect(await retry.json()).toEqual({ id: executionId });
	expect(await historical()).toEqual(before);
	const { habits, deadline_completions } = (await (
		await request("/v1/habits")
	).json()) as {
		habits: Habit[];
		deadline_completions: { habit_id: string }[];
	};
	expect(habits).toEqual([
		tasks[0]?.habit,
		expect.objectContaining({
			id: executionId,
			name: body.name,
			description: body.description,
			schedule: body.schedule,
			start_date: "2026-10-09",
			archived_at: null,
		}),
	]);
	expect(deadline_completions.map((item) => item.habit_id)).not.toContain(
		executionId
	);
	expect(
		(await request(tasksPath, "POST", { ...body, name: "Outro conteúdo" }))
			.status
	).toBe(409);
	const deliberate = { ...body, id: "0199c9a0-2222-7000-8000-000000000002" };
	expect((await request(tasksPath, "POST", deliberate)).status).toBe(201);
	api.setNow("2026-10-10T03:00:00Z");
	expect((await request(tasksPath, "POST", body)).status).toBe(200);
	expect(
		(
			await request(tasksPath, "POST", {
				...body,
				id: "0199c9a0-2222-7000-8000-000000000003",
			})
		).status
	).toBe(422);
});

it("isola contas e rejeita versões antigas e origens desarquivadas", async () => {
	const { api, other, request, sourcePath, body } = await setup();
	expect(
		await (await api.request(tasksPath, { headers: other.auth() })).json()
	).toEqual({ tasks: [] });
	expect(
		(
			await api.request(
				tasksPath,
				json(body, {
					method: "POST",
					headers: other.auth(),
				})
			)
		).status
	).toBe(404);
	expect(
		(await request(sourcePath, "PATCH", { name: "Alterada" })).status
	).toBe(200);
	expect((await request(tasksPath, "POST", body)).status).toBe(409);
	expect((await request(sourcePath, "PATCH", { archived: false })).status).toBe(
		200
	);
	expect((await request(tasksPath, "POST", body)).status).toBe(409);
	expect(await (await request(tasksPath)).json()).toEqual({ tasks: [] });
});

it("rechecks a manual category when reusing an archived source", async () => {
	const { request, habit, body } = await setup();
	const created = await request("/v1/habits", "POST", {
		name: "Antiga",
		start_date: "2026-10-09",
		schedule: { type: "weekdays", days: [5] },
	});
	const { habit: legacy } = (await created.json()) as { habit: Habit };
	expect(
		(await request("/v1/habits/" + legacy.id, "PATCH", { archived: true }))
			.status
	).toBe(200);
	expect(
		(
			await request("/v1/desktop-organization", "PUT", {
				version: 0,
				classifications: { [habit.id]: "routine", [legacy.id]: "task" },
			})
		).status
	).toBe(200);
	const { tasks } = (await (await request(tasksPath)).json()) as {
		tasks: { habit: Habit; version: number }[];
	};
	expect(tasks.map((t) => t.habit.id)).toEqual([legacy.id]);
	expect((await request(tasksPath, "POST", body)).status).toBe(409);
	expect(
		(
			await request(tasksPath, "POST", {
				...body,
				source_id: legacy.id,
				source_version: tasks[0]!.version,
			})
		).status
	).toBe(201);
});
