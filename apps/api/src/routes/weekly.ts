import {
	SYNC_PROTOCOL_VERSION,
	SYNC_PULL_DEFAULT_LIMIT,
	SyncPullQuery,
	WEEKLY_VERSION,
	WEEKLY_VERSION_HEADER,
	WeeklyPushRequest,
	WeeklyPushResponse,
	WeeklyPullResponse,
	WeeklyRangeQuery,
	type WeeklyRoutine,
	type WeeklyMutation,
	type WeeklyProgressEntry,
} from "@habits/contracts";
import {
	applyWeeklyGoalEdit,
	applyWeeklyProgress,
	createWeeklyRoutine,
	updateWeeklyRoutine,
	weeklyRange,
} from "@habits/core";
import { createRoute } from "@hono/zod-openapi";
import type { Context } from "hono";
import { router, type AppEnv } from "../http/context.ts";
import {
	commonErrors,
	conflictError,
	errorBody,
	jsonBody,
	jsonResponse,
	notFoundError,
} from "../http/errors.ts";
import { userToday } from "../http/today.ts";
import {
	getWeeklyReceipt,
	getWeeklyRoutine,
	listWeeklyEntries,
	readWeeklyChanges,
	weeklyTouched,
	writeWeekly,
} from "../repos/weekly.ts";

const capability = {
	protocol: SYNC_PROTOCOL_VERSION,
	weekly_version: WEEKLY_VERSION,
} as const;
const push = createRoute({
	method: "post",
	path: "/sync/weekly/push",
	tags: ["sync"],
	summary: "Apply a weekly operation and store its receipt atomically",
	request: { body: jsonBody(WeeklyPushRequest) },
	responses: {
		200: jsonResponse(WeeklyPushResponse, "Accepted operation"),
		...commonErrors,
		...conflictError,
		...notFoundError,
	},
});
const pages = {
	200: jsonResponse(WeeklyPullResponse, "Weekly routines and ordered progress"),
	...commonErrors,
};
const pull = createRoute({
	method: "get",
	path: "/sync/weekly/pull",
	tags: ["sync"],
	summary: "Negotiate weekly support and pull changes",
	request: { query: SyncPullQuery },
	responses: pages,
});
const range = createRoute({
	method: "get",
	path: "/weekly",
	tags: ["sync"],
	summary: "Read all weeks overlapping the requested interval",
	request: { query: WeeklyRangeQuery },
	responses: pages,
});

function supported(c: Context<AppEnv>) {
	return c.req.header(WEEKLY_VERSION_HEADER) === String(WEEKLY_VERSION);
}
const unsupported = () =>
	errorBody("validation_error", "Weekly capability required");

function replay(
	previous: { mutation: WeeklyMutation; revision: number },
	mutation: WeeklyMutation
) {
	return JSON.stringify(previous.mutation) === JSON.stringify(mutation)
		? ({ status: "duplicate", revision: previous.revision } as const)
		: "id_conflict";
}

async function apply(
	c: Context<AppEnv>,
	mutation: WeeklyMutation,
	clock: Awaited<ReturnType<typeof userToday>>
) {
	const { db, userId } = c.var;
	const { today, now } = clock;
	const { habit_id: id, mutation_id } = mutation;
	const previous = await getWeeklyReceipt(db, userId, mutation_id);
	if (previous) return replay(previous, mutation);
	const current = await getWeeklyRoutine(db, userId, id);
	let routine: WeeklyRoutine;
	let entry: WeeklyProgressEntry | null = null;
	if (mutation.type === "weekly.create") {
		if (current) return "id_conflict";
		const created = createWeeklyRoutine(mutation, today, now);
		if (!created) return "invalid_routine";
		routine = created;
	} else {
		if (!current || current.deleted_at !== null) return "not_found";
		routine = { ...current };
		if (mutation.type === "weekly.update") {
			const next = updateWeeklyRoutine(current, mutation, today);
			if (!next)
				return current.revision === mutation.expected_revision
					? "invalid_routine"
					: "stale_routine";
			routine = next;
		} else if (mutation.type === "weekly.set") {
			const date = mutation.version.effective_date;
			const touched = await weeklyTouched(db, userId, id, date);
			const history = applyWeeklyGoalEdit(
				current,
				current.history,
				mutation,
				today,
				new Set(touched ? [date] : [])
			);
			if (!history) return "stale_goal";
			routine.history = history;
			if (
				routine.quick_step_version_id &&
				!history.some((v) => v.id === current.quick_step_version_id)
			) {
				routine.quick_step = null;
				delete routine.quick_step_version_id;
			}
		} else {
			const entries = await listWeeklyEntries(
				db,
				userId,
				id,
				mutation.week_start
			);
			const result = applyWeeklyProgress(
				{ habit: current, history: current.history, today },
				entries,
				mutation
			);
			if (result.status === "accepted") entry = result.entry;
			// Same-day marks from independent devices get separate receipts, one credit.
			else if (result.status === "duplicate") return "retry";
			else if (result.status !== "unchanged") return result.status;
		}
		routine.updated_at = now;
		routine.revision = current.revision + 1;
	}
	if (!(await writeWeekly(db, userId, { routine, mutation, entry })))
		return "retry";
	return { status: "applied", revision: routine.revision } as const;
}

