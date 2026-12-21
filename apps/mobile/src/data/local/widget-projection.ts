import { UserSettings } from "@habits/contracts";
import {
	todayIn,
	widgetExpiry,
	widgetSummary,
	type WidgetSummary,
} from "@habits/core";
import { createLocalRepository } from "./local-repository.ts";
import type { LocalStore } from "./store.ts";
import { localWeekly } from "./weekly-projection.ts";

/** The complete allowlist for a launcher cache. Never serialize the source view. */
export type WidgetSnapshot = WidgetSummary & {
	date: string;
	calculatedAt: number;
	expiresAt: number;
	pendingSync: boolean;
};

function forbidden(): never {
	throw new Error("Widget projections must stay local and read-only");
}

/** Called inside one consistent SQLite read, with a frozen clock. */
export async function projectWidget(
	store: LocalStore,
	user: string,
	at: number,
	organizationSeq: number
): Promise<WidgetSnapshot | null> {
	if (
		(await store.getMeta("initial_sync_done")) !== "1" ||
		!(await store.getMeta("cursor")) ||
		(await store.getMeta("org_synced")) !== "1"
	)
		return null;
	const settings = UserSettings.safeParse(await store.getSettings());
	if (!settings.success) return null;
	const goals = await store.getGoalCursor(user);
	const weekly = await store.getWeeklyCursor(user);
	if (
		!goals ||
		goals.has_more ||
		!weekly ||
		weekly.has_more ||
		goals.facts_seq !== organizationSeq ||
		weekly.facts_seq !== organizationSeq
	)
		return null;
	const zone = settings.data.timezone;
	const date = todayIn(zone, at);
	const repository = createLocalRepository({
		store,
		remoteSettings: { getSettings: forbidden, updateSettings: forbidden },
		now: () => at,
		newId: forbidden,
		onWrite: forbidden,
	});
	const day = await repository.getDay(date);
	const weeks = await localWeekly(store, user, date, date, at);
	if (!weeks.supported) return null;
	const counts = await store.counts();
	return {
		...widgetSummary(day, weeks.routines, weeks.entries, weeks.blocked),
		date,
		calculatedAt: at,
		expiresAt: widgetExpiry(zone, at),
		pendingSync: counts.pending > 0 || counts.failed > 0,
	};
}

/** Optional on APKs predating the provider. A ticket belongs to one read
 * across both the foreground and headless JS runtimes in the Android process. */
export interface WidgetBridge {
	begin(): string;
	publish(ticket: string, payload: string): void;
	clear(): void;
}

export function createWidgetPublisher(
	store: Pick<LocalStore, "readWidget">,
	now: () => number,
	bridge: WidgetBridge | null
) {
	let account: string | null = null;
	let generation = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;

	function cancel() {
		generation++;
		if (timer !== undefined) clearTimeout(timer);
		timer = undefined;
	}
	function clear() {
		cancel();
		account = null;
		try {
			bridge?.clear();
		} catch {
			// An unavailable launcher must never prevent local sign-out.
		}
	}

	// Reserve before any async work. A logout in another JS context invalidates
	// this ticket even if the same account signs in again before the read ends.
	function reserve() {
		let ticket = "";
		try {
			ticket = bridge?.begin() ?? "";
		} catch {
			return null;
		}
		if (!ticket) return null;
		const request = generation;
		return async (user: string | null) => {
			if (request !== generation) return;
			let value: WidgetSnapshot | null = null;
			if (user) {
				try {
					value = await store.readWidget(user, now());
				} catch {
					// Never render an incomplete database as zero pending.
				}
			}
			if (request !== generation) return;
			const at = now();
			try {
				bridge?.publish(
					ticket,
					value && value.calculatedAt <= at && at < value.expiresAt
						? JSON.stringify(value)
						: ""
				);
			} catch {
				// A widget failure must not fail the write or the background task.
			}
		};
	}
	function flush() {
		cancel();
		if (account) return reserve()?.(account);
	}
	function schedule() {
		if (!account || !bridge) return;
		cancel();
		timer = setTimeout(() => {
			void flush();
		}, 150);
	}
	function start(user: string) {
		if (!user) {
			clear();
			return;
		}
		if (account && account !== user) clear();
		account = user;
		schedule();
	}
	return { start, clear, schedule, flush, reserve };
}
