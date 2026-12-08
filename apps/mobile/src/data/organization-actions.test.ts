import type {
	ConfirmDesktopTaskMergeRequest,
	DesktopOrganization,
	DesktopTaskMergePreview,
	Mutation,
	ReuseArchivedTaskRequest,
} from "@habits/contracts";
import { uuidV7 } from "@habits/core";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { DataError } from "./errors.ts";
import { createLocalStore } from "./local/store.ts";
import { createFakeServer } from "./local/testing/fake-server.ts";
import { openNodeDatabase } from "./local/testing/node-sql.ts";
import {
	confirmTaskMergeAction,
	daySyncStatesFromOutbox,
	type OnlineOrgDeps,
	previewTaskMergeAction,
	reuseArchivedTaskAction,
	undoTaskMergeAction,
	updateClassificationAction,
} from "./organization-actions.ts";
import { queryKeys } from "./query-keys.ts";
import { createSyncEngine, type Timers } from "./sync/engine.ts";

const NOW = Date.parse("2026-10-09T15:00:00Z");
const TODAY = "2026-10-09";
const PRIMARY = "00000000-0000-7000-8000-000000000001";
const SOURCE = "00000000-0000-7000-8000-000000000002";
const OTHER = "00000000-0000-7000-8000-000000000003";
const MERGE_ID = "00000000-0000-7000-8000-000000000099";

const timers: Timers = {
	setTimeout: () => ({}),
	clearTimeout: () => {},
};

let seq = 0;
function nextId() {
	const bytes = new Uint8Array(16);
	new DataView(bytes.buffer).setUint32(12, ++seq);
	return uuidV7(NOW, bytes);
}

function makePreview(version = 0): DesktopTaskMergePreview {
	return {
		primaryId: PRIMARY,
		sourceIds: [SOURCE],
		effectiveDate: TODAY,
		startDate: "2026-10-01",
		version,
		syncVersion: 1,
		historicalCompletedDates: [],
		historicalAddedDates: [],
		impact: {
			fromYear: 2026,
			throughYear: 2026,
			before: { possible: 1, completed: 0 },
			after: { possible: 1, completed: 0 },
		},
	};
}

async function setup() {
	const server = createFakeServer(NOW);
	const store = createLocalStore(async () => openNodeDatabase());
	await store.ensureUser("user-1");
	const engine = createSyncEngine({
		store,
		transport: server,
		now: () => NOW,
		random: () => 0.5,
		timers,
		owner: "device-1",
		onUnauthorized: () => {},
		onDataChanged: () => {},
	});
	engine.start();
	const queryClient = new QueryClient();
	const remote: OnlineOrgDeps["remote"] = {
		getDesktopOrganization: () => server.getDesktopOrganization(),
		updateDesktopOrganization: async ({ version, classifications }) => {
			if (server.organization.version !== version) {
				throw new DataError("conflict", "Version mismatch", {
					code: "conflict",
				});
			}
			server.organization = {
				...server.organization,
				version: version + 1,
				classifications,
			};
			return structuredClone(server.organization);
		},
		previewTaskMerge: async () => makePreview(server.organization.version),
		confirmTaskMerge: async (req) => {
			if (server.organization.version !== req.version) {
				throw new DataError("conflict", "Version mismatch", {
					code: "conflict",
				});
			}
			server.organization = {
				...server.organization,
				version: req.version + 1,
				merges: [
					...server.organization.merges,
					{
						id: req.id,
						primaryId: req.primaryId,
						sourceIds: req.sourceIds,
						effectiveDate: req.effectiveDate,
						startDate: req.startDate,
					},
				],
			};
			return structuredClone(server.organization);
		},
		undoTaskMerge: async (mergeId, version) => {
			if (server.organization.version !== version) {
				throw new DataError("conflict", "Version mismatch", {
					code: "conflict",
				});
			}
			const next = server.organization.merges.filter((m) => m.id !== mergeId);
			if (next.length === server.organization.merges.length) {
				throw new DataError("not_found", "Not found", { code: "not_found" });
			}
			server.organization = {
				...server.organization,
				version: version + 1,
				merges: next,
			};
			return structuredClone(server.organization);
		},
		reuseArchivedTask: async (body) => {
			server.write({
				mutation_id: nextId(),
				created_at: NOW,
				type: "habit.create",
				id: body.id,
				name: body.name,
				description: body.description,
				schedule: body.schedule,
				start_date: TODAY,
			});
			return { id: body.id };
		},
	};
	return { server, store, engine, queryClient, remote };
}

