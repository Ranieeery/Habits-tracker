import type { Habit, UserSettings } from "@habits/contracts";
import { uuidV7 } from "@habits/core";
import { describe, expect, it } from "vitest";
import { DataError } from "../errors.ts";
import { createLocalRepository } from "./local-repository.ts";
import { createLocalStore } from "./store.ts";
import { openNodeDatabase } from "./testing/node-sql.ts";

const NOW = Date.parse("2026-10-09T15:00:00Z");
const TODAY = "2026-10-09";
const EVERY_DAY = { type: "weekdays" as const, days: [0, 1, 2, 3, 4, 5, 6] };
const SETTINGS: UserSettings = {
	timezone: "America/Sao_Paulo",
	reminder_time: null,
	morning_digest_enabled: true,
	show_titles_in_notifications: true,
	created_at: 0,
	updated_at: 0,
};

let n = 0;
function setup() {
	const store = createLocalStore(async () => openNodeDatabase());
	let writes = 0;
	let remoteCalls = 0;
	const repository = createLocalRepository({
		store,
		remoteSettings: {
			getSettings: async () => {
				remoteCalls++;
				return SETTINGS;
			},
			updateSettings: async (changes) => ({ ...SETTINGS, ...changes }),
		},
		now: () => NOW,
		newId: () => {
			const bytes = new Uint8Array(16);
			bytes[15] = ++n;
			return uuidV7(NOW, bytes);
		},
		onWrite: () => writes++,
	});
	return { store, repository, counts: () => ({ writes, remoteCalls }) };
}

async function kindOf(promise: Promise<unknown>) {
	try {
		await promise;
		return "ok";
	} catch (error) {
		return error instanceof DataError ? error.kind : "other";
	}
}

