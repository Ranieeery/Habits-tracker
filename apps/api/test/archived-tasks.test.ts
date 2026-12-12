import type {
	HabitListResponse,
	DayResponse,
	DesktopOrganization,
	Habit,
	SummaryResponse,
} from "@habits/contracts";
import { eq } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import { habits as habitsTable } from "../src/db/schema.ts";
import { createUser, db, json, makeApi, resetDb } from "./helpers.ts";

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

	// Reusing merges the source into the new task so both share one history and
	// the absorbed source can no longer be listed or reused separately.
	const org = (await (
		await request("/v1/desktop-organization")
	).json()) as DesktopOrganization;
	expect(org).toEqual({
		version: 1,
		classifications: {},
		merges: [
			{
				id: executionId,
				primaryId: executionId,
				sourceIds: [habit.id],
				effectiveDate: "2026-10-09",
				startDate: "2026-10-08",
			},
		],
	});
	expect(await (await request(tasksPath)).json()).toEqual({ tasks: [] });
	const mergedPastDay = (await (
		await request("/v1/day?date=2026-10-08&merged=1")
	).json()) as DayResponse;
	expect(mergedPastDay.completed_habit_ids).toEqual([executionId]);
	expect(mergedPastDay.possible_habits.map((h) => h.id)).toEqual([executionId]);
	expect(mergedPastDay.merged_history_ids).toEqual([executionId]);
	const mergedSummary = (await (
		await request("/v1/summary?year=2026&merged=1")
	).json()) as SummaryResponse;
	expect(mergedSummary.days.find((d) => d.date === "2026-10-08")).toEqual({
		date: "2026-10-08",
		possible: 1,
		completed: 1,
	});

	const deliberate = { ...body, id: "0199c9a0-2222-7000-8000-000000000002" };
	expect((await request(tasksPath, "POST", deliberate)).status).toBe(409);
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

it("chains repeated reuses into one merge and reverses cleanly", async () => {
	const { api, habit: first, request, tasks } = await setup();
	const secondId = "0199c9a0-2222-7000-8000-000000000021";
	const thirdId = "0199c9a0-2222-7000-8000-000000000022";
	expect(
		(
			await request(tasksPath, "POST", {
				id: secondId,
				source_id: first.id,
				source_version: tasks[0]!.version,
				name: "Arrumar mesa",
				description: "",
				schedule: { type: "once", date: "2026-10-09" },
			})
		).status
	).toBe(201);
	expect(
		(
			await request(`/v1/habits/${secondId}/completions/2026-10-09`, "PUT", {
				completed: true,
			})
		).status
	).toBe(200);

	api.setNow("2026-10-12T15:00:00Z");
	const nextListed = (await (await request(tasksPath)).json()) as {
		tasks: { habit: Habit; version: number }[];
	};
	expect(nextListed.tasks.map((t) => t.habit.id)).toEqual([secondId]);

	expect(
		(
			await request(tasksPath, "POST", {
				id: thirdId,
				source_id: secondId,
				source_version: nextListed.tasks[0]!.version,
				name: "Arrumar mesa",
				description: "",
				schedule: { type: "once", date: "2026-10-12" },
			})
		).status
	).toBe(201);

	const org = (await (
		await request("/v1/desktop-organization")
	).json()) as DesktopOrganization;
	expect(org).toEqual({
		version: 2,
		classifications: {},
		merges: [
			{
				id: secondId,
				primaryId: thirdId,
				sourceIds: [first.id, secondId],
				effectiveDate: "2026-10-12",
				startDate: "2026-10-08",
			},
		],
	});

	for (const date of ["2026-10-08", "2026-10-09"]) {
		const day = (await (
			await request(`/v1/day?date=${date}&merged=1`)
		).json()) as DayResponse;
		expect(day.completed_habit_ids).toEqual([thirdId]);
	}

	const undone = await request(
		`/v1/desktop-organization/merges/${secondId}?version=${org.version}`,
		"DELETE"
	);
	expect(undone.status).toBe(200);
	const afterUndo = (await undone.json()) as DesktopOrganization;
	expect(afterUndo.merges).toEqual([]);
	const restoredDay = (await (
		await request("/v1/day?date=2026-10-09&merged=1")
	).json()) as DayResponse;
	expect(restoredDay.completed_habit_ids).toEqual([secondId]);
});

