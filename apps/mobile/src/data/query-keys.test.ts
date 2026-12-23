import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { expect, it } from "vitest";
import { at, date, setup, user } from "./local/testing/projection.ts";
import { localGoals, readDayGoals } from "./local/goal-projection.ts";
import {
	invalidateCompletionData,
	invalidateHabitData,
	queryKeys,
} from "./query-keys.ts";

function delayedSnapshot<T>(
	queryKey: readonly unknown[],
	read: () => Promise<T>
) {
	const client = new QueryClient({
		defaultOptions: {
			queries: { networkMode: "always", staleTime: 30000, retry: false },
		},
	});
	const started = Promise.withResolvers<void>(),
		release = Promise.withResolvers<void>();
	let first = true;
	const options = {
		queryKey,
		queryFn: async () => {
			const snapshot = await read();
			if (first) {
				first = false;
				started.resolve();
				await release.promise;
			}
			return snapshot;
		},
	};
	return {
		client,
		options,
		started: started.promise,
		release: release.resolve,
	};
}

async function fixture() {
	const db = await setup();
	const habit = await db.repo.createHabit({
		name: "Teste",
		description: "",
		start_date: date,
		schedule: { type: "weekdays", days: [6] },
	});
	return { ...db, id: habit.id };
}

it.each([false, true])(
	"reads the committed day when an initial SQLite snapshot overlaps a toggle from completed=%s",
	async (initial) => {
		const { repo, id } = await fixture();
		if (initial) await repo.setCompletion(id, date, true);
		const { client, options, started, release } = delayedSnapshot(
			queryKeys.day(date),
			() => repo.getDay(date)
		);
		const obs = new QueryObserver(client, options);
		const stop = obs.subscribe(() => {});
		try {
			await started;
			await repo.setCompletion(id, date, !initial);
			const refresh = invalidateCompletionData(client);
			release();
			await refresh;
			const local = await repo.getDay(date);
			expect(local.completed_habit_ids).toEqual(initial ? [] : [id]);
			expect(obs.getCurrentResult().data?.completed_habit_ids).toEqual(
				local.completed_habit_ids
			);
		} finally {
			release();
			stop();
			client.clear();
		}
	}
);

it("does not reuse a pending inactive Hoje prefetch after pull-to-refresh", async () => {
	const { repo, id } = await fixture();
	const { client, options, started, release } = delayedSnapshot(
		queryKeys.day(date),
		() => repo.getDay(date)
	);
	const prefetch = client.prefetchQuery(options);
	try {
		await started;
		await repo.setCompletion(id, date, true);
		const refresh = invalidateHabitData(client, "all");
		release();
		await Promise.all([prefetch, refresh]);
		expect(await client.fetchQuery(options)).toMatchObject({
			completed_habit_ids: [id],
		});
	} finally {
		release();
		client.clear();
	}
});

it("refreshes the observed goal balance after reversing progress during the initial read", async () => {
	const { store, newId, id } = await fixture();
	const version = {
		id: newId(),
		effective_date: date,
		goal: { type: "duration", target: 60, step: 15 },
	} as const;
	await localGoals(store, user, id, at, newId, {
		type: "goal.set",
		habit_id: id,
		created_at: at,
		mutation_id: newId(),
		version,
		expected_version_id: null,
	});
	const entry = newId();
	const fields = {
		habit_id: id,
		origin_date: date,
		date,
		goal_version_id: version.id,
		created_at: at,
	};
	await localGoals(store, user, id, at, newId, {
		...fields,
		type: "progress.add",
		amount: 60,
		mutation_id: entry,
	});
	const occurrences = [{ id, origin: date }];
	const read = () => readDayGoals(store, date, occurrences, () => at, newId);
	expect((await read())[id]?.progress.total).toBe(60);
	const { client, options, started, release } = delayedSnapshot(
		[...queryKeys.goals, "day", date, occurrences],
		read
	);
	const obs = new QueryObserver(client, options);
	const stop = obs.subscribe(() => {});
	try {
		await started;
		await localGoals(store, user, id, at, newId, {
			...fields,
			type: "progress.reverse",
			entry_id: entry,
			mutation_id: newId(),
		});
		const refresh = invalidateHabitData(client);
		release();
		await refresh;
		expect(obs.getCurrentResult().data?.[id]?.progress.total).toBe(0);
	} finally {
		release();
		stop();
		client.clear();
	}
});
