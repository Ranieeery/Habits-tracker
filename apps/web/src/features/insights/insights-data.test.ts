import { describe, expect, it } from "vitest";
import { insightPeriods } from "./insights-data.ts";

describe("insight periods", () => {
	it("uses equal trailing periods ending yesterday across years", () => {
		const result = insightPeriods(
			[
				{ date: "2025-12-31", completed: 1, possible: 1 },
				{ date: "2026-01-01", completed: 0, possible: 1 },
				{ date: "2026-01-02", completed: 1, possible: 1 },
			],
			"2026-01-02",
			4
		);
		expect(result.from).toBe("2025-12-05");
		expect(result.to).toBe("2026-01-01");
		expect(result.previousFrom).toBe("2025-11-07");
		expect(result.current).toMatchObject({ completed: 1, possible: 2 });
		expect(result.previous.possible).toBe(0);
	});
});

it("invalidates insights facts with other summaries", async () => {
	const { QueryClient } = await import("@tanstack/react-query");
	const { invalidateHabitData, queryKeys } = await import("@/lib/queries.ts");
	const client = new QueryClient();
	const key = [...queryKeys.summaries, "insights", "2026-10-09"];
	client.setQueryData(key, {});
	await invalidateHabitData(client);
	expect(client.getQueryState(key)?.isInvalidated).toBe(true);
});