it.each([
	{ type: "deadline", due_date: "2026-10-20" },
	{ type: "once", date: "2026-10-09" },
])(
	"requires a live completion to reschedule a $type task due today or later, preserving today",
	async (schedule) => {
		const api = makeApi("2026-10-09T15:00:00Z", { ALLOW_SIGNUP: "true" });
		const owner = await createUser(api, "deadline-today@example.com");
		const request = (path: string, method = "GET", body?: unknown) =>
			api.request(
				path,
				json(body, {
					method,
					headers: { ...owner.auth(), "X-Habits-Schedule-Version": "3" },
				})
			);
		const createRes = await request("/v1/habits", "POST", {
			name: "Relatório",
			start_date: "2026-10-09",
			schedule,
		});
		const { habit: task } = (await createRes.json()) as { habit: Habit };
		expect(
			(
				await request(`/v1/habits/${task.id}/completions/2026-10-09`, "PUT", {
					completed: true,
				})
			).status
		).toBe(200);

		const listed = (await (await request(tasksPath)).json()) as {
			tasks: { habit: Habit; version: number }[];
		};
		expect(listed.tasks.map((t) => t.habit.id)).toEqual([task.id]);

		const completionPath = `/v1/habits/${task.id}/completions/2026-10-09`;
		expect(
			(await request(completionPath, "PUT", { completed: false })).status
		).toBe(200);
		expect(await (await request(tasksPath)).json()).toEqual({ tasks: [] });
		const stale = await request(tasksPath, "POST", {
			id: "0199c9a0-2222-7000-8000-000000000033",
			source_id: task.id,
			source_version: listed.tasks[0]!.version,
			name: "Relatório",
			description: "",
			schedule: { type: "once", date: "2026-10-10" },
		});
		expect(stale.status).toBe(409);
		expect(
			(await request(completionPath, "PUT", { completed: true })).status
		).toBe(200);
		const sameDay = await request(tasksPath, "POST", {
			id: "0199c9a0-2222-7000-8000-000000000031",
			source_id: task.id,
			source_version: listed.tasks[0]!.version,
			name: "Relatório",
			description: "",
			schedule: { type: "once", date: "2026-10-09" },
		});
		expect(sameDay.status).toBe(422);
		expect(await sameDay.json()).toMatchObject({
			error: { code: "date_out_of_range" },
		});

		const nextWeekId = "0199c9a0-2222-7000-8000-000000000032";
		const nextWeek = await request(tasksPath, "POST", {
			id: nextWeekId,
			source_id: task.id,
			source_version: listed.tasks[0]!.version,
			name: "Relatório",
			description: "",
			schedule: { type: "deadline", due_date: "2026-10-15" },
		});
		expect(nextWeek.status).toBe(201);

		const org = (await (
			await request("/v1/desktop-organization")
		).json()) as DesktopOrganization;
		expect(org.merges).toEqual([
			{
				id: nextWeekId,
				primaryId: nextWeekId,
				sourceIds: [task.id],
				effectiveDate: "2026-10-10",
				startDate: "2026-10-09",
			},
		]);

		const todayMerged = (await (
			await request("/v1/day?date=2026-10-09&merged=1")
		).json()) as DayResponse;
		expect(todayMerged.completed_habit_ids).toEqual([nextWeekId]);
		expect(todayMerged.possible_habits.map((h) => h.id)).toEqual([nextWeekId]);
		const summaryMerged = (await (
			await request("/v1/summary?year=2026&merged=1")
		).json()) as SummaryResponse;
		expect(summaryMerged.days.find((d) => d.date === "2026-10-09")).toEqual({
			date: "2026-10-09",
			possible: 1,
			completed: 1,
		});
	}
);