describe("local repository", () => {
	it("reads settings from the server once, then from the device", async () => {
		const { repository, counts } = setup();
		await repository.getSettings();
		await repository.getSettings();
		expect(counts().remoteCalls).toBe(1);
		const updated = await repository.updateSettings({ reminder_time: "21:00" });
		expect(await repository.getSettings()).toEqual(updated);
	});

	it("writes go to the outbox and show at once in every view", async () => {
		const { repository, store, counts } = setup();
		const habit = await repository.createHabit({
			name: "  Ler  ",
			description: "",
			schedule: EVERY_DAY,
			start_date: TODAY,
		});
		expect(habit.name).toBe("Ler");
		await repository.setCompletion(habit.id, TODAY, true);
		await repository.updateHabit(habit.id, { name: "Ler 10 páginas" });

		expect((await repository.listHabits()).map((h) => h.name)).toEqual([
			"Ler 10 páginas",
		]);
		expect((await repository.getDay(TODAY)).completed_habit_ids).toEqual([
			habit.id,
		]);
		expect(await repository.getYearSummary(2026)).toContainEqual({
			date: TODAY,
			possible: 1,
			completed: 1,
		});
		expect((await store.readOutbox()).map((e) => e.mutation.type)).toEqual([
			"habit.create",
			"completion.set",
			"habit.update",
		]);
		expect(counts().writes).toBe(3);
	});

	it("summarizes the year for one habit only (2.7.0 history filter)", async () => {
		const { repository } = setup();
		const read = await repository.createHabit({
			name: "Ler",
			description: "",
			schedule: EVERY_DAY,
			start_date: TODAY,
		});
		const run = await repository.createHabit({
			name: "Correr",
			description: "",
			schedule: EVERY_DAY,
			start_date: TODAY,
		});
		await repository.setCompletion(read.id, TODAY, true);

		const all = await repository.getYearSummary(2026);
		expect(all).toContainEqual({ date: TODAY, possible: 2, completed: 1 });
		expect(
			await repository.getYearSummary(2026, { habitId: read.id })
		).toContainEqual({ date: TODAY, possible: 1, completed: 1 });
		expect(
			await repository.getYearSummary(2026, { habitId: run.id })
		).toContainEqual({ date: TODAY, possible: 1, completed: 0 });
	});

	it("moves habits with several writes in a row (2.6.0 reorder)", async () => {
		const { repository } = setup();
		const ids: string[] = [];
		for (const name of ["A", "B", "C"]) {
			const habit = await repository.createHabit({
				name,
				description: "",
				schedule: EVERY_DAY,
				start_date: TODAY,
			});
			ids.push(habit.id);
		}
		// Concurrent writes, as several taps would make: none may be lost.
		await Promise.all(
			ids.map((id, index) =>
				repository.updateHabit(id, { sort_key: `a${3 - index}` })
			)
		);
		expect((await repository.listHabits()).map((h) => h.name)).toEqual([
			"C",
			"B",
			"A",
		]);
	});

	it("does not queue a change that changes nothing", async () => {
		const { repository, store } = setup();
		const habit = await repository.createHabit({
			name: "Ler",
			description: "",
			schedule: EVERY_DAY,
			start_date: TODAY,
		});
		await repository.setCompletion(habit.id, TODAY, true);
		await repository.setCompletion(habit.id, TODAY, true);
		await repository.updateHabit(habit.id, { name: "Ler" });
		expect(await store.readOutbox()).toHaveLength(2);
	});

	it("reuses the completion's id when unchecking", async () => {
		const { repository, store } = setup();
		const habit = await repository.createHabit({
			name: "Ler",
			description: "",
			schedule: EVERY_DAY,
			start_date: TODAY,
		});
		await repository.setCompletion(habit.id, TODAY, true);
		await repository.setCompletion(habit.id, TODAY, false);
		const ids = (await store.readOutbox())
			.slice(1)
			.map((e) => (e.mutation as { id: string }).id);
		expect(new Set(ids).size).toBe(1);
	});

	it("reports the same errors as the API would", async () => {
		const { repository } = setup();
		const habit = await repository.createHabit({
			name: "Ler",
			description: "",
			schedule: EVERY_DAY,
			start_date: TODAY,
		});
		expect(
			await kindOf(repository.setCompletion(habit.id, "2026-09-08", true))
		).toBe("out_of_range");
		expect(
			await kindOf(
				repository.setCompletion(
					"00000000-0000-7000-8000-00000000ffff",
					TODAY,
					true
				)
			)
		).toBe("not_found");
		expect(
			await kindOf(
				repository.createHabit({
					name: "Velho",
					description: "",
					schedule: EVERY_DAY,
					start_date: "2026-09-08",
				})
			)
		).toBe("out_of_range");
		expect(
			await kindOf(
				repository.createHabit({
					name: " ",
					description: "",
					schedule: EVERY_DAY,
					start_date: TODAY,
				})
			)
		).toBe("invalid");
		expect(
			await kindOf(
				repository.updateHabit("00000000-0000-7000-8000-00000000ffff", {
					archived: true,
				})
			)
		).toBe("not_found");
	});
});

