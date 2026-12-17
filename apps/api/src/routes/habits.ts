import {
	ArchivedTasksResponse,
	CreateHabitRequest,
	ExceptionChange,
	HabitListResponse,
	isSupportedSchedule,
	HabitParams,
	HabitResponse,
	ReuseArchivedTaskRequest,
	ReuseArchivedTaskResponse,
	UpdateHabitRequest,
} from "@habits/contracts";
import {
	BACKFILL_DAYS,
	checkHabitDates,
	earliestStartDate,
	habitDatesError,
	isValidLifecycle,
	keyAfterLast,
	isWithinWriteWindow,
	writeWindow,
	newHabit,
} from "@habits/core";
import { hiddenGoals, readsGoals } from "../http/goal-access.ts";
import { goalAccess } from "../repos/goal-access.ts";
import { createRoute } from "@hono/zod-openapi";
import { router } from "../http/context.ts";
import {
	commonErrors,
	conflictError,
	dateErrors,
	errorBody,
	errorResponse,
	jsonBody,
	jsonResponse,
	notFoundError,
} from "../http/errors.ts";
import {
	clientScheduleVersion,
	isReadableBy,
} from "../http/schedule-version.ts";
import { userToday } from "../http/today.ts";
import {
	archivedTaskReuse,
	listArchivedTasks,
	planTaskReuseMerge,
	reuseArchivedTask,
} from "../repos/archived-tasks.ts";
import { setException } from "../repos/exceptions.ts";
import { listTaskFirsts } from "../repos/completions.ts";
import { uuidV7 } from "../lib/ids.ts";
import {
	deleteHabit,
	insertHabit,
	listHabits,
	restoreHabit,
	updateHabit,
} from "../repos/habits.ts";

const tags = ["habits"];

const archivedTasksRoute = createRoute({
	method: "get",
	path: "/habits/archived-tasks",
	tags,
	summary: "List the account's past and archived tasks eligible for reuse",
	responses: {
		200: jsonResponse(
			ArchivedTasksResponse,
			"Past and archived tasks with their versions"
		),
		...commonErrors,
	},
});

const reuseArchivedTaskRoute = createRoute({
	method: "post",
	path: "/habits/archived-tasks",
	tags,
	summary:
		"Schedule a new occurrence from a past or archived task and merge its history",
	request: { body: jsonBody(ReuseArchivedTaskRequest) },
	responses: {
		200: jsonResponse(ReuseArchivedTaskResponse, "Previously created"),
		201: jsonResponse(ReuseArchivedTaskResponse, "Created"),
		...commonErrors,
		...dateErrors,
		...notFoundError,
		409: errorResponse(
			"The source changed or the execution id is already in use"
		),
	},
});

const listRoute = createRoute({
	method: "get",
	path: "/habits",
	tags,
	summary: "List the user's habits (archived included, deleted excluded)",
	description:
		"Habits whose schedule type is newer than the client's X-Habits-Schedule-Version (1 when absent) are left out.",
	responses: {
		200: jsonResponse(HabitListResponse, "Habits"),
		...commonErrors,
	},
});

const createHabitRoute = createRoute({
	method: "post",
	path: "/habits",
	tags,
	summary: "Create a habit (idempotent by client-generated id)",
	description: `For weekday schedules, start_date may not be more than BACKFILL_DAYS (${BACKFILL_DAYS}) before the user's today; other schedules start today or later, and a single date may not be in the past.`,
	request: { body: jsonBody(CreateHabitRequest) },
	responses: {
		200: jsonResponse(HabitResponse, "Already created with this id"),
		201: jsonResponse(HabitResponse, "Created"),
		...commonErrors,
		...dateErrors,
		...conflictError,
	},
});

const updateRoute = createRoute({
	method: "patch",
	path: "/habits/{habit_id}",
	tags,
	summary: "Edit a habit, its schedule, lifecycle or archive status",
	description:
		"Schedule edits take effect on the account's local day by default. Use schedule_edit to supply an explicit date and the previous schedule snapshot. A new single-date schedule may not be in the past nor before the habit's start_date.",
	request: { params: HabitParams, body: jsonBody(UpdateHabitRequest) },
	responses: {
		200: jsonResponse(HabitResponse, "Updated"),
		409: errorResponse("The habit changed. Refresh and retry."),
		...commonErrors,
		...dateErrors,
		...notFoundError,
	},
});

const exceptionRoute = createRoute({
	method: "post",
	path: "/habits/{habit_id}/exceptions",
	tags,
	summary:
		"Excuse a scheduled occurrence, record a missed day or undo the decision",
	request: { params: HabitParams, body: jsonBody(ExceptionChange) },
	responses: {
		200: jsonResponse(HabitResponse, "Updated"),
		...commonErrors,
		...notFoundError,
		409: errorResponse("Occurrence unavailable or changed"),
		...dateErrors,
	},
});