describe("daySyncStatesFromOutbox", () => {
	const completion = (
		habitId: string,
		date: string,
		completed = true
	): Mutation => ({
		mutation_id: nextId(),
		created_at: NOW,
		type: "completion.set",
		id: nextId(),
		habit_id: habitId,
		date,
		completed,
	});

	it("maps pending and failed completion mutations for the given date", () => {
		const entries = [
			{
				seq: 1,
				mutation: completion(PRIMARY, TODAY),
				state: "pending" as const,
				attempts: 0,
				lastError: null,
				createdAt: NOW,
			},
			{
				seq: 2,
				mutation: completion(SOURCE, TODAY),
				state: "failed" as const,
				attempts: 1,
				lastError: { code: "conflict", message: "Merged" },
				createdAt: NOW,
			},
			{
				seq: 3,
				mutation: completion(OTHER, TODAY),
				state: "applied" as const,
				attempts: 1,
				lastError: null,
				createdAt: NOW,
			},
			{
				seq: 4,
				mutation: completion(OTHER, "2026-10-08"),
				state: "pending" as const,
				attempts: 0,
				lastError: null,
				createdAt: NOW,
			},
		];
		expect(daySyncStatesFromOutbox(entries, TODAY)).toEqual({
			[PRIMARY]: "pending",
			[SOURCE]: "failed",
		});
	});
});

describe("updateClassificationAction", () => {
	it("persists updated organization and recovers from lost response or 409", async () => {
		const { server, store, queryClient, remote } = await setup();
		const updated = await updateClassificationAction(
			{ remote, local: store, queryClient },
			{ habitId: PRIMARY, classification: "task" }
		);
		expect(updated.version).toBe(1);
		expect(await store.getDesktopOrganization()).toEqual(updated);
		expect(
			queryClient.getQueryData<DesktopOrganization>(queryKeys.organization)
		).toEqual(updated);

		// Lost response: server writes v2, client sees offline error, refetches and converges.
		const realUpdate = remote.updateDesktopOrganization;
		remote.updateDesktopOrganization = async (body) => {
			await realUpdate(body);
			throw new DataError("offline", "Dropped");
		};
		const recovered = await updateClassificationAction(
			{ remote, local: store, queryClient },
			{ habitId: SOURCE, classification: "routine" }
		);
		expect(recovered.version).toBe(2);
		expect(recovered.classifications[SOURCE]).toBe("routine");
		expect((await store.getDesktopOrganization()).version).toBe(2);

		// Genuine 409 conflict: server bumped to v3 elsewhere, client refreshes SQLite and throws conflict.
		remote.updateDesktopOrganization = realUpdate;
		server.organization = {
			version: 3,
			classifications: { [OTHER]: "task" },
			merges: [],
		};
		await expect(
			updateClassificationAction(
				{ remote, local: store, queryClient },
				{ habitId: PRIMARY, classification: null }
			)
		).rejects.toMatchObject({ kind: "conflict" });
		expect((await store.getDesktopOrganization()).version).toBe(3);
	});
});

describe("previewTaskMergeAction", () => {
	const createHabitMutation = (id: string, name: string): Mutation => ({
		mutation_id: nextId(),
		created_at: NOW,
		type: "habit.create",
		id,
		name,
		schedule: { type: "once", date: TODAY },
		start_date: TODAY,
	});

	it("blocks on failed participant mutations and syncs pending participant mutations first", async () => {
		const { server, store, engine, queryClient, remote } = await setup();
		server.write(createHabitMutation(PRIMARY, "Principal"));
		server.write(createHabitMutation(SOURCE, "Origem"));
		await engine.sync("launch");

		// Unrelated failed mutation on OTHER does not block PRIMARY + SOURCE.
		const otherMutation = createHabitMutation(OTHER, "Outro");
		await store.enqueue(otherMutation, NOW);
		await store.failEntries([
			{
				mutationId: otherMutation.mutation_id,
				error: { code: "validation_error", message: "Bad" },
			},
		]);

		// Pending completion on PRIMARY triggers sync("manual") before preview.
		await store.enqueue(
			{
				mutation_id: nextId(),
				created_at: NOW,
				type: "completion.set",
				id: nextId(),
				habit_id: PRIMARY,
				date: TODAY,
				completed: true,
			},
			NOW
		);
		let previewCalls = 0;
		const origPreview = remote.previewTaskMerge;
		remote.previewTaskMerge = async (sel) => {
			previewCalls += 1;
			expect(await store.counts()).toMatchObject({ pending: 0 });
			return origPreview(sel);
		};
		const preview = await previewTaskMergeAction(
			{ remote, local: store, sync: engine, queryClient },
			{ primaryId: PRIMARY, sourceIds: [SOURCE] }
		);
		expect(previewCalls).toBe(1);
		expect(preview.primaryId).toBe(PRIMARY);

		// Failed mutation on SOURCE blocks preview without calling remote.
		const failedSource: Mutation = {
			mutation_id: nextId(),
			created_at: NOW,
			type: "completion.set",
			id: nextId(),
			habit_id: SOURCE,
			date: TODAY,
			completed: true,
		};
		await store.enqueue(failedSource, NOW);
		await store.failEntries([
			{
				mutationId: failedSource.mutation_id,
				error: { code: "conflict", message: "Conflict" },
			},
		]);
		await expect(
			previewTaskMergeAction(
				{ remote, local: store, sync: engine, queryClient },
				{ primaryId: PRIMARY, sourceIds: [SOURCE] }
			)
		).rejects.toMatchObject({ kind: "conflict", code: "sync_failed_blocking" });
		expect(previewCalls).toBe(1);
	});
});

