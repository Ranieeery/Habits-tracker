import { insightBounds, insightReviewWeek } from "./insight-periods.ts";

// Relative selections follow the account clock. Explicit older weeks stay put.
export function reviewPeriod(today: string, selection?: string) {
	const anchor =
		selection === "current" || (selection && selection > today)
			? today
			: selection;
	const week = insightReviewWeek(today, anchor);
	return {
		week,
		current: { from: week.from, to: week.readThrough },
		previous: insightBounds({ from: week.previous, to: week.from }, today)
			? week.previous
			: null,
		next:
			week.next &&
			(week.next === insightReviewWeek(today, today).from
				? "current"
				: week.next),
	};
}
