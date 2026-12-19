import {
	GOAL_QUANTITY_SCALE,
	WeeklyGoal,
	WeeklyMutation,
	type WeeklyRoutine,
	type WeeklyUpdateMutation,
	type RoutineLifecycle,
} from "@habits/contracts";
import { isCalendarDate, startOfWeek } from "./dates.ts";
import { parseGoalDuration, parseGoalQuantity, goalValue } from "./goal.ts";
import { pauseRoutine, resumeRoutine, setRoutineEnd } from "./lifecycle.ts";
import {
	weeklyPeriod,
	weeklyGoalEditDate,
	weeklyVersionAt,
} from "./weekly-period.ts";
import { createWeeklyRoutine, updateWeeklyRoutine } from "./weekly-routine.ts";

export function weeklyValue(value: number, goal: WeeklyGoal) {
	switch (goal.type) {
		case "days":
			return value + (value === 1 ? " dia" : " dias");
		case "sessions":
			return value + (value === 1 ? " sessão" : " sessões");
		case "duration":
			return value < 60
				? value + " min"
				: Math.floor(value / 60) +
						" h" +
						(value % 60 ? " " + (value % 60) + " min" : "");
		default:
			return goalValue(value, goal);
	}
}

export function weeklyInput(
	goal: Pick<WeeklyGoal, "type">,
	text: string,
	hours = ""
) {
	if (goal.type === "quantity") return parseGoalQuantity(text);
	if (goal.type === "duration") return parseGoalDuration(hours, text);
	return /^\d+$/.test(text.trim()) && Number.isSafeInteger(Number(text))
		? Number(text)
		: null;
}

export interface WeeklyDraft {
	type: WeeklyGoal["type"];
	target: string;
	hours: string;
	step: string;
	stepHours: string;
	unit: string;
}

function decimal(n: number) {
	const fraction = String(n % GOAL_QUANTITY_SCALE)
		.padStart(3, "0")
		.replace(/0+$/, "");
	return (
		String(Math.floor(n / GOAL_QUANTITY_SCALE)) +
		(fraction ? "," + fraction : "")
	);
}

export function weeklyDraft(
	goal: WeeklyGoal = { type: "days", target: 3 }
): WeeklyDraft {
	const step = "step" in goal ? goal.step : 1;
	const duration = goal.type === "duration";
	return {
		type: goal.type,
		target:
			goal.type === "quantity"
				? decimal(goal.target)
				: String(duration ? goal.target % 60 : goal.target),
		hours:
			duration && goal.target >= 60 ? String(Math.floor(goal.target / 60)) : "",
		step: goal.type === "quantity" ? decimal(step) : String(step),
		stepHours: "",
		unit: goal.type === "quantity" ? goal.unit : "",
	};
}

export function parseWeeklyDraft(draft: WeeklyDraft): WeeklyGoal | null {
	const target = weeklyInput(draft, draft.target, draft.hours);
	const step = weeklyInput(draft, draft.step, draft.stepHours);
	const parsed = WeeklyGoal.safeParse({
		type: draft.type,
		target,
		...(draft.type === "quantity"
			? { unit: draft.unit, step }
			: draft.type === "duration"
				? { step }
				: {}),
	});
	return parsed.success ? parsed.data : null;
}

export function weeklyEditGoal(routine: WeeklyRoutine): WeeklyGoal {
	const { goal, id } = routine.history.at(-1)!;
	return "step" in goal &&
		routine.quick_step_version_id === id &&
		routine.quick_step !== null
		? { ...goal, step: routine.quick_step }
		: goal;
}

export interface WeeklyFormInput {
	habit_id: string;
	name: string;
	description?: string;
	sort_key?: string;
	start_date: string;
	lifecycle?: RoutineLifecycle;
	goal: WeeklyGoal;
}

export function weeklyMutations(
	input: WeeklyFormInput,
	routine: WeeklyRoutine | null,
	today: string,
	newId: () => string,
	now: number
): WeeklyMutation[] | null {
	const { habit_id, start_date, goal, lifecycle, description, name, sort_key } =
		input;
	const identity = () => ({ habit_id, mutation_id: newId(), created_at: now });
	if (!isCalendarDate(start_date)) return null;
	if (!routine) {
		const result = WeeklyMutation.safeParse({
			...identity(),
			type: "weekly.create",
			name,
			description,
			sort_key: sort_key || undefined,
			lifecycle,
			start_date,
			version: { goal, id: newId(), effective_date: startOfWeek(start_date) },
		});
		return result.success &&
			result.data.type === "weekly.create" &&
			createWeeklyRoutine(result.data, today, now)
			? [result.data]
			: null;
	}
	if (habit_id !== routine.id || start_date !== routine.start_date) return null;
	const changes: WeeklyUpdateMutation["changes"] = {};
	if (name.trim() !== routine.name) changes.name = name;
	if (description !== undefined && description !== routine.description)
		changes.description = description;
	if (sort_key && sort_key !== routine.sort_key) changes.sort_key = sort_key;
	if (
		lifecycle &&
		JSON.stringify(lifecycle) !== JSON.stringify(routine.lifecycle)
	)
		changes.lifecycle = lifecycle;
	const previous = weeklyEditGoal(routine);
	const last = routine.history.at(-1)!;
	const changed =
		previous.type !== goal.type ||
		previous.target !== goal.target ||
		(previous.type === "quantity" &&
			goal.type === "quantity" &&
			previous.unit !== goal.unit);
	if (
		!changed &&
		"step" in previous &&
		"step" in goal &&
		previous.step !== goal.step
	) {
		if (
			(weeklyVersionAt(routine.history, today) ?? routine.history[0])?.id !==
			last.id
		)
			return null;
		changes.quick_step = goal.step;
	}
	const mutations: WeeklyMutation[] = [];
	let next = routine;
	if (Object.keys(changes).length) {
		const result = WeeklyMutation.safeParse({
			...identity(),
			type: "weekly.update",
			expected_revision: routine.revision,
			changes,
		});
		if (!result.success || result.data.type !== "weekly.update") return null;
		const updated = updateWeeklyRoutine(routine, result.data, today);
		if (!updated) return null;
		next = updated;
		mutations.push(result.data);
	}
	if (changed) {
		const effective_date = weeklyGoalEditDate(next, next.history, today);
		if (!effective_date || effective_date < last.effective_date) return null;
		const result = WeeklyMutation.safeParse({
			...identity(),
			type: "weekly.set",
			expected_version_id: last.id,
			version: { id: newId(), effective_date, goal },
		});
		if (!result.success) return null;
		mutations.push(result.data);
	}
	return mutations;
}

export function weeklyLifecycle(
	routine: WeeklyRoutine,
	today: string,
	command: string
): RoutineLifecycle | null {
	try {
		if (command === "resume") return resumeRoutine(routine, today);
		if (command === "end") return setRoutineEnd(routine, today, today);
		return pauseRoutine(routine, today, command);
	} catch (error) {
		if (error instanceof RangeError) return null;
		throw error;
	}
}

/** A pause can split only the first and last weeks. Whole inactive weeks
 * between the boundaries do not enter the success rate either. */
export function weeklyPartialStarts(
	routine: WeeklyRoutine,
	lifecycle: RoutineLifecycle,
	today: string,
	command: string
) {
	const last = command === "end" || command === "resume" ? today : command;
	return [...new Set([startOfWeek(today), startOfWeek(last)])].filter(
		(start) => weeklyPeriod({ ...routine, lifecycle }, start).kind === "partial"
	);
}