describe("habit order (2.4.0)", () => {
	const mirrored = (
		id: string,
		name: string,
		sort_key: string,
		created_at: number
	) => ({
		id,
		name,
		description: "",
		schedule: EVERY_DAY,
		start_date: "2026-10-01",
		archived_at: null,
		sort_key,
		created_at,
		updated_at: created_at,
		deleted_at: null,
	});

	it("lists habits and the day in the server's order, and puts a new one last", async () => {
		const { repository, store } = setup();
		await store.applyPullPage({
			changes: {
				habits: [
					mirrored("00000000-0000-7000-8000-000000000001", "Ler", "a2", 1),
					mirrored("00000000-0000-7000-8000-000000000002", "Correr", "a0", 2),
					mirrored("00000000-0000-7000-8000-000000000003", "Meditar", "a1", 3),
				],
				completions: [],
			},
			cursor: "1.3",
			has_more: false,
		});
		expect((await repository.listHabits()).map((h) => h.name)).toEqual([
			"Correr",
			"Meditar",
			"Ler",
		]);

		const created = await repository.createHabit({
			name: "Alongar",
			description: "",
			schedule: EVERY_DAY,
			start_date: TODAY,
		});
		expect(created.sort_key).toBe("a3");
		const [entry] = await store.readOutbox();
		expect(entry?.mutation).toMatchObject({
			type: "habit.create",
			sort_key: "a3",
		});
		expect(
			(await repository.getDay(TODAY)).possible_habits.map((h) => h.name)
		).toEqual(["Correr", "Meditar", "Ler", "Alongar"]);
	});

	it("moves a habit through the outbox", async () => {
		const { repository, store } = setup();
		await store.applyPullPage({
			changes: {
				habits: [
					mirrored("00000000-0000-7000-8000-000000000001", "Ler", "a0", 1),
					mirrored("00000000-0000-7000-8000-000000000002", "Correr", "a1", 2),
				],
				completions: [],
			},
			cursor: "1.2",
			has_more: false,
		});
		await repository.updateHabit("00000000-0000-7000-8000-000000000002", {
			sort_key: "Zz",
		});
		expect((await repository.listHabits()).map((h) => h.name)).toEqual([
			"Correr",
			"Ler",
		]);
	});
});

describe("overdue habits on today (2.8.0)", () => {
	const CONDO = "00000000-0000-7000-8000-000000000010";
	const READ = "00000000-0000-7000-8000-000000000011";
	const pulled = (id: string, name: string, schedule: unknown) => ({
		id,
		name,
		schedule,
		start_date: "2026-09-01",
		archived_at: null,
		sort_key: id === CONDO ? "a1" : "a0",
		created_at: Date.parse("2026-09-01T12:00:00Z"),
		updated_at: 1,
		deleted_at: null,
	});

	async function seeded() {
		const ctx = setup();
		await ctx.store.applyPullPage({
			changes: {
				habits: [
					pulled(READ, "Ler", EVERY_DAY),
					pulled(CONDO, "Pagar condomínio", {
						type: "monthly_days",
						days: [5],
					}),
				] as never,
				completions: [],
			},
			cursor: "1.2",
			has_more: false,
		});
		return ctx;
	}

	it("replays an overdue postponement and its undo offline without shifting today's plan", async () => {
		const { repository, store } = await seeded();
		const original = "2026-10-05";
		const moved = await repository.rescheduleHabit(CONDO, {
			id: "00000000-0000-7000-8000-000000000701",
			original_date: original,
			from_date: original,
			to_date: "2026-10-11",
			sequence: 1,
		});
		expect((await repository.getDay(TODAY)).overdue).toEqual([]);
		expect(
			(await repository.getDay(original)).possible_habits.map((h) => h.id)
		).not.toContain(CONDO);
		expect(
			(await repository.getDay("2026-10-11")).possible_habits.map((h) => h.id)
		).toContain(CONDO);
		await repository.undoReschedule(CONDO, moved.id);
		expect((await repository.getDay(TODAY)).overdue?.[0]?.since).toBe(original);
		expect((await store.readOutbox()).map((e) => e.mutation.type)).toEqual([
			"reschedule.create",
			"reschedule.undo",
		]);
	});
	it("lists them on today only, from the local data", async () => {
		const { repository } = await seeded();
		const today = await repository.getDay(TODAY);
		expect(today.possible_habits.map((h) => h.name)).toEqual(["Ler"]);
		expect(today.overdue).toEqual([
			expect.objectContaining({
				habit: expect.objectContaining({ id: CONDO }),
				since: "2026-10-05",
				completed_today: false,
			}),
		]);
		expect(await repository.getDay("2026-10-08")).not.toHaveProperty("overdue");
	});

	it("marks them with today's date through the outbox (offline) and undoes it", async () => {
		const { repository, store } = await seeded();
		await repository.setCompletion(CONDO, TODAY, true);
		const marked = await repository.getDay(TODAY);
		expect(marked.overdue?.[0]?.completed_today).toBe(true);
		expect(marked.completed_habit_ids).toContain(CONDO);
		const [entry] = await store.readOutbox();
		expect(entry?.mutation).toMatchObject({
			type: "completion.set",
			habit_id: CONDO,
			date: TODAY,
			completed: true,
		});
		// The missed day keeps its failure; today counts it as done.
		const summary = await repository.getYearSummary(2026);
		expect(summary).toContainEqual({
			date: "2026-10-05",
			possible: 2,
			completed: 0,
		});
		expect(summary).toContainEqual({
			date: TODAY,
			possible: 2,
			completed: 1,
		});

		await repository.setCompletion(CONDO, TODAY, false);
		const undone = await repository.getDay(TODAY);
		expect(undone.overdue?.[0]?.completed_today).toBe(false);
		expect(undone.completed_habit_ids).toEqual([]);
	});

	it("drops a habit completed on a past day inside the window", async () => {
		const { repository } = await seeded();
		await repository.setCompletion(CONDO, "2026-10-07", true);
		expect((await repository.getDay(TODAY)).overdue).toEqual([]);
	});
});