const deleteRoute = createRoute({
	method: "delete",
	path: "/habits/{habit_id}",
	tags,
	summary: "Delete an archived habit (tombstone, undone by restore)",
	description:
		"Only archived habits can be deleted (409 otherwise). The habit leaves every day, past ones included; its completions are kept, so a restore brings its history back. Idempotent: deleting a deleted habit returns it unchanged. Purged after 90 days.",
	request: { params: HabitParams },
	responses: {
		200: jsonResponse(HabitResponse, "Deleted"),
		...commonErrors,
		...notFoundError,
		409: errorResponse("The habit is not archived (`conflict`)"),
	},
});

const restoreRoute = createRoute({
	method: "post",
	path: "/habits/{habit_id}/restore",
	tags,
	summary: "Restore a deleted habit (it stays archived)",
	description: "Restoring a habit that is not deleted returns it unchanged.",
	request: { params: HabitParams },
	responses: {
		200: jsonResponse(HabitResponse, "Restored"),
		...commonErrors,
		...notFoundError,
	},
});

export const habitRoutes = router()
	.openapi(archivedTasksRoute, async (c) => {
		const { today, timeZone } = await userToday(c);
		return c.json(
			{
				tasks: await listArchivedTasks(c.var.db, c.var.userId, today, timeZone),
			},
			200
		);
	})
	.openapi(reuseArchivedTaskRoute, async (c) => {
		const body = c.req.valid("json");
		const { db, userId } = c.var;
		const { id, source_id, source_version } = body;
		const hash = await crypto.subtle.digest(
			"SHA-256",
			new TextEncoder().encode(JSON.stringify(body))
		);
		const fingerprint = Array.from(new Uint8Array(hash), (byte) =>
			byte.toString(16).padStart(2, "0")
		).join("");
		const conflict = () =>
			c.json(
				errorBody("conflict", "The request or archived task changed"),
				409
			);
		const prior = await archivedTaskReuse(db, userId, id);
		if (prior)
			return prior.fingerprint === fingerprint
				? c.json({ id }, 200)
				: conflict();

		const { now, today } = await userToday(c);
		const problem = checkHabitDates(
			{ schedule: body.schedule, start_date: today },
			today,
			{ today }
		);
		if (problem)
			return c.json({ error: habitDatesError(problem, today, today) }, 422);
		const plan = await planTaskReuseMerge(
			db,
			userId,
			source_id,
			id,
			body.schedule,
			today
		);
		if (plan.kind === "not_found")
			return c.json(errorBody("not_found", "Archived task not found"), 404);
		if (plan.kind === "conflict") return conflict();
		if (plan.kind === "completed_today") {
			return c.json(
				errorBody(
					"date_out_of_range",
					"Esta tarefa já foi concluída hoje. Escolha uma data a partir de amanhã."
				),
				422
			);
		}
		const sort_key = keyAfterLast(await listHabits(db, userId));
		const habit = newHabit(
			{ ...body, start_date: plan.startDateForNewHabit, sort_key },
			now
		);
		const { receipt, created, sourceExists } = await reuseArchivedTask(
			db,
			userId,
			habit,
			source_id,
			source_version,
			fingerprint,
			today,
			plan.orgVersion,
			plan.nextMerges
		);
		if (receipt) {
			if (receipt.fingerprint !== fingerprint) return conflict();
			return created ? c.json({ id }, 201) : c.json({ id }, 200);
		}
		if (!sourceExists)
			return c.json(errorBody("not_found", "Archived task not found"), 404);
		return conflict();
	})
	.openapi(listRoute, async (c) => {
		const hidden = await hiddenGoals(c);
		const version = clientScheduleVersion(c);
		const habits = (await listHabits(c.var.db, c.var.userId)).filter(
			(habit) => !hidden.has(habit.id) && isReadableBy(habit, version)
		);
		// Restrict completion facts to tasks this client's schedule version can see.
		const once = new Set<string>();
		const deadlines = new Set<string>();
		for (const habit of habits) {
			if (!isSupportedSchedule(habit.schedule)) continue;
			if (habit.schedule.type === "once") once.add(habit.id);
			if (habit.schedule.type === "deadline") deadlines.add(habit.id);
		}
		const firsts =
			once.size || deadlines.size
				? await listTaskFirsts(c.var.db, c.var.userId)
				: [];
		return c.json(
			{
				habits,
				schedule_history_supported: true as const,
				...(deadlines.size > 0 && {
					deadline_completions: firsts.filter((item) =>
						deadlines.has(item.habit_id)
					),
				}),
				...(once.size > 0 && {
					once_completions: firsts.filter((item) => once.has(item.habit_id)),
				}),
			},
			200
		);
	})
	.openapi(createHabitRoute, async (c) => {
		const body = c.req.valid("json");
		const { now, today } = await userToday(c);
		const earliest = earliestStartDate(body.schedule, today);
		const problem = checkHabitDates(body, earliest, { today });
		if (problem) {
			return c.json({ error: habitDatesError(problem, earliest, today) }, 422);
		}
		// Without a key (clients older than 2.4.0, or the web) it goes last.
		const sort_key =
			body.sort_key ?? keyAfterLast(await listHabits(c.var.db, c.var.userId));
		const habit = newHabit(
			{ ...body, id: body.id ?? uuidV7(now), sort_key },
			now
		);
		if (!isValidLifecycle(habit)) {
			return c.json(
				errorBody("validation_error", "Invalid routine lifecycle"),
				422
			);
		}
		const result = await insertHabit(c.var.db, c.var.userId, habit);
		if (!result) {
			return c.json(errorBody("conflict", "Habit id already in use"), 409);
		}
		return result.created
			? c.json({ habit: result.habit }, 201)
			: c.json({ habit: result.habit }, 200);
	})
	.openapi(updateRoute, async (c) => {
		const { habit_id } = c.req.valid("param");
		const { histories, seq } = await goalAccess(
			c.var.db,
			c.var.userId,
			habit_id
		);
		if (!readsGoals(c) && histories.has(habit_id))
			return c.json(errorBody("not_found", "Habit not found"), 404);
		const changes = c.req.valid("json");
		if (changes.schedule || changes.schedule_edit) {
			if (histories.has(habit_id))
				return c.json(
					errorBody(
						"conflict",
						"Schedule changes require a goal history review"
					),
					409
				);
		}
		const { schedule } = changes;
		const { now, today } =
			schedule || changes.schedule_edit
				? await userToday(c)
				: { now: c.var.now(), today: undefined };
		const result = await updateHabit(
			c.var.db,
			c.var.userId,
			habit_id,
			changes,
			now,
			today,
			seq,
			(current) => {
				if (!schedule || today === undefined) return null;
				const earliest = earliestStartDate(schedule, today);
				const problem = checkHabitDates(
					{ schedule, start_date: current.start_date },
					earliest,
					{ checkStart: false, today, previous: current.schedule }
				);
				return problem ? habitDatesError(problem, earliest, today) : null;
			}
		);
		if (!result) return c.json(errorBody("not_found", "Habit not found"), 404);
		if ("error" in result) {
			return result.error.code === "conflict"
				? c.json({ error: result.error }, 409)
				: c.json({ error: result.error }, 422);
		}
		return c.json({ habit: result }, 200);
	})
	.openapi(exceptionRoute, async (c) => {
		const { habit_id } = c.req.valid("param");
		if ((await hiddenGoals(c, habit_id)).has(habit_id))
			return c.json(errorBody("not_found", "Habit not found"), 404);
		const change = c.req.valid("json");
		const context = await userToday(c);
		if (
			!isWithinWriteWindow(change.date, context.today) ||
			change.date > context.today
		)
			return c.json(
				errorBody(
					"date_out_of_range",
					"Exception date is outside the editable window",
					{ ...writeWindow(context.today), to: context.today }
				),
				422
			);
		const result = await setException(
			c.var.db,
			c.var.userId,
			habit_id,
			change,
			context
		);
		if (!result) return c.json(errorBody("not_found", "Habit not found"), 404);
		if (result === "conflict")
			return c.json(
				errorBody("conflict", "Occurrence unavailable or changed"),
				409
			);
		return c.json({ habit: result }, 200);
	})
	.openapi(deleteRoute, async (c) => {
		const { habit_id } = c.req.valid("param");
		if ((await hiddenGoals(c, habit_id)).has(habit_id))
			return c.json(errorBody("not_found", "Habit not found"), 404);
		const result = await deleteHabit(
			c.var.db,
			c.var.userId,
			habit_id,
			c.var.now()
		);
		if (!result) return c.json(errorBody("not_found", "Habit not found"), 404);
		if ("error" in result) return c.json({ error: result.error }, 409);
		return c.json({ habit: result }, 200);
	})
	.openapi(restoreRoute, async (c) => {
		const { habit_id } = c.req.valid("param");
		if ((await hiddenGoals(c, habit_id)).has(habit_id))
			return c.json(errorBody("not_found", "Habit not found"), 404);
		const habit = await restoreHabit(
			c.var.db,
			c.var.userId,
			habit_id,
			c.var.now()
		);
		if (!habit) return c.json(errorBody("not_found", "Habit not found"), 404);
		return c.json({ habit }, 200);
	});
