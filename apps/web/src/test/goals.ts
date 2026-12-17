import {
	GoalPushRequest,
	type GoalPullResponse,
	type GoalProgressEntry,
} from "@habits/contracts";

/** A small protocol fixture for UI tests. A repeated id never changes the balance. */
export function goalRoutes(
	initial: GoalPullResponse["states"] = [],
	initialEntries: GoalProgressEntry[] = []
) {
	const states = structuredClone(initial);
	const entries = structuredClone(initialEntries);
	const receipts = new Set(entries.map((e) => e.mutation.mutation_id));
	let seq = 1;
	return {
		"GET /v1/sync/goals/pull": (request: Request) => {
			const cursor = new URL(request.url).searchParams.get("cursor");
			const current = cursor === "g" + seq;
			return Response.json({
				protocol: 1,
				goal_version: 1,
				cursor: "g" + seq,
				has_more: false,
				facts_seq: seq,
				states: current ? [] : states,
				entries: current ? [] : entries,
				reset: !!cursor && !current,
			} satisfies GoalPullResponse);
		},
		"POST /v1/sync/goals/push": async (request: Request) => {
			const { mutation: m } = GoalPushRequest.parse(await request.json());
			const duplicate = receipts.has(m.mutation_id);
			if (!duplicate) {
				receipts.add(m.mutation_id);
				seq++;
				let state = states.find((s) => s.habit_id === m.habit_id);
				if (!state) {
					state = { habit_id: m.habit_id, revision: 0, history: [] };
					states.push(state);
				}
				state.revision++;
				if (m.type === "goal.set") {
					state.history = state.history.filter(
						(v) => v.effective_date < m.version.effective_date
					);
					state.history.push(m.version);
				} else {
					const delta =
						m.type === "progress.add"
							? m.amount
							: m.type === "progress.correct"
								? m.total - m.expected_total
								: -(
										entries.find((e) => e.mutation.mutation_id === m.entry_id)
											?.delta ?? 0
									);
					entries.push({ mutation: m, delta });
				}
			}
			return Response.json({
				protocol: 1,
				goal_version: 1,
				mutation_id: m.mutation_id,
				status: duplicate ? "duplicate" : "applied",
			});
		},
	};
}