it("isola contas e rejeita versões antigas e origens ativas desarquivadas", async () => {
	const { api, other, request } = await setup();
	const activeResponse = await request("/v1/habits", "POST", {
		name: "Tarefa futura",
		start_date: "2026-10-09",
		schedule: { type: "once", date: "2026-10-12" },
	});
	expect(activeResponse.status).toBe(201);
	const { habit: active } = (await activeResponse.json()) as { habit: Habit };
	const activePath = `/v1/habits/${active.id}`;
	expect((await request(activePath, "PATCH", { archived: true })).status).toBe(
		200
	);
	const listed = (await (await request(tasksPath)).json()) as {
		tasks: { habit: Habit; version: number }[];
	};
	const entry = listed.tasks.find((item) => item.habit.id === active.id);
	expect(entry).toBeDefined();
	const activeBody = {
		id: "0199c9a0-2222-7000-8000-000000000010",
		source_id: active.id,
		source_version: entry!.version,
		name: "Reaproveitada",
		description: "",
		schedule: { type: "once", date: "2026-10-15" },
	};
	expect(
		await (await api.request(tasksPath, { headers: other.auth() })).json()
	).toEqual({ tasks: [] });
	expect(
		(
			await api.request(
				tasksPath,
				json(activeBody, {
					method: "POST",
					headers: other.auth(),
				})
			)
		).status
	).toBe(404);
	expect(
		(await request(activePath, "PATCH", { name: "Alterada" })).status
	).toBe(200);
	expect((await request(tasksPath, "POST", activeBody)).status).toBe(409);
	expect((await request(activePath, "PATCH", { archived: false })).status).toBe(
		200
	);
	expect((await request(tasksPath, "POST", activeBody)).status).toBe(409);
	const afterUnarchive = (await (await request(tasksPath)).json()) as {
		tasks: { habit: Habit; version: number }[];
	};
	expect(afterUnarchive.tasks.map((item) => item.habit.id)).not.toContain(
		active.id
	);
});

