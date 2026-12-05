import type {
	Completion,
	DesktopOrganization,
	Habit,
	HabitReschedule,
	UserSettings,
} from "@habits/contracts";
import {
	completionRatio,
	dayItems,
	dayView,
	heatmapLevel,
	insightPeriods,
	mergedDay,
	overviewStats,
	rescheduleIndex,
	summarizeMergedYear,
	todayIn,
	todayView,
	uuidV7,
} from "@habits/core";
import { describe, expect, it } from "vitest";
import { createLocalRepository } from "./local-repository.ts";
import { createLocalStore } from "./store.ts";
import { openNodeDatabase } from "./testing/node-sql.ts";

let idCounter = 0;
function makeUuid(n = ++idCounter): string {
	return `00000000-0000-7000-8000-${String(n).padStart(12, "0")}`;
}

function makeHabit(
	id: string,
	name: string,
	schedule: Habit["schedule"],
	start_date: string,
	overrides: Partial<Habit> = {}
): Habit {
	return {
		id,
		name,
		description: "",
		schedule,
		start_date,
		archived_at: null,
		sort_key: "a0",
		created_at: Date.parse(`${start_date}T00:00:00Z`),
		updated_at: 1,
		deleted_at: null,
		...overrides,
	};
}

function makeCompletion(habit_id: string, date: string, n: number): Completion {
	return {
		id: makeUuid(10_000 + n),
		habit_id,
		date,
		completed_at: 1,
		created_at: 1,
		updated_at: 1,
		deleted_at: null,
	};
}

function makeReschedule(
	habit_id: string,
	original_date: string,
	from_date: string,
	to_date: string,
	n: number
): HabitReschedule {
	return {
		id: makeUuid(20_000 + n),
		habit_id,
		original_date,
		from_date,
		to_date,
		sequence: 1,
		created_at: 1,
		updated_at: 1,
		deleted_at: null,
	};
}

function setupAt(nowMs: number, timeZone: string) {
	const store = createLocalStore(async () => openNodeDatabase());
	const settings: UserSettings = {
		timezone: timeZone,
		reminder_time: null,
		morning_digest_enabled: true,
		show_titles_in_notifications: true,
		created_at: 0,
		updated_at: 0,
	};
	const repository = createLocalRepository({
		store,
		remoteSettings: {
			getSettings: async () => settings,
			updateSettings: async (changes) => ({ ...settings, ...changes }),
		},
		now: () => nowMs,
		newId: () => {
			const bytes = new Uint8Array(16);
			const next = ++idCounter;
			bytes[14] = (next >> 8) & 0xff;
			bytes[15] = next & 0xff;
			return uuidV7(nowMs, bytes);
		},
		onWrite: () => undefined,
	});
	return { store, repository };
}

