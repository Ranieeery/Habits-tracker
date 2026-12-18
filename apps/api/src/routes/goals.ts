import {
	GOAL_VERSION,
	GOAL_VERSION_HEADER,
	GoalPullResponse,
	GoalPushRequest,
	GoalPushResponse,
	SYNC_PROTOCOL_VERSION,
	SYNC_PULL_DEFAULT_LIMIT,
	SyncPullQuery,
	type Completion,
	type GoalMutation,
} from "@habits/contracts";
import {
	applyGoalEdit,
	applyGoalProgress,
	goalVersionAt,
	goalProgress,
	moveTo,
	rescheduleIndex,
	writeWindow,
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
import { uuidV7 } from "../lib/ids.ts";
import {
	getGoalMutation,
	getGoalSeq,
	getGoalState,
	listGoalEntries,
	listTouchedGoalOrigins,
	readGoalChanges,
	writeGoal,
} from "../repos/goals.ts";
import { loadSyncRecords } from "../repos/sync.ts";

const capability = {
	protocol: SYNC_PROTOCOL_VERSION,
	goal_version: GOAL_VERSION,
} as const;
const push = createRoute({
	method: "post",
	path: "/sync/goals/push",
	tags: ["sync"],
	summary:
		"Commit one version or progress operation and its completion atomically",
	request: { body: jsonBody(GoalPushRequest) },
	responses: {
		200: jsonResponse(GoalPushResponse, "Accepted operation"),
		...commonErrors,
		...notFoundError,
		...conflictError,
	},
});
const pull = createRoute({
	method: "get",
	path: "/sync/goals/pull",
	tags: ["sync"],
	summary: "Read goal changes and negotiate quantitative tracking support",
	request: { query: SyncPullQuery },
	responses: {
		200: jsonResponse(GoalPullResponse, "Incremental goal changes"),
		...commonErrors,
	},
});

async function apply(
	c: Context<AppEnv>,
	mutation: GoalMutation,
	clock: Awaited<ReturnType<typeof userToday>>
) {
	const { db, userId } = c.var;
	const { now, today, timeZone } = clock;
	const { habit_id: id, mutation_id } = mutation;
	// The account sequence covers schedule changes, postponements and binary
	// writes too. Take it before reading any inputs to the domain rules.
	const expectedSeq = await getGoalSeq(db, userId);
	const previous = await getGoalMutation(db, userId, mutation_id);
	if (previous)
		return JSON.stringify(previous) === JSON.stringify(mutation)
			? "duplicate"
			: "id_conflict";
	const window = writeWindow(today);
	if (mutation.type !== "goal.set" && mutation.origin_date < window.from)
		window.from = mutation.origin_date;
	const [state, records] = await Promise.all([
		getGoalState(db, userId, id),
		loadSyncRecords(db, userId, [id], window),
	]);
	const habit = records.habits[0];
	if (!habit || habit.deleted_at !== null) return "not_found";
	const { completions, reschedules } = records;
	const options = {
		timeZone,
		reschedules: rescheduleIndex(reschedules, completions),
		recurringOverdueFrom: c.var.config.recurringOverdueFrom ?? undefined,
	};
	const base = { expectedSeq, revision: state.revision };
	if (mutation.type === "goal.set") {
		const touched = new Set(
			await listTouchedGoalOrigins(db, userId, id, today)
		);
		if ((await getGoalSeq(db, userId)) !== expectedSeq) return "retry";
		for (const row of [...completions, ...(habit.exceptions ?? [])])
			touched.add(
				moveTo(habit, row.date, options.reschedules)?.original ?? row.date
			);
		const history = applyGoalEdit(
			habit,
			state.history,
			mutation,
			today,
			touched,
			options
		);
		if (!history) return "stale_goal";
		return (await writeGoal(db, userId, {
			...base,
			history,
			change: mutation,
			completions: [],
		}))
			? "applied"
			: "retry";
	}
	const version = goalVersionAt(state.history, mutation.origin_date);
	if (
		!version ||
		version.id !== mutation.goal_version_id ||
		version.goal.type === "binary"
	)
		return "invalid_goal";
	const entries = await listGoalEntries(db, userId, id, mutation.origin_date);
	if ((await getGoalSeq(db, userId)) !== expectedSeq) return "retry";
	const before = goalProgress(version.goal, entries);
	if (!before) return "invalid_balance";
	const others = completions.filter((r) => r.date !== before.completedOn);
	const result = applyGoalProgress(
		{
			habit,
			history: state.history,
			today,
			options: {
				...options,
				reschedules: rescheduleIndex(reschedules, others),
			},
			otherCompletions: new Set(
				others.filter((r) => r.deleted_at === null).map((r) => r.date)
			),
		},
		entries,
		mutation
	);
	if (result.status !== "accepted") return result.status;
	const changed: Completion[] = [];
	const next = result.progress.completedOn;
	if (before.completedOn !== next) {
		if (before.completedOn) {
			const old = completions.find(
				(row) => row.date === before.completedOn && row.deleted_at === null
			);
			if (!old) return "missing_completion";
			changed.push({ ...old, updated_at: now, deleted_at: now });
		}
		if (next) {
			const existing = completions.find((row) => row.date === next);
			if (existing && existing.deleted_at === null)
				return "completion_conflict";
			changed.push({
				id: existing?.id ?? uuidV7(now),
				habit_id: id,
				date: next,
				created_at: existing?.created_at ?? now,
				updated_at: now,
				completed_at: now,
				deleted_at: null,
			});
		}
	}
	return (await writeGoal(db, userId, {
		...base,
		history: state.history,
		change: result.entry,
		completions: changed,
	}))
		? "applied"
		: "retry";
}

export const goalRoutes = router()
	.openapi(push, async (c) => {
		const { mutation } = c.req.valid("json");
		if (c.req.header(GOAL_VERSION_HEADER) !== String(GOAL_VERSION))
			return c.json(
				errorBody("validation_error", "Goal capability required"),
				422
			);
		const clock = await userToday(c);
		// One bounded retry recomputes additions. A correction must still match
		// its original revision and balance, never silently rebase it.
		let status = await apply(c, mutation, clock);
		if (status === "retry") status = await apply(c, mutation, clock);
		if (status === "applied" || status === "duplicate")
			return c.json(
				{
					...capability,
					mutation_id: mutation.mutation_id,
					status,
				} satisfies GoalPushResponse,
				200
			);
		if (status === "not_found")
			return c.json(errorBody("not_found", "Habit not found"), 404);
		if (status === "date_locked")
			return c.json(
				errorBody("date_out_of_range", "Date outside edit window"),
				422
			);
		return c.json(
			errorBody("conflict", "Goal operation could not be applied", {
				reason: status,
			}),
			409
		);
	})
	.openapi(pull, async (c) => {
		const { db, userId } = c.var;
		const { cursor, limit = SYNC_PULL_DEFAULT_LIMIT } = c.req.valid("query");
		const match = cursor?.match(/^g1\.(\d{1,16})\.(\d{1,16})$/);
		const after = match ? Number(match[1]) : 0;
		const page = await readGoalChanges(
			db,
			userId,
			Number.isSafeInteger(after) ? after : 0,
			limit + 1
		);
		const { seq, purged_seq } = page;
		const encode = (n: number) => `g1.${n}.${purged_seq}`;
		const response: GoalPullResponse = {
			...capability,
			facts_seq: seq,
			states: [],
			entries: [],
			cursor: encode(seq),
			has_more: false,
		};
		// Carry the purge watermark through a full pull, including pages of live
		// records older than that watermark. A newer purge invalidates stale pages.
		if (
			cursor !== undefined &&
			(!match || after > seq || Number(match[2]) !== purged_seq)
		) {
			return c.json(
				{ ...response, reset: true, cursor: encode(0), has_more: true },
				200
			);
		}
		const changes = [
			...page.states.map(({ server_seq, ...state }) => ({ server_seq, state })),
			...page.entries,
		].sort((a, b) => a.server_seq - b.server_seq);
		for (const row of changes.slice(0, limit)) {
			if ("state" in row) response.states.push(row.state);
			else response.entries.push(row.entry);
		}
		if (changes.length > limit) {
			response.has_more = true;
			response.cursor = encode(changes[limit - 1]!.server_seq);
		}
		return c.json(response, 200);
	});