it("lists and reuses past single-date and settled deadline tasks while rejecting open tasks", async () => {
	const api = makeApi("2026-10-08T15:00:00Z", { ALLOW_SIGNUP: "true" });
	const owner = await createUser(api, "past-owner@example.com");
	const request = (path: string, method = "GET", body?: unknown) =>
		api.request(
			path,
			json(body, {
				method,
				headers: { ...owner.auth(), "X-Habits-Schedule-Version": "3" },
			})
		);
	const create = async (body: unknown) => {
		const res = await request("/v1/habits", "POST", body);
		expect(res.status, await res.clone().text()).toBe(201);
		return ((await res.json()) as { habit: Habit }).habit;
	};

	const archivedOld = await create({
		name: "Arquivada antiga",
		start_date: "2026-10-08",
		schedule: { type: "once", date: "2026-10-08" },
	});
	expect(
		(await request(`/v1/habits/${archivedOld.id}`, "PATCH", { archived: true }))
			.status
	).toBe(200);

	const pastOnce = await create({
		name: "Passada pontual",
		start_date: "2026-10-08",
		schedule: { type: "once", date: "2026-10-10" },
	});
	const doneDeadline = await create({
		name: "Prazo concluído",
		start_date: "2026-10-08",
		schedule: { type: "deadline", due_date: "2026-10-20" },
	});
	const expiredDeadline = await create({
		name: "Prazo expirado",
		start_date: "2026-10-08",
		schedule: { type: "deadline", due_date: "2026-10-09" },
	});
	const openDeadline = await create({
		name: "Prazo aberto",
		start_date: "2026-10-08",
		schedule: { type: "deadline", due_date: "2026-10-15" },
	});
	const futureOnce = await create({
		name: "Pontual futura",
		start_date: "2026-10-08",
		schedule: { type: "once", date: "2026-10-26" },
	});

	api.setNow("2026-10-12T15:00:00Z");
	expect(
		(
			await request(`/v1/habits/${pastOnce.id}/completions/2026-10-10`, "PUT", {
				completed: true,
			})
		).status
	).toBe(200);
	expect(
		(
			await request(
				`/v1/habits/${doneDeadline.id}/completions/2026-10-12`,
				"PUT",
				{ completed: true }
			)
		).status
	).toBe(200);

	// On 2026-10-26: pastOnce (2026-10-10 < 26), doneDeadline (completed 10-12 <= 26),
	// expiredDeadline (2026-10-09 < 2026-10-11 = today - 15) and archivedOld are reusable.
	// openDeadline (2026-10-15 >= 2026-10-11, uncompleted) and futureOnce (2026-10-26 >= 26) are not.
	api.setNow("2026-10-26T15:00:00Z");
	const { tasks } = (await (await request(tasksPath)).json()) as {
		tasks: { habit: Habit; version: number }[];
	};
	expect(tasks.map((item) => item.habit.id)).toEqual([
		doneDeadline.id,
		pastOnce.id,
		expiredDeadline.id,
		archivedOld.id,
	]);

	const pastEntry = tasks.find((item) => item.habit.id === pastOnce.id)!;
	const reusePast = await request(tasksPath, "POST", {
		id: "0199c9a0-2222-7000-8000-000000000011",
		source_id: pastOnce.id,
		source_version: pastEntry.version,
		name: "Nova passada pontual",
		description: "",
		schedule: { type: "once", date: "2026-10-27" },
	});
	expect(reusePast.status).toBe(201);

	const { habits } = (await (await request("/v1/habits")).json()) as {
		habits: Habit[];
	};
	expect(
		habits.find((item) => item.id === pastOnce.id)?.archived_at
	).toBeNull();
	const dayBefore = (await (
		await request("/v1/day?date=2026-10-10")
	).json()) as DayResponse;
	expect(dayBefore.completed_habit_ids).toContain(pastOnce.id);

	const versionOf = async (id: string) => {
		const [row] = await db
			.select({ seq: habitsTable.server_seq })
			.from(habitsTable)
			.where(eq(habitsTable.id, id));
		return row!.seq;
	};

	expect(
		(
			await request(tasksPath, "POST", {
				id: "0199c9a0-2222-7000-8000-000000000012",
				source_id: openDeadline.id,
				source_version: await versionOf(openDeadline.id),
				name: "Não deve aceitar",
				description: "",
				schedule: { type: "once", date: "2026-10-27" },
			})
		).status
	).toBe(409);
	expect(
		(
			await request(tasksPath, "POST", {
				id: "0199c9a0-2222-7000-8000-000000000013",
				source_id: futureOnce.id,
				source_version: await versionOf(futureOnce.id),
				name: "Não deve aceitar",
				description: "",
				schedule: { type: "once", date: "2026-10-27" },
			})
		).status
	).toBe(409);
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

it("returns single-date completions only for live tasks owned by this user", async () => {
	const { api, other, habit, request, sourcePath } = await setup();
	const list = async () =>
		(await (await request("/v1/habits")).json()) as HabitListResponse;
	expect((await list()).once_completions).toEqual([
		{ habit_id: habit.id, date: "2026-10-08" },
	]);
	const otherList = (await (
		await api.request("/v1/habits", {
			headers: { ...other.auth(), "X-Habits-Schedule-Version": "3" },
		})
	).json()) as HabitListResponse;
	expect(otherList.once_completions).toBeUndefined();
	expect((await request(sourcePath, "DELETE")).status).toBe(200);
	expect((await list()).once_completions).toBeUndefined();
});