describe("habit description (2.12.0)", () => {
	it("is written offline, shows at once and survives a rename", async () => {
		const { repository, store } = setup();
		const habit = await repository.createHabit({
			name: "Treinar",
			description: "**Treino A**\n- agachamento",
			schedule: EVERY_DAY,
			start_date: TODAY,
		});
		expect(habit.description).toBe("**Treino A**\n- agachamento");

		await repository.updateHabit(habit.id, { name: "Treinar pesado" });
		const [listed] = await repository.listHabits();
		expect(listed).toMatchObject({
			name: "Treinar pesado",
			description: "**Treino A**\n- agachamento",
		});

		await repository.updateHabit(habit.id, { description: "" });
		expect((await repository.listHabits())[0]?.description).toBe("");
		const types = (await store.readOutbox()).map((e) => e.mutation.type);
		expect(types).toEqual(["habit.create", "habit.update", "habit.update"]);
	});

	it("starts empty when created without one", async () => {
		const { repository } = setup();
		const habit = await repository.createHabit({
			name: "Ler",
			schedule: EVERY_DAY,
			start_date: TODAY,
		});
		expect(habit.description).toBe("");
		expect((await repository.listHabits())[0]?.description).toBe("");
	});
});

describe("deadline tasks (2.13.0)", () => {
	const task = (id: string, due: string, start = "2026-09-01") => ({
		id,
		name: "Relatório",
		description: "",
		schedule: { type: "deadline" as const, due_date: due },
		start_date: start,
		archived_at: null,
		sort_key: "a0",
		created_at: 1,
		updated_at: 1,
		deleted_at: null,
	});
	const ID = "00000000-0000-7000-8000-00000000d0d0";

	it("reads a first completion outside the day's range (no failure on D)", async () => {
		const { repository, store } = setup();
		await store.applyPullPage({
			cursor: "1.2",
			has_more: false,
			changes: {
				habits: [task(ID, "2026-10-05")],
				completions: [
					{
						id: "00000000-0000-7000-8000-00000000c0c0",
						habit_id: ID,
						date: "2026-09-10",
						completed_at: 1,
						created_at: 1,
						updated_at: 1,
						deleted_at: null,
					},
				],
			},
		});
		const due = await repository.getDay("2026-10-05");
		expect(due.possible_habits).toEqual([]);
		const done = await repository.getDay("2026-09-10");
		expect(done.completed_habit_ids).toEqual([ID]);
		expect(await repository.getDeadlineFirsts()).toEqual({
			[ID]: "2026-09-10",
		});
	});

	it("uses only completions from the current deadline period, including adjacent due-date edits", async () => {
		const { repository, store } = setup();
		await store.applyPullPage({
			cursor: "1.3",
			has_more: false,
			changes: {
				habits: [
					{
						...task(ID, "2026-10-12"),
						schedule_history: [
							{ before: "2026-10-01", schedule: EVERY_DAY },
							{
								before: "2026-10-05",
								schedule: { type: "deadline", due_date: "2026-10-11" },
							},
						],
					},
				],
				completions: ["2026-09-10", "2026-10-02"].map((date, i) => ({
					id: "00000000-0000-7000-8000-00000000cdb" + i,
					habit_id: ID,
					date,
					completed_at: 1,
					created_at: 1,
					updated_at: 1,
					deleted_at: null,
				})),
			},
		});
		expect(await repository.getDeadlineFirsts()).toEqual({
			[ID]: "2026-10-02",
		});
		expect(await repository.getTaskFirsts()).toEqual({ [ID]: "2026-10-02" });
	});

	it("keeps the prior year's early completion for a deadline converted to a routine", async () => {
		const { repository, store } = setup();
		await store.applyPullPage({
			cursor: "1.2",
			has_more: false,
			changes: {
				habits: [
					{
						...task(ID, "2026-01-03", "2025-12-01"),
						schedule: EVERY_DAY,
						schedule_history: [
							{
								before: "2026-01-04",
								schedule: { type: "deadline", due_date: "2026-01-03" },
							},
						],
					},
				],
				completions: [
					{
						id: "00000000-0000-7000-8000-00000000cdeb",
						habit_id: ID,
						date: "2025-12-31",
						completed_at: 1,
						created_at: 1,
						updated_at: 1,
						deleted_at: null,
					},
				],
			},
		});
		const year = await repository.getYearSummary(2026);
		expect(year.some((row) => row.date === "2026-01-03")).toBe(false);
		expect(year.some((row) => row.date === "2026-01-04")).toBe(true);
	});

	it("lists an open task on today under deadline and marks it offline", async () => {
		const { repository, store } = setup();
		await store.applyPullPage({
			cursor: "1.1",
			has_more: false,
			changes: { habits: [task(ID, "2026-10-20")], completions: [] },
		});
		const before = await repository.getDay(TODAY);
		expect(before.deadline).toEqual([
			{
				habit: expect.objectContaining({ id: ID }),
				due_date: "2026-10-20",
				completed_today: false,
			},
		]);
		expect(before.possible_habits).toEqual([]);

		await repository.setCompletion(ID, TODAY, true);
		const after = await repository.getDay(TODAY);
		expect(after.completed_habit_ids).toEqual([ID]);
		expect(after.deadline?.[0]?.completed_today).toBe(true);
		expect((await store.readOutbox()).map((e) => e.mutation.type)).toEqual([
			"completion.set",
		]);
	});
});

