import {
	WeeklyMutation,
	type WeeklyRoutine,
	type WeeklyProgressEntry,
} from "@habits/contracts";
import {
	applyWeeklyGoalEdit,
	applyWeeklyProgress,
	createWeeklyRoutine,
	updateWeeklyRoutine,
	todayIn,
	weeklyRange,
	weeklyVersionAt,
	sortHabits,
} from "@habits/core";
import { DataError } from "../errors.ts";
import type { LocalStore } from "./store.ts";
import type { WeeklyOutboxEntry } from "./weekly-outbox.ts";

interface Snapshot {
	routines: WeeklyRoutine[];
	entries: WeeklyProgressEntry[];
}

function replay(
	view: Map<string, WeeklyRoutine>,
	entries: WeeklyProgressEntry[],
	m: WeeklyMutation,
	today: string,
	now: number
) {
	const current = view.get(m.habit_id);
	if (m.type === "weekly.create") {
		if (current) return false;
		const created = createWeeklyRoutine(m, today, now);
		if (!created) return false;
		view.set(created.id, created);
		return true;
	}
	if (!current || current.deleted_at !== null) return false;
	const rows = entries.filter((e) => e.mutation.habit_id === current.id);
	let next = current;
	if (m.type === "weekly.update") {
		const result = updateWeeklyRoutine(current, m, today);
		if (!result) return false;
		next = result;
	} else if (m.type === "weekly.set") {
		const touched = new Set(rows.map((e) => e.mutation.week_start));
		const history = applyWeeklyGoalEdit(
			current,
			current.history,
			m,
			today,
			touched
		);
		if (!history) return false;
		next = { ...current, history };
		if (
			current.quick_step_version_id &&
			!history.some((v) => v.id === current.quick_step_version_id)
		) {
			next.quick_step = null;
			delete next.quick_step_version_id;
		}
	} else {
		const result = applyWeeklyProgress(
			{ habit: current, history: current.history, today },
			rows.filter((e) => e.mutation.week_start === m.week_start),
			m
		);
		if (result.status === "duplicate") return true;
		if (result.status === "accepted") entries.push(result.entry);
		else if (result.status !== "unchanged") return false;
	}
	// Even unchanged marks get receipts and advance the routine revision.
	view.set(current.id, {
		...next,
		revision: current.revision + 1,
		updated_at: now,
	});
	return true;
}

/** Project only the valid prefix per routine. Keep offline proposals on the
 * original calendar day even after the local week rolls over. */
export function projectWeekly(
	snapshot: Snapshot,
	pending: WeeklyOutboxEntry[],
	timezone: string,
	now: number,
	candidate?: WeeklyMutation
) {
	const view = new Map(snapshot.routines.map((r) => [r.id, r]));
	const entries = [...snapshot.entries];
	const blocked = new Set<string>();
	for (const item of pending) {
		const m = item.mutation;
		if (blocked.has(m.habit_id)) continue;
		const confirmed = snapshot.routines.find((r) => r.id === m.habit_id);
		if (
			item.state === "applied" &&
			item.revision !== null &&
			confirmed &&
			confirmed.revision >= item.revision
		)
			continue;
		if (
			item.state === "failed" ||
			!replay(view, entries, m, todayIn(timezone, m.created_at), m.created_at)
		)
			blocked.add(m.habit_id);
	}
	if (candidate) {
		if (blocked.has(candidate.habit_id))
			throw new DataError(
				"conflict",
				"Resolva a alteração anterior em Sincronização."
			);
		if (!replay(view, entries, candidate, todayIn(timezone, now), now))
			throw new DataError(
				"conflict",
				"A meta semanal ou o progresso mudou. Confira os dados."
			);
	}
	return {
		routines: sortHabits([...view.values()]),
		entries,
		blocked: [...blocked],
	};
}

export async function localWeekly(
	store: LocalStore,
	user: string,
	from: string,
	to: string,
	now: number,
	habitId?: string,
	candidate?: WeeklyMutation
) {
	if (!user || (await store.getMeta("user_id")) !== user)
		throw new DataError("invalid", "Conta indisponível.");
	const range = weeklyRange(from, to);
	if (!range || (candidate && habitId && candidate.habit_id !== habitId))
		throw new DataError("invalid", "Rotina ou período inválido.");
	const input = candidate && WeeklyMutation.parse(candidate);
	const cursor = await store.getWeeklyCursor(user);
	const readPending = async () =>
		(await store.readWeeklyOutbox(user)).filter(
			(row) => !habitId || row.mutation.habit_id === habitId
		);
	let pending = await readPending();
	const settings = await store.getSettings();
	const snapshot = await store.readWeeklyRange(user, from, to, habitId);
	const supported =
		!!cursor &&
		!cursor.has_more &&
		!!snapshot &&
		!!settings &&
		(await store.getMeta("weekly_version")) === "1";
	if (input && !supported)
		throw new DataError(
			"invalid",
			"Sincronize as metas semanais antes de registrar."
		);
	if (!snapshot || !settings || !cursor || cursor.has_more) {
		if ((await store.getMeta("user_id")) !== user)
			throw new DataError("invalid", "Conta indisponível.");
		return {
			user,
			supported: false,
			pending,
			routines: [] as WeeklyRoutine[],
			entries: [] as WeeklyProgressEntry[],
			blocked: [] as string[],
		};
	}
	// A queued edit in a different week can affect the revision of a later edit.
	// Read each extra week once without making a year-long query for distant dates.
	const extra = new Set<string>();
	const ids = new Set<string>();
	const ops = pending.map((row) => row.mutation);
	if (input) ops.push(input);
	for (const m of ops) {
		ids.add(m.habit_id);
		const date =
			"week_start" in m
				? m.week_start
				: m.type === "weekly.set"
					? m.version.effective_date
					: null;
		if (date && (date < range.from || date > range.to)) extra.add(date);
	}
	for (const id of ids) {
		if (snapshot.routines.some((r) => r.id === id)) continue;
		const routine = await store.readWeeklyRoutine(user, id);
		if (routine) snapshot.routines.push(routine);
	}
	for (const date of extra) {
		const rows = await store.readWeeklyRange(user, date, date, habitId);
		if (!rows) throw new DataError("conflict", "Sincronização em andamento.");
		snapshot.entries.push(...rows.entries);
	}
	if (
		(await store.getMeta("user_id")) !== user ||
		(await store.getWeeklyCursor(user))?.cursor !== cursor.cursor
	)
		throw new DataError("conflict", "Os dados mudaram. Tente novamente.");
	const view = projectWeekly(snapshot, pending, settings.timezone, now, input);
	if (input) {
		const routine = view.routines.find((r) => r.id === input.habit_id);
		const goal =
			"version" in input
				? input.version.goal
				: routine &&
					weeklyVersionAt(
						routine.history,
						"week_start" in input
							? input.week_start
							: todayIn(settings.timezone, now)
					)?.goal;
		await store.enqueueWeekly(user, input, goal, routine?.name, cursor.cursor);
		pending = await readPending();
		if ((await store.getMeta("user_id")) !== user)
			throw new DataError("invalid", "Conta indisponível.");
	}
	const routines = view.routines.filter(
		(r) =>
			r.deleted_at === null &&
			r.start_date <= range.end &&
			(!r.lifecycle.end_date || r.lifecycle.end_date >= range.from)
	);
	const visible = new Set(routines.map((r) => r.id));
	const entries = view.entries.filter(
		({ mutation: m }) =>
			visible.has(m.habit_id) &&
			m.week_start >= range.from &&
			m.week_start <= range.to
	);
	return { user, supported, pending, routines, entries, blocked: view.blocked };
}
