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

/** Session-scoped publisher for the prototype. Discard late reads, including
 * logout without a DB wipe or a second refresh in the same account. */
export function createWidgetPublisher(
	store: Pick<LocalStore, "readWidget">,
	now: () => number,
	publish: (value: WidgetSnapshot | null) => void
) {
	let generation = 0;
	let account: string | null = null;
	return {
		clear() {
			generation++;
			account = null;
			publish(null);
		},
		async refresh(user: string) {
			const request = ++generation;
			if (account !== user) publish(null);
			account = user;
			let value: WidgetSnapshot | null;
			try {
				value = user ? await store.readWidget(user, now()) : null;
			} catch {
				value = null;
			}
			if (request !== generation) return;
			const at = now();
			publish(
				value && value.calculatedAt <= at && at < value.expiresAt ? value : null
			);
		},
	};
}