describe("confirmTaskMergeAction and undoTaskMergeAction", () => {
	it("persists merge and recovers idempotently on lost response or already-undone 404", async () => {
		const { store, queryClient, remote } = await setup();
		const confirmReq: ConfirmDesktopTaskMergeRequest = {
			id: MERGE_ID,
			...makePreview(0),
		};

		// Lost response on confirm: server persisted MERGE_ID, refetch finds it and succeeds.
		const realConfirm = remote.confirmTaskMerge;
		remote.confirmTaskMerge = async (req) => {
			await realConfirm(req);
			throw new DataError("offline", "Dropped");
		};
		const confirmed = await confirmTaskMergeAction(
			{ remote, local: store, queryClient },
			confirmReq
		);
		expect(confirmed.version).toBe(1);
		expect(confirmed.merges).toHaveLength(1);
		expect((await store.getDesktopOrganization()).merges).toHaveLength(1);

		// 404 on undo (already undone on server) -> refetches and succeeds if merge is gone.
		const realUndo = remote.undoTaskMerge;
		remote.undoTaskMerge = async (id, ver) => {
			await realUndo(id, ver);
			throw new DataError("not_found", "Gone", { code: "not_found" });
		};
		const undone = await undoTaskMergeAction(
			{ remote, local: store, queryClient },
			{ mergeId: MERGE_ID }
		);
		expect(undone.version).toBe(2);
		expect(undone.merges).toEqual([]);
		expect((await store.getDesktopOrganization()).version).toBe(2);
	});
});

describe("reuseArchivedTaskAction", () => {
	it("triggers manual sync so reused task enters SQLite mirror, including on lost response", async () => {
		const { store, engine, queryClient, remote } = await setup();
		const reusedId = nextId();
		const body: ReuseArchivedTaskRequest = {
			id: reusedId,
			source_id: SOURCE,
			source_version: 1,
			name: "Reusada",
			description: "",
			schedule: { type: "once", date: TODAY },
		};

		// Simulate lost response after server created the habit.
		const realReuse = remote.reuseArchivedTask;
		remote.reuseArchivedTask = async (req) => {
			await realReuse(req);
			throw new DataError("offline", "Dropped");
		};
		const res = await reuseArchivedTaskAction(
			{ remote, local: store, sync: engine, queryClient },
			body
		);
		expect(res).toEqual({ id: reusedId });
		const mirror = await store.readMirror("habits");
		expect(mirror.habits.map((h) => h.id)).toContain(reusedId);
	});

	it("blocks on failed source mutations and syncs pending source mutations first", async () => {
		const { server, store, engine, queryClient, remote } = await setup();
		server.write({
			mutation_id: nextId(),
			created_at: NOW,
			type: "habit.create",
			id: SOURCE,
			name: "Origem",
			schedule: { type: "once", date: TODAY },
			start_date: TODAY,
		});
		await engine.sync("launch");

		// Pending completion on SOURCE syncs first before calling reuseArchivedTask.
		await store.enqueue(
			{
				mutation_id: nextId(),
				created_at: NOW,
				type: "completion.set",
				id: nextId(),
				habit_id: SOURCE,
				date: TODAY,
				completed: true,
			},
			NOW
		);
		let reuseCalls = 0;
		const origReuse = remote.reuseArchivedTask;
		remote.reuseArchivedTask = async (req) => {
			reuseCalls += 1;
			expect(await store.counts()).toMatchObject({ pending: 0 });
			return origReuse(req);
		};
		const body: ReuseArchivedTaskRequest = {
			id: nextId(),
			source_id: SOURCE,
			source_version: 1,
			name: "Origem",
			description: "",
			schedule: { type: "once", date: "2026-10-12" },
		};
		await reuseArchivedTaskAction(
			{ remote, local: store, sync: engine, queryClient },
			body
		);
		expect(reuseCalls).toBe(1);

		// Failed mutation on SOURCE blocks reuse without calling remote.
		const failedSource: Mutation = {
			mutation_id: nextId(),
			created_at: NOW,
			type: "completion.set",
			id: nextId(),
			habit_id: SOURCE,
			date: TODAY,
			completed: false,
		};
		await store.enqueue(failedSource, NOW);
		await store.failEntries([
			{
				mutationId: failedSource.mutation_id,
				error: { code: "conflict", message: "Conflict" },
			},
		]);
		await expect(
			reuseArchivedTaskAction(
				{ remote, local: store, sync: engine, queryClient },
				{ ...body, id: nextId() }
			)
		).rejects.toMatchObject({ kind: "conflict", code: "sync_failed_blocking" });
		expect(reuseCalls).toBe(1);
	});
});