describe("merged tasks, insights, and recurring overdue (Phase 3)", () => {
	const PRIMARY = "00000000-0000-7000-8000-000000000101";
	const SOURCE = "00000000-0000-7000-8000-000000000102";
	const ROUTINE = "00000000-0000-7000-8000-000000000103";
	const MERGE_ID = "00000000-0000-7000-8000-000000000901";

	const makeHabit = (
		id: string,
		name: string,
		schedule: Habit["schedule"],
		overrides: Partial<Habit> = {}
	): Habit => ({
		id,
		name,
		description: "",
		schedule,
		start_date: "2025-01-01",
		archived_at: null,
		sort_key: "a0",
		created_at: Date.parse("2025-01-01T12:00:00Z"),
		updated_at: 1,
		deleted_at: null,
		...overrides,
	});

	it("listHabits excludes merged sources while listAllHabits includes them", async () => {
		const { repository, store } = setup();
		await store.commitSyncPull({
			cursor: "1.3",
			changes: {
				habits: [
					makeHabit(PRIMARY, "Comprar café", {
						type: "once",
						date: "2026-10-09",
					}),
					makeHabit(SOURCE, "Comprar café (antigo)", {
						type: "once",
						date: "2026-10-05",
					}),
					makeHabit(ROUTINE, "Ler", EVERY_DAY),
				],
				completions: [],
			},
			organization: {
				version: 1,
				classifications: {},
				merges: [
					{
						id: MERGE_ID,
						primaryId: PRIMARY,
						sourceIds: [SOURCE],
						effectiveDate: "2026-10-08",
						startDate: "2026-10-05",
					},
				],
			},
		});

		expect((await repository.listHabits()).map((h) => h.id)).toEqual([
			PRIMARY,
			ROUTINE,
		]);
		expect((await repository.listAllHabits()).map((h) => h.id)).toEqual([
			PRIMARY,
			SOURCE,
			ROUTINE,
		]);
		expect((await repository.getDesktopOrganization()).version).toBe(1);
	});

	it("applies mergedDay and summarizeMergedYear across day, habitId, and habitIds", async () => {
		const { repository, store } = setup();
		await store.commitSyncPull({
			cursor: "1.5",
			changes: {
				habits: [
					makeHabit(PRIMARY, "Dentista", {
						type: "once",
						date: "2026-10-09",
					}),
					makeHabit(SOURCE, "Dentista (setembro)", {
						type: "once",
						date: "2026-10-05",
					}),
					makeHabit(ROUTINE, "Ler", EVERY_DAY, { start_date: "2026-10-05" }),
				],
				completions: [
					{
						id: "00000000-0000-7000-8000-00000000c001",
						habit_id: SOURCE,
						date: "2026-10-05",
						completed_at: 1,
						created_at: 1,
						updated_at: 1,
						deleted_at: null,
					},
				],
			},
			organization: {
				version: 1,
				classifications: {},
				merges: [
					{
						id: MERGE_ID,
						primaryId: PRIMARY,
						sourceIds: [SOURCE],
						effectiveDate: "2026-10-08",
						startDate: "2026-10-05",
					},
				],
			},
		});

		// Historical date (< effectiveDate): source coalesces into primary and locks it.
		const oct5 = await repository.getDay("2026-10-05");
		expect(oct5.possible_habits.map((h) => h.id)).toEqual([PRIMARY, ROUTINE]);
		expect(oct5.completed_habit_ids).toEqual([PRIMARY]);
		expect(oct5.merged_history_ids).toEqual([PRIMARY]);

		// On or after effectiveDate: source is hidden from overdue/day, primary is editable.
		const oct9 = await repository.getDay(TODAY);
		expect(oct9.possible_habits.map((h) => h.id)).toEqual([PRIMARY, ROUTINE]);
		expect(oct9.merged_history_ids).toEqual([]);

		// Summary filtered by primary habitId includes merged source history on 2026-10-05.
		const primarySummary = await repository.getYearSummary(2026, {
			habitId: PRIMARY,
		});
		expect(primarySummary).toEqual([
			{ date: "2026-10-05", possible: 1, completed: 1 },
			{ date: "2026-10-09", possible: 1, completed: 0 },
		]);

		// Summary with habitIds combines primary and routine cleanly.
		const multiSummary = await repository.getYearSummary(2026, {
			habitIds: [PRIMARY, ROUTINE],
		});
		expect(multiSummary).toContainEqual({
			date: "2026-10-05",
			possible: 2,
			completed: 1,
		});
		expect(multiSummary).toContainEqual({
			date: "2026-10-09",
			possible: 2,
			completed: 0,
		});
	});

	it("computes insights grouped by classification and merges source history", async () => {
		const { repository, store } = setup();
		await store.commitSyncPull({
			cursor: "1.6",
			changes: {
				habits: [
					makeHabit(
						PRIMARY,
						"Revisão carro",
						{ type: "once", date: "2026-10-05" },
						{ start_date: "2026-10-01" }
					),
					makeHabit(
						SOURCE,
						"Revisão carro 2",
						{ type: "once", date: "2026-09-20" },
						{ start_date: "2026-09-01" }
					),
					makeHabit(ROUTINE, "Ler", EVERY_DAY, { start_date: "2026-10-01" }),
				],
				completions: [
					{
						id: "00000000-0000-7000-8000-00000000c011",
						habit_id: SOURCE,
						date: "2026-09-20",
						completed_at: 1,
						created_at: 1,
						updated_at: 1,
						deleted_at: null,
					},
					{
						id: "00000000-0000-7000-8000-00000000c012",
						habit_id: ROUTINE,
						date: "2026-10-08",
						completed_at: 1,
						created_at: 1,
						updated_at: 1,
						deleted_at: null,
					},
				],
			},
			organization: {
				version: 1,
				classifications: {},
				merges: [
					{
						id: MERGE_ID,
						primaryId: PRIMARY,
						sourceIds: [SOURCE],
						effectiveDate: "2026-10-01",
						startDate: "2026-09-20",
					},
				],
			},
		});

		const insights = await repository.getInsightsSummary(TODAY, 4);
		expect(insights.rows.map((r) => r.habit.id)).toEqual([PRIMARY, ROUTINE]);
		expect(insights.tasks.map((r) => r.habit.id)).toEqual([PRIMARY]);
		expect(insights.routines.map((r) => r.habit.id)).toEqual([ROUTINE]);
		// 4 weeks ending yesterday (2026-10-08): 2026-09-11 .. 2026-10-08 includes both 2026-09-20 and 2026-10-05.
		const primaryRow = insights.tasks[0]!;
		expect(primaryRow.current).toEqual({
			possible: 2,
			completed: 1,
			ratio: 0.5,
		});
		const routineRow = insights.routines[0]!;
		expect(routineRow.current).toEqual({
			possible: 8,
			completed: 1,
			ratio: 0.125,
		});
	});

	it("supports recurringOverdueFrom for weekdays, monthly_days, and yearly habits", async () => {
		const { repository, store } = setup();
		const WEEKLY = "00000000-0000-7000-8000-000000000201";
		const MONTHLY = "00000000-0000-7000-8000-000000000202";
		const YEARLY = "00000000-0000-7000-8000-000000000203";
		// TODAY is Friday 2026-10-09.
		// WEEKLY: Wednesdays (3) -> last was 2026-10-07
		// MONTHLY: day 12 -> last was 2026-09-12 (27 days ago, > 15d legacy window)
		// YEARLY: 2026-05-10 -> 152 days ago
		await store.commitSyncPull({
			cursor: "1.10",
			recurringOverdueFrom: "2026-01-01",
			changes: {
				habits: [
					makeHabit(WEEKLY, "Semanal", { type: "weekdays", days: [3] }),
					makeHabit(MONTHLY, "Mensal", { type: "monthly_days", days: [12] }),
					makeHabit(YEARLY, "Anual", { type: "yearly", month: 5, day: 10 }),
				],
				completions: [
					{
						id: "00000000-0000-7000-8000-00000000c021",
						habit_id: YEARLY,
						date: "2026-05-11",
						completed_at: 1,
						created_at: 1,
						updated_at: 1,
						deleted_at: null,
					},
				],
			},
		});

		// YEARLY was fulfilled on 2026-05-11 (loaded by extended readMirror),
		// so only WEEKLY and MONTHLY show as overdue on 2026-10-09.
		const day = await repository.getDay(TODAY);
		expect(day.overdue?.map((item) => [item.habit.id, item.since])).toEqual([
			[WEEKLY, "2026-10-07"],
			[MONTHLY, "2026-09-12"],
		]);

		// Clamping recurringOverdueFrom to a future date ignores it (falls back to legacy 15d fixed-day window).
		await store.commitSyncPull({
			cursor: "1.11",
			recurringOverdueFrom: "2026-10-20",
			changes: { habits: [], completions: [] },
		});
		const legacyDay = await repository.getDay(TODAY);
		expect(legacyDay.overdue).toEqual([]);
	});

	it("rejects completions and reschedules targeting merged source or historical primary dates", async () => {
		const { repository, store } = setup();
		await store.commitSyncPull({
			cursor: "1.4",
			changes: {
				habits: [
					makeHabit(PRIMARY, "Principal", {
						type: "monthly_days",
						days: [9],
					}),
					makeHabit(SOURCE, "Origem", {
						type: "monthly_days",
						days: [5],
					}),
				],
				completions: [],
				reschedules: [
					{
						id: "00000000-0000-7000-8000-000000000801",
						habit_id: PRIMARY,
						original_date: "2026-10-05",
						from_date: "2026-10-05",
						to_date: "2026-10-12",
						sequence: 1,
						created_at: 1,
						updated_at: 1,
						deleted_at: null,
					},
				],
			},
			organization: {
				version: 1,
				classifications: {},
				merges: [
					{
						id: MERGE_ID,
						primaryId: PRIMARY,
						sourceIds: [SOURCE],
						effectiveDate: "2026-10-08",
						startDate: "2026-10-01",
					},
				],
			},
		});

		await expect(
			repository.setCompletion(SOURCE, TODAY, true)
		).rejects.toMatchObject({ kind: "conflict" });
		await expect(
			repository.setCompletion(PRIMARY, "2026-10-07", true)
		).rejects.toMatchObject({ kind: "conflict" });
		await expect(
			repository.rescheduleHabit(SOURCE, {
				id: "00000000-0000-7000-8000-000000000802",
				original_date: "2026-10-05",
				from_date: "2026-10-05",
				to_date: "2026-10-10",
				sequence: 1,
			})
		).rejects.toMatchObject({ kind: "conflict" });
		await expect(
			repository.undoReschedule(PRIMARY, "00000000-0000-7000-8000-000000000801")
		).rejects.toMatchObject({ kind: "conflict" });
		expect(await store.readOutbox()).toEqual([]);
	});
});

