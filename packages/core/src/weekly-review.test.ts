import type { Habit, InsightFacts, WeeklyRoutine } from "@habits/contracts";
import { expect, it } from "vitest";
import { weeklyReview } from "./weekly-review.ts";

const sun = "2026-12-06",
	mon = "2026-12-07",
	tue = "2026-12-08";
const sat = "2026-12-12",
	next = "2026-12-13";
const closed = { today: next, timeZone: "America/Sao_Paulo" };
const base = {
	created_at: 1,
	updated_at: 1,
	deleted_at: null,
	archived_at: null,
	description: "",
	sort_key: "a0",
	start_date: sun,
};
function daily(id: string, extra: Partial<Habit> = {}): Habit {
	return {
		...base,
		id,
		name: id,
		schedule: { type: "weekdays", days: [0, 1, 2, 3, 4, 5, 6] },
		...extra,
	};
}
function monthly(id: string, day: number) {
	return daily(id, {
		start_date: "2026-12-01",
		schedule: { type: "monthly_days", days: [day] },
	});
}
function facts(...habits: Habit[]): InsightFacts {
	return {
		habits,
		completions: [],
		reschedules: [],
		merges: [],
		goalStates: [],
		goalEntries: [],
		weeklyEntries: [],
		weeklyRoutines: [],
	};
}
function done(habit_id: string, date: string) {
	return { habit_id, date, deleted_at: null };
}

it("starts on the last closed week and reconciles seven days, registered misses and exclusions", () => {
	const f = facts(
		daily("Ler", {
			exceptions: [
				{ date: sun, kind: "missed" },
				{ date: mon, kind: "excused" },
			],
			lifecycle: {
				end_date: null,
				pauses: [{ start_date: tue, resume_date: "2026-12-09" }],
			},
		})
	);
	f.completions = [done("Ler", sat), done("Ler", next)];
	const review = weeklyReview(f, closed);
	expect(review.week).toMatchObject({ from: sun, end: sat, open: false, next });
	expect(review.days.map((d) => d.score)).toEqual([
		"0/1",
		"—",
		"—",
		"0/1",
		"0/1",
		"0/1",
		"1/1",
	]);
	expect(review.planned).toBe("1 de 5 · 20%");
	expect(review.registeredMisses).toBe(1);
	expect(review.missed).toHaveLength(4);
	expect(review.excused).toMatchObject([{ name: "Ler", date: mon }]);
});

it("keeps today accessible on Sunday with no closed days or future navigation", () => {
	const review = weeklyReview(facts(daily("Ler")), { ...closed, anchor: next });
	expect(review.week).toMatchObject({ from: next, open: true, next: null });
	expect(review.planned).toContain("Ainda não há dias encerrados");
	expect(review.days[0]?.rows).toMatchObject([{ date: next, name: "Ler" }]);
	expect(
		review.days.slice(1).every((day) => day.score === "—" && !day.rows.length)
	).toBe(true);
	expect(review.missed).toEqual([]);
});

it("leaves today's successes and recoveries outside the running totals", () => {
	const f = facts(daily("Ler"), monthly("Pagar", 6));
	f.completions = [done("Ler", sun), done("Ler", tue), done("Pagar", tue)];
	const review = weeklyReview(f, { ...closed, today: tue, anchor: tue });
	expect(review.planned).toBe("1 de 3 · 33%");
	expect(review.recoveries).toEqual([]);
	expect(review.days[2]?.rows).toHaveLength(2);
	expect(review.missed).toHaveLength(2);
});

it("attributes recoveries to completion week without erasing the original failure", () => {
	const f = facts(
		monthly("Antes", 5),
		monthly("Durante", 6),
		monthly("Depois", 12)
	);
	f.completions = [
		done("Antes", sun),
		done("Durante", mon),
		done("Depois", next),
	];
	const options = { ...closed, today: "2026-12-20" };
	const review = weeklyReview(f, { ...options, anchor: mon });
	expect(review.recoveries).toHaveLength(2);
	expect(review.earlierRecoveries).toBe(1);
	expect(review.planned).toBe("0 de 2 · 0%");
	expect(
		review.missed.find((row) => row.date === sat)?.notes.join(" ")
	).toContain("13/12");
	const following = weeklyReview(f, options);
	expect(following.recoveries).toMatchObject([{ name: "Depois", date: next }]);
	expect(following.earlierRecoveries).toBe(1);
});

it("lists only postponements crossing the weekly boundary as moved out", () => {
	const f = facts(monthly("Dentro", 6), monthly("Fora", 12));
	f.reschedules = [
		{ habit_id: "Dentro", from_date: sun, to_date: mon },
		{ habit_id: "Fora", from_date: sat, to_date: next },
	].map((move) => ({
		...move,
		id: move.habit_id,
		sequence: 1,
		created_at: 1,
		updated_at: 1,
		deleted_at: null,
		original_date: move.from_date,
	}));
	const review = weeklyReview(f, closed);
	expect(review.movedOut).toMatchObject([{ habitId: "Fora", date: sat }]);
	expect(review.missed).toMatchObject([{ habitId: "Dentro", date: mon }]);
});

function weekly(id: string): WeeklyRoutine {
	return {
		...base,
		id,
		name: id,
		lifecycle: { end_date: null, pauses: [] },
		revision: 1,
		quick_step: null,
		history: [
			{ id, effective_date: sun, goal: { type: "sessions", target: 1 } },
		],
	};
}
it("keeps partial, inactive and excused goals accessible without diluting a weekly-only score", () => {
	const f = facts();
	f.weeklyRoutines = ["A", "B", "C", "Dispensada", "Parcial", "Inativa"].map(
		weekly
	);
	f.weeklyRoutines[4]!.lifecycle.pauses = [
		{ start_date: mon, resume_date: tue },
	];
	f.weeklyRoutines[5]!.lifecycle.pauses = [
		{ start_date: sun, resume_date: next },
	];
	for (const id of ["A", "B"]) {
		f.weeklyEntries.push({
			delta: 1,
			mutation: {
				type: "weekly.add",
				date: sun,
				amount: 1,
				habit_id: id,
				goal_version_id: id,
				week_start: sun,
				created_at: 1,
				mutation_id: id,
			},
		});
	}
	f.weeklyEntries.push({
		delta: 0,
		mutation: {
			type: "weekly.excuse",
			excused: true,
			expected_revision: 0,
			habit_id: "Dispensada",
			goal_version_id: "Dispensada",
			week_start: sun,
			created_at: 1,
			mutation_id: "excuse",
		},
	});
	const review = weeklyReview(f, closed);
	expect(review.planned).toContain("Sem obrigações diárias");
	expect(review.weekly).toContain("67%");
	expect(review.goals).toHaveLength(6);
	expect(review.goals.filter((g) => g.filter === "excluded")).toHaveLength(3);
	expect(review.missed).toEqual([]);
});

it("never marks a live goal as missed on Saturday even with insufficient distinct days", () => {
	const f = facts();
	const routine = weekly("Correr");
	routine.history[0]!.goal = { type: "days", target: 2 };
	f.weeklyRoutines.push(routine);
	const review = weeklyReview(f, { ...closed, today: sat, anchor: sat });
	expect(review.goals).toMatchObject([
		{ name: "Correr", filter: "excluded", weekly: true },
	]);
	expect(review.goals[0]?.notes.join(" ")).toContain("2 dias");
	expect(review.weekly).not.toContain("0%");
});
