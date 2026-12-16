import { exceptionAt } from "./exception.ts";
import {
	type CalendarDate,
	type DayResponse,
	type DesktopHabitClassification,
	type DesktopOrganization,
	type Habit,
	isSupportedSchedule,
} from "@habits/contracts";
import {
	activeMerges,
	habitClassification,
	matchesHabitName,
} from "./organization.ts";
import { routineStatus } from "./lifecycle.ts";
import { overdueOccurrence } from "./overdue.ts";
import { moveFrom } from "./reschedule-index.ts";
import type { ScheduleOptions } from "./schedule.ts";

export const managementLabels = {
	scheduled: "Programada",
	active: "Em andamento",
	paused: "Pausada",
	overdue: "Atrasada",
	completed: "Concluída",
	cancelled: "Cancelada",
	expired: "Expirada",
	excused: "Dispensada",
	missed: "Falta registrada",
	ended: "Encerrada",
	archived: "Arquivada",
	linked: "Vinculada",
} as const;
export type ManagementStatus = keyof typeof managementLabels;
export const historyStatuses: readonly ManagementStatus[] = [
	"completed",
	"cancelled",
	"expired",
	"excused",
	"missed",
	"ended",
	"archived",
	"linked",
];
export interface ManagementItem {
	habit: Habit;
	primaryId: string;
	kind: DesktopHabitClassification | null;
	status: ManagementStatus;
	completedOn?: CalendarDate;
	/** Flat, including the representative. Empty for a single record. */
	occurrences: ManagementItem[];
}

interface ManagementInput {
	habits: readonly Habit[];
	firsts: Readonly<Record<string, CalendarDate | undefined>>;
	today: CalendarDate;
	day?: DayResponse;
	organization?: DesktopOrganization;
	options: ScheduleOptions;
}

/** Scheduling determines actionability. A manual category changes only filtering. */
export function managementLists({
	habits,
	firsts,
	today,
	day,
	organization,
	options,
}: ManagementInput) {
	const current = day?.date === today ? day : undefined;
	const checked = new Set(current?.completed_habit_ids);
	const overdue = new Set<string>();
	for (const entry of current?.overdue ?? []) {
		if (entry.completed_today) checked.add(entry.habit.id);
		else overdue.add(entry.habit.id);
	}
	for (const entry of current?.deadline ?? [])
		if (entry.completed_today) checked.add(entry.habit.id);

	function statusOf(
		habit: Habit,
		completedOn: CalendarDate | undefined
	): ManagementStatus {
		if (habit.archived_at !== null)
			return habit.lifecycle?.cancelled ? "cancelled" : "archived";
		const { schedule, id } = habit;
		const routine = routineStatus(habit, today);
		if (routine)
			return routine === "active" && overdue.has(id) ? "overdue" : routine;
		if (
			!isSupportedSchedule(schedule) ||
			(schedule.type !== "once" && schedule.type !== "deadline")
		)
			return "active";
		if (completedOn) return "completed";
		if (overdue.has(id)) return "overdue";
		if (today < habit.start_date) return "scheduled";
		const nominal =
			schedule.type === "once" ? schedule.date : schedule.due_date;
		const move = moveFrom(habit, nominal, options.reschedules);
		if (move?.settledEarly) return "completed";
		const due = move?.effective ?? nominal;
		const exception = exceptionAt(habit, due);
		if (exception) return exception.kind;
		if (due >= today)
			return schedule.type === "once" && due > today ? "scheduled" : "active";
		// While Today is loading, apply its exact task window, including the creation cutoff.
		if (
			!current?.overdue &&
			overdueOccurrence(habit, new Set(), today, options)
		)
			return "overdue";
		return "expired";
	}

	const live = habits.filter((h) => h.deleted_at === null);
	const merges = activeMerges(live, organization?.merges ?? []);
	const primaryById = new Map<string, string>();
	for (const m of merges)
		for (const id of m.sourceIds) primaryById.set(id, m.primaryId);
	const items = new Map<string, ManagementItem>();
	for (const habit of live) {
		const { id, schedule } = habit;
		const primaryId = primaryById.get(id) ?? id;
		const first = firsts[id];
		const task = habitClassification(habit) === "task";
		const valid =
			first &&
			first <= today &&
			!(
				isSupportedSchedule(schedule) &&
				schedule.type === "once" &&
				first < schedule.date
			);
		const completedOn = task
			? valid
				? first
				: checked.has(id)
					? today
					: undefined
			: undefined;
		const status = statusOf(habit, completedOn);
		items.set(id, {
			habit,
			primaryId,
			kind:
				primaryId !== id ? "task" : habitClassification(habit, organization),
			status:
				primaryId !== id && !historyStatuses.includes(status)
					? "linked"
					: status,
			...(completedOn && { completedOn }),
			occurrences: [],
		});
	}
	const groups = new Map(merges.map((m) => [m.primaryId, m.sourceIds]));
	const active: ManagementItem[] = [];
	const history: ManagementItem[] = [];
	for (const item of items.values()) {
		if (item.habit.id !== item.primaryId) continue;
		const sources = (groups.get(item.primaryId) ?? []).flatMap(
			(id) => items.get(id) ?? []
		);
		const card = sources.length
			? { ...item, occurrences: [item, ...sources] }
			: item;
		if (historyStatuses.includes(item.status)) history.push(card);
		else {
			active.push(card);
			// The live primary is actionable only in Active. Its previous records
			// remain discoverable in History without duplicating the current task.
			const previous = sources[0];
			if (previous) history.push({ ...previous, occurrences: sources });
		}
	}
	return { active, history };
}

/** The whole history card follows its primary, even while the primary is active.
 * An explicit false brings a legacy archive back to General without reactivation. */
export function isHistoryArchived(
	item: ManagementItem,
	placements?: Readonly<Record<string, boolean>>
): boolean {
	return placements?.[item.primaryId] ?? item.status === "archived";
}

export function filterManagementHistory(
	history: readonly ManagementItem[],
	{
		search,
		kind,
		status,
		archived,
		placements,
	}: {
		search: string;
		kind: DesktopHabitClassification | null;
		status: ManagementStatus | null;
		archived?: boolean;
		placements?: Readonly<Record<string, boolean>>;
	}
): ManagementItem[] {
	const matches = (item: ManagementItem) =>
		(!kind || item.kind === kind) &&
		(!status || item.status === status) &&
		matchesHabitName(item.habit.name, search);
	const globalSearch = search.trim().length > 0;
	return history.filter((item) => {
		if (
			!globalSearch &&
			archived !== undefined &&
			isHistoryArchived(item, placements) !== archived
		)
			return false;
		return item.occurrences.length
			? item.occurrences.some(matches)
			: matches(item);
	});
}