it("follows offline one-off checks and unchecks", async () => {
	const { repository } = setup();
	const task = await repository.createHabit({
		name: "Consulta",
		description: "",
		start_date: TODAY,
		schedule: { type: "once", date: TODAY },
	});
	await repository.setCompletion(task.id, TODAY, true);
	expect(await repository.getTaskFirsts()).toEqual({ [task.id]: TODAY });
	await repository.setCompletion(task.id, TODAY, false);
	expect(await repository.getTaskFirsts()).toEqual({});
});

it("loads historical one-off completions from SQLite and ignores deleted or superseded dates", async () => {
	const { repository, store } = setup();
	const id = "00000000-0000-7000-8000-00000000dabc";
	await store.applyPullPage({
		cursor: "1.4",
		has_more: false,
		changes: {
			habits: [
				{
					id,
					name: "Consulta",
					description: "",
					start_date: "2026-09-01",
					schedule: { type: "once", date: "2026-09-03" },
					sort_key: "a0",
					archived_at: null,
					created_at: 1,
					updated_at: 1,
					deleted_at: null,
				},
			],
			completions: ["2026-09-02", "2026-09-03", "2026-09-04"].map(
				(date, i) => ({
					id: "00000000-0000-7000-8000-00000000caa" + i,
					habit_id: id,
					date,
					completed_at: 1,
					created_at: 1,
					updated_at: 2,
					deleted_at: i === 1 ? 2 : null,
				})
			),
		},
	});
	expect(await repository.getTaskFirsts()).toEqual({ [id]: "2026-09-04" });
});