async function read(
	c: Context<AppEnv>,
	{ cursor, limit = SYNC_PULL_DEFAULT_LIMIT }: SyncPullQuery,
	filter?: { from: string; to: string; end: string; habit_id?: string }
): Promise<WeeklyPullResponse> {
	const { db, userId } = c.var;
	// A range page is never a valid incremental sync checkpoint.
	const scope = filter
		? ["r1", filter.from, filter.to, filter.habit_id ?? "all"].join(".")
		: "w1";
	const match = cursor?.startsWith(scope + ".")
		? cursor.slice(scope.length + 1).match(/^(\d{1,16})\.(\d{1,16})$/)
		: null;
	const after = Number(match?.[1] ?? 0);
	const page = await readWeeklyChanges(
		db,
		userId,
		Number.isSafeInteger(after) ? after : 0,
		limit + 1,
		filter
	);
	const { seq, purged_seq } = page;
	const encode = (n: number) => [scope, n, purged_seq].join(".");
	const response: WeeklyPullResponse = {
		...capability,
		facts_seq: seq,
		...(filter ? { range: true as const } : {}),
		routines: [],
		entries: [],
		cursor: encode(seq),
		has_more: false,
	};
	if (
		cursor !== undefined &&
		(!match || after > seq || Number(match[2]) !== purged_seq)
	)
		return { ...response, reset: true, cursor: encode(0), has_more: true };
	const changes = [...page.routines, ...page.entries].sort(
		(a, b) => a.server_seq - b.server_seq
	);
	for (const item of changes.slice(0, limit)) {
		if ("routine" in item) response.routines.push(item.routine);
		else response.entries.push(item.entry);
	}
	if (changes.length > limit) {
		response.has_more = true;
		response.cursor = encode(changes[limit - 1]!.server_seq);
	}
	return response;
}

export const weeklyRoutes = router()
	.openapi(push, async (c) => {
		if (!supported(c)) return c.json(unsupported(), 422);
		const { mutation } = c.req.valid("json");
		const clock = await userToday(c);
		let result = await apply(c, mutation, clock);
		if (result === "retry") result = await apply(c, mutation, clock);
		// Another request with this ID may have committed between receipt lookup
		// and validation, e.g. a simultaneous retry of a create or metadata edit.
		if (typeof result === "string") {
			const receipt = await getWeeklyReceipt(
				c.var.db,
				c.var.userId,
				mutation.mutation_id
			);
			if (receipt) result = replay(receipt, mutation);
		}
		if (typeof result === "object")
			return c.json(
				{
					...capability,
					mutation_id: mutation.mutation_id,
					...result,
				} satisfies WeeklyPushResponse,
				200
			);
		if (result === "not_found")
			return c.json(errorBody("not_found", "Weekly routine not found"), 404);
		if (result === "date_locked")
			return c.json(
				errorBody("date_out_of_range", "Date outside edit window"),
				422
			);
		if (result === "invalid_routine")
			return c.json(
				errorBody("validation_error", "Invalid weekly routine"),
				422
			);
		return c.json(
			errorBody("conflict", "Weekly operation could not be applied", {
				reason: result,
			}),
			409
		);
	})
	.openapi(pull, async (c) => c.json(await read(c, c.req.valid("query")), 200))
	.openapi(range, async (c) => {
		if (!supported(c)) return c.json(unsupported(), 422);
		const query = c.req.valid("query");
		const weeks = weeklyRange(query.from, query.to);
		if (!weeks)
			return c.json(errorBody("validation_error", "Invalid weekly range"), 422);
		return c.json(
			await read(c, query, { ...weeks, habit_id: query.habit_id }),
			200
		);
	});
