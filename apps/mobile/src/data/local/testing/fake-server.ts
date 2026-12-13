// An in-memory sync server for engine tests: the same rules as the API
// (`applyMutation` from core, a per-user seq feed, idempotency by
// mutation_id), with hooks to fail requests the way a network does.
import type {
	CalendarDate,
	Completion,
	DesktopOrganization,
	Habit,
	HabitReschedule,
	Mutation,
	MutationResult,
	SyncPullResponse,
	UserSettings,
} from "@habits/contracts";
import {
	applyMutation,
	completionKey,
	syncState,
	todayIn,
	uuidV7,
} from "@habits/core";
import type { SyncTransport } from "../../sync/transport.ts";
import { TransportError, type TransportFailure } from "../../sync/transport.ts";

export const TIME_ZONE = "America/Sao_Paulo";

export interface FakeServer extends SyncTransport {
	state: ReturnType<typeof syncState>;
	settings: UserSettings;
	organization: DesktopOrganization;
	recurringOverdueFrom: CalendarDate | null;
	/** Simulates an API older than Phase 2/3 (omits organization_version, recurring_overdue_from, facts_seq). */
	legacyMode: boolean;
	/** Calls received, for assertions. */
	calls: { push: Mutation[][]; pull: (string | null)[]; organization: number };
	/** Fails the next request(s) of a kind with `failure`. */
	failNext(
		kind: "push" | "pull" | "settings" | "organization",
		failure: TransportFailure,
		times?: number
	): void;
	/** Applies the next push but loses its response (network drop). */
	dropNextPushResponse(): void;
	/** Next pull answers `reset: true`. */
	resetNextPull(): void;
	/** A write made by another device (REST or sync) at `now`. */
	write(mutation: Mutation): MutationResult;
	/** Resets all server records, organization, cursors, failures and call logs. */
	reset(): void;
	setNow(ms: number): void;
	skewMs: number | null;
}

