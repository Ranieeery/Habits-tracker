import { ApiClientError, unwrap, type ApiClient } from "@habits/api-client";
import {
	GOAL_VERSION,
	GOAL_VERSION_HEADER,
	WEEKLY_VERSION,
	WEEKLY_VERSION_HEADER,
	InsightRangeResponse,
	type InsightFacts,
} from "@habits/contracts";
import type { DateWindow } from "@habits/core";
import { queryOptions } from "@tanstack/react-query";
import { queryKeys } from "./queries.ts";

interface ReportContext {
	userId: string;
	today: string;
	timeZone: string;
}
type Snapshot = Pick<
	InsightRangeResponse,
	"facts_seq" | "organization_version" | "facts"
>;
const byId = (row: { id: string }) => row.id;
const byMutation = (row: { mutation: { mutation_id: string } }) =>
	row.mutation.mutation_id;

/** De-duplicate boundary facts without changing ledger order. */
function assemble(pages: InsightFacts[]): InsightFacts {
	function unique<T>(
		read: (page: InsightFacts) => T[],
		key: (row: T) => string
	) {
		const rows = new Map<string, T>();
		for (const page of pages)
			for (const row of read(page)) rows.set(key(row), row);
		return [...rows.values()];
	}
	return {
		habits: unique((p) => p.habits, byId),
		completions: unique(
			(p) => p.completions,
			(c) => c.habit_id + "|" + c.date
		),
		reschedules: unique((p) => p.reschedules, byId),
		merges: unique((p) => p.merges, byId),
		goalStates: unique(
			(p) => p.goalStates,
			(s) => s.habit_id
		),
		goalEntries: unique((p) => p.goalEntries, byMutation),
		weeklyRoutines: unique((p) => p.weeklyRoutines, byId),
		weeklyEntries: unique((p) => p.weeklyEntries, byMutation),
		recurringOverdueFrom: pages[0]?.recurringOverdueFrom,
	};
}

class StaleSnapshot extends Error {}

/** A transport failure can leave the last complete snapshot usable. An
 * account, clock, contract or revision mismatch cannot. */
export function isReportInterruption(error: unknown) {
	return (
		error instanceof TypeError ||
		(error instanceof ApiClientError && error.status >= 500)
	);
}

async function readSnapshot(
	api: ApiClient,
	{ from, to }: DateWindow,
	context: ReportContext,
	signal?: AbortSignal
): Promise<Snapshot> {
	const seen = new Set<string>();
	const pages: InsightFacts[] = [];
	let first: InsightRangeResponse | undefined;
	let cursor: string | undefined;
	for (;;) {
		signal?.throwIfAborted();
		const page: InsightRangeResponse = InsightRangeResponse.parse(
			await unwrap(
				api.v1.insights.range.$get(
					{ query: { from, to, ...(cursor ? { cursor } : {}) } },
					{
						init: { signal },
						headers: {
							[GOAL_VERSION_HEADER]: String(GOAL_VERSION),
							[WEEKLY_VERSION_HEADER]: String(WEEKLY_VERSION),
						},
					}
				)
			)
		);
		signal?.throwIfAborted();
		if (
			page.user_id !== context.userId ||
			page.today !== context.today ||
			page.timezone !== context.timeZone
		)
			throw new Error("Insight context changed");
		if (page.from !== from || page.to !== to)
			throw new Error("Unexpected insight interval");
		first ??= page;
		if (
			first.facts_seq !== page.facts_seq ||
			first.organization_version !== page.organization_version ||
			first.facts.recurringOverdueFrom !== page.facts.recurringOverdueFrom
		)
			throw new StaleSnapshot("Insight data changed");
		pages.push(page.facts);
		if (!page.has_more)
			return {
				facts_seq: page.facts_seq,
				organization_version: page.organization_version,
				facts: assemble(pages),
			};
		if (!page.cursor || seen.has(page.cursor))
			throw new Error("Insight cursor stalled");
		cursor = page.cursor;
		seen.add(cursor);
	}
}

/** A concurrent edit invalidates both windows. A detail view may still show
 * the complete current period when transport fails on the reference. */
export async function readInsightReport(
	api: ApiClient,
	context: ReportContext,
	current: DateWindow,
	previous?: DateWindow,
	signal?: AbortSignal,
	allowCurrentOnly = false
) {
	for (let attempt = 0; ; attempt++) {
		try {
			const a = await readSnapshot(api, current, context, signal);
			let b: Snapshot | null = null;
			if (previous) {
				try {
					b = await readSnapshot(api, previous, context, signal);
				} catch (error) {
					signal?.throwIfAborted();
					if (!allowCurrentOnly || !isReportInterruption(error)) throw error;
					return { current: a.facts, previous: null };
				}
			}
			if (
				b &&
				(a.facts_seq !== b.facts_seq ||
					a.organization_version !== b.organization_version ||
					a.facts.recurringOverdueFrom !== b.facts.recurringOverdueFrom)
			)
				throw new StaleSnapshot("Insight periods out of sync");
			return { current: a.facts, previous: b?.facts ?? null };
		} catch (error) {
			if (error instanceof ApiClientError && error.status === 404) return null;
			if (
				attempt ||
				!(
					error instanceof StaleSnapshot ||
					(error instanceof ApiClientError && error.status === 409)
				)
			)
				throw error;
		}
	}
}

/** Raw facts are independent of the local selection. Apply it in core. */
export function insightReportQuery(
	api: ApiClient,
	userId: string,
	timeZone: string,
	today: string,
	current: DateWindow,
	previous?: DateWindow,
	allowCurrentOnly = false
) {
	return queryOptions({
		queryKey: [
			...queryKeys.summaries,
			"insight-range",
			userId,
			timeZone,
			today,
			current,
			previous ?? null,
			allowCurrentOnly,
		],
		queryFn: ({ signal }) =>
			readInsightReport(
				api,
				{ userId, today, timeZone },
				current,
				previous,
				signal,
				allowCurrentOnly
			),
		retry: false,
	});
}