describe("Etapa 1 & 4: two-timezone parity and merge edge cases", () => {
	// 2026-03-01T02:00:00Z = 2026-02-28 in America/Sao_Paulo, 2026-03-01 in Asia/Tokyo
	const INSTANT_MS = Date.parse("2026-03-01T02:00:00Z");

	it.each([
		{ timeZone: "America/Sao_Paulo", expectedToday: "2026-02-28" },
		{ timeZone: "Asia/Tokyo", expectedToday: "2026-03-01" },
	])(
		"matches @habits/core IDs, totals, heatmap levels, and streaks in $timeZone",
		async ({ timeZone, expectedToday }) => {
			const today = todayIn(timeZone, INSTANT_MS);
			expect(today).toBe(expectedToday);

			const primary = makeHabit(
				makeUuid(1),
				"Imposto",
				{ type: "once", date: today },
				"2025-12-31",
				{ sort_key: "a1" }
			);
			const source = makeHabit(
				makeUuid(2),
				"Imposto antigo",
				{ type: "once", date: "2026-01-15" },
				"2025-12-31",
				{ sort_key: "a2" }
			);
			const daily = makeHabit(
				makeUuid(3),
				"Ler",
				{ type: "weekdays", days: [0, 1, 2, 3, 4, 5, 6] },
				"2025-12-30",
				{ sort_key: "a3" }
			);
			const monthEnd = makeHabit(
				makeUuid(4),
				"Fechar mês",
				{ type: "monthly_days", days: [31] },
				"2026-01-01",
				{ sort_key: "a4" }
			);
			const leapYear = makeHabit(
				makeUuid(5),
				"Aniversário bissexto",
				{ type: "yearly", month: 2, day: 29 },
				"2024-02-29",
				{ sort_key: "a5" }
			);
			const deadlineTask = makeHabit(
				makeUuid(6),
				"Enviar docs",
				{ type: "deadline", due_date: "2026-03-05" },
				"2026-02-20",
				{ sort_key: "a6" }
			);
			const habits = [primary, source, daily, monthEnd, leapYear, deadlineTask];
			const completions = [
				makeCompletion(daily.id, "2025-12-31", 1),
				makeCompletion(daily.id, "2026-01-01", 2),
				makeCompletion(daily.id, "2026-02-27", 3),
				makeCompletion(source.id, "2026-01-15", 4),
				makeCompletion(monthEnd.id, "2026-01-31", 5),
			];
			const reschedules = [
				makeReschedule(
					monthEnd.id,
					"2026-02-28",
					"2026-02-28",
					"2026-03-02",
					1
				),
			];
			const organization: DesktopOrganization = {
				version: 2,
				classifications: { [daily.id]: "routine" },
				merges: [
					{
						id: makeUuid(90),
						primaryId: primary.id,
						sourceIds: [source.id],
						effectiveDate: "2026-02-01",
						startDate: "2025-12-31",
					},
				],
			};

			const { store, repository } = setupAt(INSTANT_MS, timeZone);
			await store.commitSyncPull({
				cursor: "1.10",
				changes: { habits, completions, reschedules },
				organization,
				recurringOverdueFrom: "2026-01-01",
			});

			const index = rescheduleIndex(reschedules, completions);

			for (const checkDate of [
				"2025-12-31",
				"2026-01-15",
				"2026-01-31",
				"2026-02-28",
				today,
			]) {
				const rawCore =
					checkDate === today
						? todayView(habits, completions, checkDate, {
								timeZone,
								reschedules: index,
								recurringOverdueFrom: "2026-01-01",
							})
						: dayView(habits, completions, checkDate, {
								timeZone,
								reschedules: index,
							});
				const coreDay = mergedDay(rawCore, habits, organization.merges);
				const localDay = await repository.getDay(checkDate);

				expect(localDay.possible_habits.map((h) => h.id)).toEqual(
					coreDay.possible_habits.map((h) => h.id)
				);
				expect(localDay.completed_habit_ids).toEqual(
					coreDay.completed_habit_ids
				);
				expect(localDay.merged_history_ids).toEqual(coreDay.merged_history_ids);
				expect(dayItems(localDay).progress).toEqual(dayItems(coreDay).progress);
				expect(localDay.moved_out?.map((m) => m.habit.id)).toEqual(
					coreDay.moved_out?.map((m) => m.habit.id)
				);
			}

			for (const year of [2025, 2026]) {
				const coreSummary = summarizeMergedYear(
					habits,
					completions,
					{ year, today, timeZone, reschedules: index },
					organization.merges
				);
				const localSummary = await repository.getYearSummary(year);
				expect(localSummary).toEqual(coreSummary);

				expect(
					localSummary.map((d) =>
						heatmapLevel(completionRatio(d.completed, d.possible))
					)
				).toEqual(
					coreSummary.map((d) =>
						heatmapLevel(completionRatio(d.completed, d.possible))
					)
				);
			}

			const core2026 = summarizeMergedYear(
				habits,
				completions,
				{ year: 2026, today, timeZone, reschedules: index },
				organization.merges
			);
			const core2025 = summarizeMergedYear(
				habits,
				completions,
				{ year: 2025, today, timeZone, reschedules: index },
				organization.merges
			);
			const local2026 = await repository.getYearSummary(2026);
			const local2025 = await repository.getYearSummary(2025);
			expect(
				overviewStats({ days: [...local2025, ...local2026], today, year: 2026 })
			).toEqual(
				overviewStats({ days: [...core2025, ...core2026], today, year: 2026 })
			);

			const localInsights = await repository.getInsightsSummary(today, 4);
			const coreDailyPeriods = insightPeriods(
				summarizeMergedYear(
					[daily],
					completions.filter((c) => c.habit_id === daily.id),
					{ year: 2026, today: "2026-02-27", timeZone, reschedules: index },
					[]
				),
				today,
				4
			);
			const dailyInsight = localInsights.rows.find(
				(r) => r.habit.id === daily.id
			);
			if (today === "2026-02-28") {
				expect(dailyInsight?.current).toEqual(coreDailyPeriods.current);
			}
		}
	);

	it("handles 1/2->1/1, 2/2->1/1, distinct dates, other items, Feb 29, and undo recalculation", async () => {
		const today = "2026-03-05";
		const nowMs = Date.parse("2026-03-05T15:00:00Z");
		const { store, repository } = setupAt(nowMs, "America/Sao_Paulo");

		const primary = makeHabit(
			makeUuid(101),
			"Entrega A",
			{ type: "deadline", due_date: "2026-03-06" },
			"2026-01-01",
			{ sort_key: "a1" }
		);
		const source = makeHabit(
			makeUuid(102),
			"Entrega B",
			{ type: "once", date: "2026-01-10" },
			"2026-01-01",
			{ sort_key: "a2" }
		);
		const other = makeHabit(
			makeUuid(103),
			"Outro hábito",
			{ type: "weekdays", days: [0, 1, 2, 3, 4, 5, 6] },
			"2026-01-01",
			{ sort_key: "a3" }
		);
		const leap = makeHabit(
			makeUuid(104),
			"Bissexto",
			{ type: "yearly", month: 2, day: 29 },
			"2024-02-29",
			{ sort_key: "a4" }
		);

		// Before merge:
		// - 2026-01-10: primary (deadline not due) isn't counted; source is 1/1 + other is 1/1 -> 2 possible.
		// Suppose primary had a once date on 2026-01-10? Use monthly_days [10, 12] on primary and [10, 14] on source
		// to test 1/2 -> 1/1 and 2/2 -> 1/1 on the same date + distinct dates!
		const primaryMonthly = {
			...primary,
			schedule: { type: "monthly_days", days: [10, 12] } as Habit["schedule"],
		};
		const sourceMonthly = {
			...source,
			schedule: { type: "monthly_days", days: [10, 14] } as Habit["schedule"],
		};
		const habits = [primaryMonthly, sourceMonthly, other, leap];
		const completions = [
			// 2026-01-10: both primary & source counted; only source completed (1/2 -> 1/1 when merged)
			makeCompletion(source.id, "2026-01-10", 1),
			// 2026-02-10: both primary & source counted and both completed (2/2 -> 1/1 when merged)
			makeCompletion(primary.id, "2026-02-10", 2),
			makeCompletion(source.id, "2026-02-10", 3),
			// 2026-01-12 (primary only) and 2026-01-14 (source only): distinct dates preserved!
			makeCompletion(primary.id, "2026-01-12", 4),
			makeCompletion(source.id, "2026-01-14", 5),
			// Other habit done on 2026-01-10
			makeCompletion(other.id, "2026-01-10", 6),
		];
		const merge = {
			id: makeUuid(199),
			primaryId: primary.id,
			sourceIds: [source.id],
			effectiveDate: "2026-03-01",
			startDate: "2026-01-01",
		};

		await store.commitSyncPull({
			cursor: "1.1",
			changes: { habits, completions },
			organization: { version: 1, classifications: {}, merges: [] },
		});

		const beforeSummary = await repository.getYearSummary(2026);
		const beforeMap = new Map(beforeSummary.map((d) => [d.date, d]));
		expect(beforeMap.get("2026-01-10")).toEqual({
			date: "2026-01-10",
			possible: 3,
			completed: 2,
		});
		expect(beforeMap.get("2026-02-10")).toEqual({
			date: "2026-02-10",
			possible: 3,
			completed: 2,
		});
		// Non-leap year 2026 maps Feb 29 yearly habit to Feb 28!
		expect(
			(await repository.getDay("2026-02-28")).possible_habits.map((h) => h.id)
		).toContain(leap.id);

		// Apply merge -> verify 1/2 -> 1/1, 2/2 -> 1/1, distinct dates preserved, other item unchanged
		await store.setDesktopOrganization(
			{ version: 2, classifications: {}, merges: [merge] },
			{ force: true }
		);
		const mergedSummary = await repository.getYearSummary(2026);
		const mergedMap = new Map(mergedSummary.map((d) => [d.date, d]));
		expect(mergedMap.get("2026-01-10")).toEqual({
			date: "2026-01-10",
			possible: 2, // 1 merged + 1 other
			completed: 2, // 1 merged + 1 other
		});
		expect(mergedMap.get("2026-02-10")).toEqual({
			date: "2026-02-10",
			possible: 2, // 1 merged + 1 other
			completed: 1, // 1 merged + 0 other
		});
		expect(mergedMap.get("2026-01-12")).toEqual({
			date: "2026-01-12",
			possible: 2,
			completed: 1,
		});
		expect(mergedMap.get("2026-01-14")).toEqual({
			date: "2026-01-14",
			possible: 2,
			completed: 1,
		});

		// Subsequent completion on today (after merge) stays after undo!
		await repository.setCompletion(other.id, today, true);

		// Undo merge -> restores exact pre-merge counts on historical dates while keeping today's completion
		await store.setDesktopOrganization(
			{ version: 3, classifications: {}, merges: [] },
			{ force: true }
		);
		const afterUndo = await repository.getYearSummary(2026);
		const afterUndoMap = new Map(afterUndo.map((d) => [d.date, d]));
		expect(afterUndoMap.get("2026-01-10")).toEqual(beforeMap.get("2026-01-10"));
		expect(afterUndoMap.get("2026-02-10")).toEqual(beforeMap.get("2026-02-10"));
		expect(afterUndoMap.get("2026-01-12")).toEqual(beforeMap.get("2026-01-12"));
		expect(afterUndoMap.get("2026-01-14")).toEqual(beforeMap.get("2026-01-14"));
		expect((await repository.getDay(today)).completed_habit_ids).toEqual([
			other.id,
		]);
	});
});