export function createFakeServer(nowMs: number): FakeServer {
	let now = nowMs;
	let seq = 0;
	const seqOf = new Map<string, number>(); // "h:<id>" | "c:<id>" | "r:<id>"
	const processed = new Map<string, string>();
	const failures: Record<string, TransportFailure[]> = {
		push: [],
		pull: [],
		settings: [],
		organization: [],
	};
	let dropPush = false;
	let resetPull = false;
	const state = syncState([], []);
	const ids = () => uuidV7(now, crypto.getRandomValues(new Uint8Array(16)));

	const bump = (key: string) => seqOf.set(key, ++seq);

	function apply(mutation: Mutation): MutationResult {
		const stored = processed.get(mutation.mutation_id);
		if (stored) {
			return {
				mutation_id: mutation.mutation_id,
				status: "duplicate",
				canonical_id: stored,
			};
		}
		const before = new Map(state.completions);
		const habitsBefore = new Map(state.habits);
		const reschedulesBefore = new Map(state.reschedules);
		const liveHabitIds = new Set<string>();
		for (const habit of state.habits.values()) {
			if (habit.deleted_at === null) liveHabitIds.add(habit.id);
		}
		const outcome = applyMutation(state, mutation, {
			now,
			today: todayIn(TIME_ZONE, now),
			timeZone: TIME_ZONE,
			recurringOverdueFrom: server.recurringOverdueFrom ?? undefined,
			newId: ids,
			merges: server.organization.merges,
			liveHabitIds,
		});
		if (outcome.status === "rejected") {
			return {
				mutation_id: mutation.mutation_id,
				status: "rejected",
				error: outcome.error,
			};
		}
		for (const [id, habit] of state.habits) {
			if (habitsBefore.get(id) !== habit) bump(`h:${id}`);
		}
		for (const [key, completion] of state.completions) {
			if (before.get(key) !== completion) bump(`c:${completion.id}`);
		}
		for (const [id, row] of state.reschedules) {
			if (reschedulesBefore.get(id) !== row) bump(`r:${id}`);
		}
		processed.set(mutation.mutation_id, outcome.canonical_id);
		return {
			mutation_id: mutation.mutation_id,
			status: "applied",
			canonical_id: outcome.canonical_id,
		};
	}

	const take = (kind: string) => {
		const failure = failures[kind]!.shift();
		if (failure) throw new TransportError(failure);
	};

	const server: FakeServer = {
		state,
		settings: {
			timezone: TIME_ZONE,
			reminder_time: null,
			morning_digest_enabled: true,
			show_titles_in_notifications: true,
			created_at: 0,
			updated_at: 0,
		},
		organization: { version: 0, classifications: {}, merges: [] },
		recurringOverdueFrom: null,
		legacyMode: false,
		calls: { push: [], pull: [], organization: 0 },
		skewMs: 0,
		failNext(kind, failure, times = 1) {
			for (let i = 0; i < times; i++) failures[kind]!.push(failure);
		},
		dropNextPushResponse() {
			dropPush = true;
		},
		resetNextPull() {
			resetPull = true;
		},
		write: apply,
		reset() {
			seq = 0;
			seqOf.clear();
			processed.clear();
			failures.push = [];
			failures.pull = [];
			failures.settings = [];
			failures.organization = [];
			dropPush = false;
			resetPull = false;
			state.habits.clear();
			state.completions.clear();
			state.reschedules.clear();
			server.organization = { version: 0, classifications: {}, merges: [] };
			server.recurringOverdueFrom = null;
			server.legacyMode = false;
			server.calls.push = [];
			server.calls.pull = [];
			server.calls.organization = 0;
		},
		setNow(ms) {
			now = ms;
		},
		async push(mutations) {
			server.calls.push.push([...mutations]);
			take("push");
			const results = mutations.map(apply);
			if (dropPush) {
				dropPush = false;
				throw new TransportError({ kind: "offline" });
			}
			return results;
		},
		async pull(cursor, limit): Promise<SyncPullResponse> {
			server.calls.pull.push(cursor);
			take("pull");
			if (resetPull) {
				resetPull = false;
				return {
					cursor: "1.0",
					has_more: true,
					changes: { habits: [], completions: [], reschedules: [] },
					reset: true,
				};
			}
			const after = cursor ? Number(cursor.slice(2)) : 0;
			const records: {
				seq: number;
				habit?: Habit;
				completion?: Completion;
				reschedule?: HabitReschedule;
			}[] = [];
			for (const habit of state.habits.values()) {
				records.push({ seq: seqOf.get(`h:${habit.id}`)!, habit });
			}
			for (const completion of state.completions.values()) {
				records.push({ seq: seqOf.get(`c:${completion.id}`)!, completion });
			}
			for (const reschedule of state.reschedules.values()) {
				records.push({ seq: seqOf.get(`r:${reschedule.id}`)!, reschedule });
			}
			const newer = records
				.filter((record) => record.seq > after)
				.sort((a, b) => a.seq - b.seq);
			const page = newer.slice(0, limit);
			return {
				cursor: `1.${page.at(-1)?.seq ?? after}`,
				has_more: newer.length > limit,
				remaining: newer.length - page.length,
				changes: {
					habits: page.flatMap((r) => (r.habit ? [r.habit] : [])),
					completions: page.flatMap((r) =>
						r.completion ? [r.completion] : []
					),
					reschedules: page.flatMap((r) =>
						r.reschedule ? [r.reschedule] : []
					),
				},
				...(!server.legacyMode && {
					organization_version: server.organization.version,
					recurring_overdue_from: server.recurringOverdueFrom,
					facts_seq: seq,
				}),
			};
		},
		async getDesktopOrganization() {
			server.calls.organization += 1;
			take("organization");
			return structuredClone(server.organization);
		},
		async getSettings() {
			take("settings");
			return server.settings;
		},
		clockSkewMs: () => server.skewMs,
	};
	return server;
}

/** The server's live completion for a habit and date, if any. */
export function serverCompletion(
	server: FakeServer,
	habitId: string,
	date: string
): Completion | undefined {
	return server.state.completions.get(completionKey(habitId, date));
}
