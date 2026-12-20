import type { WeeklyPullResponse } from "@habits/contracts";
import type { LocalStore } from "../local/store.ts";
import { classifyFailure, type SyncTransport } from "./transport.ts";

type WeeklyTransport = NonNullable<SyncTransport["weekly"]>;

async function checkUser(store: LocalStore, user: string) {
	if ((await store.getMeta("user_id")) !== user)
		throw new Error("Account changed");
}

async function pushWeekly(
	store: LocalStore,
	user: string,
	weekly: WeeklyTransport,
	changed: () => void
) {
	const blocked = new Set<string>();
	let sent = false;
	for (const { state, mutation } of await store.readWeeklyOutbox(user)) {
		if (state === "failed") blocked.add(mutation.habit_id);
		if (state !== "pending" || blocked.has(mutation.habit_id)) continue;
		await checkUser(store, user);
		sent = true;
		try {
			const receipt = await weekly.push(mutation);
			if (receipt.mutation_id !== mutation.mutation_id)
				throw new Error("Unexpected weekly receipt");
			await store.settleWeekly(
				user,
				mutation.mutation_id,
				null,
				receipt.revision
			);
		} catch (error) {
			const failure = classifyFailure(error);
			if (failure.kind !== "rejected") throw error;
			const { details, message } = failure.error;
			if (
				details &&
				typeof details === "object" &&
				"reason" in details &&
				details.reason === "retry"
			)
				throw error;
			// A rollback between negotiation and push must leave this operation pending.
			if (failure.status === 404 && message !== "Weekly routine not found") {
				await store.setWeeklyUnavailable(user);
				changed();
				throw error;
			}
			await store.settleWeekly(user, mutation.mutation_id, failure.error);
			blocked.add(mutation.habit_id);
		}
		changed();
	}
	return sent;
}

/** The weekly ledger is independent of daily facts. Publish complete pages
 * together so a partial pull cannot erase pending progress or its receipt. */
export async function syncWeekly(
	store: LocalStore,
	transport: SyncTransport,
	user: string,
	limit: number,
	changed: () => void
) {
	const weekly = transport.weekly;
	if (!weekly) return;
	const current = await store.getWeeklyCursor(user);
	const expected = current?.cursor ?? null;
	let cursor = expected;
	let first: WeeklyPullResponse;
	await checkUser(store, user);
	try {
		first = await weekly.pull(cursor, limit);
	} catch (error) {
		const failure = classifyFailure(error);
		if (failure.kind !== "rejected" || failure.status !== 404) throw error;
		await store.setWeeklyUnavailable(user);
		if (current) changed();
		if ((await store.readWeeklyOutbox(user)).length)
			throw new Error("Weekly API unavailable", { cause: error });
		return;
	}
	if (first.range) throw new Error("Unexpected weekly range");
	const sent = await pushWeekly(store, user, weekly, changed);
	const pages: WeeklyPullResponse[] = [];
	const seen = new Set<string>();
	let restarted = false;
	for (;;) {
		await checkUser(store, user);
		const page: WeeklyPullResponse =
			!sent && !pages.length ? first : await weekly.pull(cursor, limit);
		if (page.range) throw new Error("Unexpected weekly range");
		if (page.reset) {
			if (restarted) throw new Error("Repeated weekly reset");
			restarted = true;
			pages.length = 0;
			seen.clear();
		}
		pages.push(page);
		if (!page.has_more) break;
		if (seen.has(page.cursor) || page.cursor === cursor)
			throw new Error("Weekly cursor stalled");
		seen.add(page.cursor);
		cursor = page.cursor;
	}
	const available = await store.getMeta("weekly_version");
	await store.commitWeeklyPull(user, expected, pages);
	if ((await store.readWeeklyOutbox(user)).some((e) => e.state === "applied"))
		throw new Error("Weekly receipt not reflected");
	if (
		!current ||
		available !== "1" ||
		sent ||
		pages.some((p) => p.reset || p.routines.length || p.entries.length)
	)
		changed();
	return sent ? pages[pages.length - 1]!.facts_seq : undefined;
}
