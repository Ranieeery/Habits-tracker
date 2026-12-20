import type { InsightFacts } from "@habits/contracts";
import { eachDay } from "./dates.ts";
import {
	dailyInsightRow,
	weeklyInsightRow,
	type InsightDetailRow,
} from "./insight-detail.ts";
import {
	insightMetrics,
	type InsightMetrics,
	type InsightOccurrence,
} from "./insight-metrics.ts";
import { insightReviewWeek } from "./insight-periods.ts";
import { weeklyValue } from "./weekly-form.ts";

export interface ReviewRow extends InsightDetailRow {
	habitId: string;
	name: string;
}

function score(
	{ completed, possible, ratio }: InsightMetrics["planned"],
	empty: string
) {
	return ratio === null
		? empty
		: completed + " de " + possible + " · " + Math.round(ratio * 100) + "%";
}

/** One local Sunday through Saturday. Today's rows remain accessible but do
 * not contribute to any closed-day subtotal, even when already completed. */
export function weeklyReview(
	facts: InsightFacts,
	{
		today,
		timeZone,
		anchor,
	}: { today: string; timeZone: string; anchor?: string }
) {
	const week = insightReviewWeek(today, anchor);
	const metrics = insightMetrics(facts, {
		today,
		timeZone,
		from: week.from,
		to: week.readThrough,
	});
	const names = new Map(
		[...facts.habits, ...facts.weeklyRoutines].map((h) => [h.id, h.name])
	);
	const daily = (item: InsightOccurrence): ReviewRow => ({
		...dailyInsightRow(item, today),
		habitId: item.habitId,
		name: names.get(item.habitId)!,
	});
	const days = eachDay(week.from, week.end).map((date, index) => {
		const rate = metrics.days[index]?.planned;
		return {
			date,
			score:
				date < today && rate?.possible
					? rate.completed + "/" + rate.possible
					: "—",
			rows: metrics.occurrences.filter((item) => item.date === date).map(daily),
		};
	});
	const closed = metrics.occurrences.filter((item) => item.date < today);
	const missed = closed.filter((item) => item.counted && !item.done);
	const goals = metrics.weeks.map((item): ReviewRow => {
		const row = weeklyInsightRow(item);
		const { summary, goal, habitId } = item;
		if (
			summary.phase === "open" &&
			!summary.excused &&
			summary.kind !== "inactive" &&
			summary.remaining
		) {
			row.notes.push("Restante · " + weeklyValue(summary.remaining, goal));
			const days = summary.opportunities;
			row.notes.push(
				days === 0
					? "Sem dias disponíveis"
					: days === 1
						? "1 dia disponível"
						: days + " dias disponíveis"
			);
		}
		return { ...row, habitId, name: names.get(habitId)! };
	});
	return {
		week,
		planned: score(
			metrics.planned,
			week.closed ? "Sem obrigações diárias" : "Ainda não há dias encerrados"
		),
		weekly: score(
			metrics.weekly,
			goals.length
				? week.open
					? "Em andamento"
					: "Sem metas elegíveis"
				: "Sem metas semanais"
		),
		days,
		missed: missed.map(daily),
		registeredMisses: missed.filter((item) => item.status === "missed").length,
		recoveries: metrics.recoveries.map(daily),
		earlierRecoveries: metrics.recoveries.filter(
			(item) => item.dueDate < week.from
		).length,
		excused: closed.filter((item) => item.status === "excused").map(daily),
		movedOut: closed
			.filter(
				(item) =>
					item.status === "postponed" && item.movedTo && item.movedTo > week.end
			)
			.map(daily),
		goals,
	};
}
