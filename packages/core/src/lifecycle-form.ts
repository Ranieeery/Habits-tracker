import type {
	CalendarDate,
	Habit,
	RoutineLifecycle,
	UpdateHabitRequest,
} from "@habits/contracts";
import { formatDayMonthYear } from "./schedule-text.ts";
import { routineStatus, setRoutineEnd } from "./lifecycle.ts";

export type EndDraft = {
	mode: "open" | "date" | "duration";
	date: string;
	days: string;
};

export function initialEnd(lifecycle?: RoutineLifecycle): EndDraft {
	const date = lifecycle?.end_date ?? "";
	return { mode: date ? "date" : "open", date, days: "" };
}

export type LifecycleChange = Pick<
	UpdateHabitRequest,
	"lifecycle" | "expected_lifecycle"
>;

/** Keep the version the form opened with, even if a sync updates its props. */
export function formLifecycle(
	draft: EndDraft,
	initial: RoutineLifecycle | undefined,
	start: CalendarDate,
	today: CalendarDate,
	task: boolean
): { changes: LifecycleChange; error?: string } {
	if (task) {
		return {
			changes:
				initial && (initial.end_date !== null || initial.pauses.length > 0)
					? {
							lifecycle: { end_date: null, pauses: [] },
							expected_lifecycle: initial,
						}
					: {},
		};
	}
	const end =
		draft.mode === "open"
			? null
			: draft.mode === "date"
				? draft.date
				: { days: /^\d+$/.test(draft.days) ? Number(draft.days) : 0 };
	try {
		const lifecycle = setRoutineEnd(
			{ start_date: start, lifecycle: initial },
			end,
			today
		);
		return {
			changes:
				!initial?.cancelled &&
				lifecycle.end_date === (initial?.end_date ?? null)
					? {}
					: {
							lifecycle,
							expected_lifecycle: initial ?? null,
						},
		};
	} catch (error) {
		if (!(error instanceof RangeError)) throw error;
		return {
			changes: {},
			error:
				draft.mode === "duration"
					? "Informe uma duração válida em dias inteiros, a partir de 1."
					: "Escolha o último dia a partir do início da rotina.",
		};
	}
}

export function periodLabel(habit: Habit, today: CalendarDate) {
	const status = routineStatus(habit, today);
	const end = habit.lifecycle?.end_date;
	if (status === "ended" && end)
		return `Encerrada em ${formatDayMonthYear(end)}`;
	if (status === "paused") {
		const pause = habit.lifecycle?.pauses.find(
			(p) => p.start_date <= today && today < p.resume_date
		);
		if (pause)
			return end && end < pause.resume_date
				? `Pausada até o término em ${formatDayMonthYear(end)}`
				: `Pausada · Retoma em ${formatDayMonthYear(pause.resume_date)}`;
	}
	return status && end ? `Até ${formatDayMonthYear(end)}` : null;
}
