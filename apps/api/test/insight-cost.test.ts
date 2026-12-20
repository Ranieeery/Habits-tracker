import {
	GOAL_VERSION_HEADER,
	SCHEDULE_VERSION_HEADER,
	WEEKLY_VERSION_HEADER,
	InsightRangeResponse,
} from "@habits/contracts";
import { env } from "cloudflare:workers";
import { beforeEach, it, expect } from "vitest";
import { createApp } from "../src/app.ts";
import { chunk, columnCount } from "../src/db/chunk.ts";
import { toCompletionRow, toHabitRow } from "../src/db/records.ts";
import { habits, completions } from "../src/db/schema.ts";
import { log } from "../src/lib/log.ts";
import { createUser, makeApi, resetDb, db } from "./helpers.ts";

beforeEach(resetDb);

it("bounds the annual reads per page and lists habits without per-item requests", async () => {
	const now = "2027-01-10T15:00:00Z";
	const owner = await createUser(
		makeApi(now, { ALLOW_SIGNUP: "true" }),
		"annual@example.com"
	);
	const headers = {
		...owner.auth(),
		[GOAL_VERSION_HEADER]: "1",
		[WEEKLY_VERSION_HEADER]: "1",
		[SCHEDULE_VERSION_HEADER]: "3",
	};
	const rows = Array.from({ length: 120 }, (_, i) =>
		toHabitRow(owner.id, {
			id: crypto.randomUUID(),
			name: "Rotina " + i,
			description: "",
			schedule: { type: "weekdays", days: [0, 1, 2, 3, 4, 5, 6] },
			start_date: "2022-01-01",
			archived_at: null,
			deleted_at: null,
			sort_key: "a0",
			created_at: 1,
			updated_at: 1,
		})
	);
	for (const group of chunk(rows, columnCount(habits)))
		await db.insert(habits).values(group);
	const marks = rows.flatMap((row) =>
		[2022, 2023, 2024, 2025, 2026].flatMap((year) =>
			["-04-10", "-10-10"].map((day) =>
				toCompletionRow(owner.id, {
					id: crypto.randomUUID(),
					habit_id: row.id,
					date: year + day,
					completed_at: 1,
					created_at: 1,
					updated_at: 1,
					deleted_at: null,
				})
			)
		)
	);
	for (const group of chunk(marks, columnCount(completions)))
		await db.insert(completions).values(group);

	// Count D1 bindings including authentication and settings. A batch's
	// individual statements each bind separately. Never retain SQL or values.
	let count = 0,
		peakParams = 0;
	const monitored = new Proxy(env.DB, {
		get(target, key) {
			if (key === "prepare")
				return (sql: string) => {
					const statement = target.prepare(sql);
					return new Proxy(statement, {
						get(st, method) {
							if (method === "bind")
								return (...args: unknown[]) => {
									count++;
									peakParams = Math.max(peakParams, args.length);
									return st.bind(...args);
								};
							const value = Reflect.get(st, method, st);
							return typeof value === "function" ? value.bind(st) : value;
						},
					});
				};
			const value = Reflect.get(target, key, target);
			return typeof value === "function" ? value.bind(target) : value;
		},
	});
	const app = createApp({ now: () => Date.parse(now) });
	async function measure(route: string, range: boolean) {
		let bytes = 0,
			requests = 0,
			peakStatements = 0,
			total = 0,
			names = 0,
			completed = 0;
		let cursor: string | undefined;
		peakParams = 0;
		do {
			count = 0;
			const response = await app.request(
				"http://localhost/v1/" + route + (cursor ? "&cursor=" + cursor : ""),
				{ headers },
				{ ...env, DB: monitored }
			);
			expect(response.status).toBe(200);
			const body = await response.text();
			bytes += new TextEncoder().encode(body).length;
			requests++;
			total += count;
			peakStatements = Math.max(peakStatements, count);
			if (range) {
				const page = InsightRangeResponse.parse(JSON.parse(body));
				names += page.facts.habits.length;
				completed += page.facts.completions.length;
				cursor = page.cursor;
				expect(!!cursor).toBe(page.has_more);
			} else {
				names = (JSON.parse(body) as { habits: unknown[] }).habits.length;
			}
		} while (cursor && requests < 25);
		expect(cursor).toBeUndefined();
		expect(names).toBe(rows.length);
		expect(peakParams).toBeGreaterThan(0);
		expect(peakParams).toBeLessThanOrEqual(100);
		expect(peakStatements).toBeLessThanOrEqual(50);
		if (range) {
			expect(completed).toBeGreaterThanOrEqual(240);
			expect(requests).toBe(Math.ceil((names + completed) / 100));
			expect(peakStatements).toBeGreaterThanOrEqual(9);
		}
		return {
			bytes,
			requests,
			total,
			peakStatements,
			peakParams,
			names,
			completed,
		};
	}
	log.info("test_habit_list_cost", await measure("habits", false));
	for (const year of [2026, 2025]) {
		const stats = await measure(
			"insights/range?from=" + year + "-01-01&to=" + year + "-12-31",
			true
		);
		log.info("test_annual_read_cost", { year, ...stats });
	}
}, 20000);
