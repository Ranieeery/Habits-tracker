import { MaterialCommunityIcons } from "@expo/vector-icons";
import {
	type CalendarDate,
	type Habit,
	isSupportedSchedule,
} from "@habits/contracts";
import {
	type ManagementItem,
	effectiveDueDate,
	deadlineLabel,
	deadlineOf,
	overdueLabel,
	formatRelativeDate,
	formatSchedule,
	nextOccurrence,
	periodLabel,
	weekdayOf,
	type ScheduleOptions,
} from "@habits/core";
import { useScheduleOptions } from "@/data/hooks.ts";
import { memo, type ReactNode } from "react";
import { Text, View } from "react-native";
import { usePalette } from "@/ui/theme.tsx";
import { CardHeader } from "./card-header.tsx";
import { cardStatus, type CardActions } from "./card-model.ts";
import { weekdayInitial } from "@/lib/format.ts";
import type { IconName } from "@/ui/button.tsx";

const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6] as const;

const TYPE_ICONS: Record<string, IconName> = {
	interval: "repeat",
	monthly_days: "calendar-month-outline",
	once: "pin-outline",
	yearly: "calendar-heart",
	deadline: "calendar-end",
};

/**
 * When the habit happens (DESIGN.md "Cartão de hábito", like the web):
 * weekday habits show D S T Q Q S S with their days lit and a dot under
 * today; other kinds show their icon and summary. Decorative: the card reads
 * the schedule as a sentence.
 */
export function ScheduleStrip({
	habit,
	today,
	muted,
}: {
	habit: Habit;
	today: CalendarDate;
	muted: boolean;
}) {
	const palette = usePalette();
	const { schedule } = habit;
	if (!isSupportedSchedule(schedule)) {
		return (
			<View className="flex-row flex-wrap items-center gap-2">
				<Text className="rounded-sm border border-night-danger px-1 text-xs font-semibold text-night-danger">
					Incompatível
				</Text>
				<Text className="text-xs text-night-muted">
					Atualize o app para ver a repetição.
				</Text>
			</View>
		);
	}
	if (
		schedule.type === "weekdays" &&
		!WEEKDAYS.every((day) => schedule.days.includes(day))
	) {
		const todayWeekday = weekdayOf(today);
		return (
			<View className="flex-row flex-wrap gap-1">
				{WEEKDAYS.map((day) => {
					const on = schedule.days.includes(day);
					return (
						<View key={day} className="items-center gap-0.5">
							<View
								className={`size-6 items-center justify-center rounded-full ${on ? (muted ? "bg-night-surface-overlay" : "bg-night-accent") : "border border-night-border"}`}
							>
								<Text
									maxFontSizeMultiplier={1.2}
									className={`text-[11px] font-bold ${on ? (muted ? "text-night-foreground" : "text-night-accent-on") : "text-night-subtle"}`}
								>
									{weekdayInitial(day)}
								</Text>
							</View>
							<View
								className={`size-1 rounded-full ${day === todayWeekday ? "bg-night-accent-text" : ""}`}
							/>
						</View>
					);
				})}
			</View>
		);
	}
	return (
		<View className="flex-row items-center gap-2">
			<MaterialCommunityIcons
				name={TYPE_ICONS[schedule.type] ?? "calendar"}
				size={16}
				color={muted ? palette.subtle : palette.accent.text}
			/>
			<Text className="flex-1 text-sm text-night-muted">
				{formatSchedule(schedule, { today })}
			</Text>
		</View>
	);
}

/**
 * "Hoje" when it happens today, otherwise when it happens next (2.16.0: on
 * the effective date of a postponed occurrence).
 */
export function nextBadge(
	habit: Habit,
	today: CalendarDate,
	options: ScheduleOptions
) {
	if (habit.archived_at !== null) return null;
	// A task with a deadline (2.13.0): how long is left, or overdue.
	const deadline = deadlineOf(habit.schedule);
	if (deadline) {
		const due =
			effectiveDueDate(habit, options.reschedules) ?? deadline.due_date;
		if (due < today) {
			return {
				today: false,
				text: overdueLabel(due, today).text,
			};
		}
		const label = deadlineLabel(due, today);
		return { today: label.dueToday, text: label.text };
	}
	const next = nextOccurrence(habit, today, options);
	if (next === null) return null;
	return next === today
		? { today: true, text: "Hoje" }
		: { today: false, text: `Próxima: ${formatRelativeDate(next, today)}` };
}

export const HabitCard = memo(function HabitCard({
	management,
	today,
	muted,
	actions,
	onPress,
	children,
}: {
	management: ManagementItem;
	today: CalendarDate;
	muted: boolean;
	actions: CardActions;
	onPress: () => void;
	children?: ReactNode;
}) {
	const { habit, kind: classification } = management;
	const merged = management.occurrences.length > 0;
	const options = useScheduleOptions();
	const supported = isSupportedSchedule(habit.schedule);
	const badge = supported && !muted ? nextBadge(habit, today, options) : null;
	const categoryText = classification
		? classification === "routine"
			? "Rotina"
			: merged
				? "Tarefa unida"
				: "Tarefa"
		: null;
	const scheduleText = supported
		? formatSchedule(habit.schedule, { today })
		: "incompatível com esta versão";

	const period = periodLabel(habit, today);
	const status = cardStatus(management, !!period);
	const archived = actions.archive?.archived;
	const label = [
		habit.name,
		categoryText,
		status,
		badge?.text,
		scheduleText,
		period,
		archived ? "Em Arquivados" : null,
	]
		.filter(Boolean)
		.join(", ");
	return (
		<View className="rounded-xl border border-night-border bg-night-surface">
			<CardHeader
				name={habit.name}
				label={label}
				actions={actions}
				edit={
					management.primaryId === habit.id
						? { label: "Gerenciar hábito", run: onPress }
						: undefined
				}
				onPress={onPress}
				hint={
					management.primaryId !== habit.id
						? "Consultar ocorrências"
						: "Abre para editar ou arquivar"
				}
			>
				<View className="gap-2">
					<View className="flex-row flex-wrap items-center gap-x-2 gap-y-1">
						{categoryText ? (
							<Text className="rounded-full border border-night-border px-2 py-0.5 text-xs text-night-muted">
								{categoryText}
							</Text>
						) : null}
						{status ? (
							<Text
								className={
									management.status === "overdue"
										? "text-xs font-semibold text-night-warning"
										: "text-xs font-semibold text-night-accent-text"
								}
							>
								{status}
							</Text>
						) : null}
						{badge ? (
							<Text
								className={`rounded-full px-2 py-0.5 text-xs ${badge.today ? "bg-night-surface-overlay font-semibold text-night-foreground" : "border border-night-border text-night-muted"}`}
							>
								{badge.text}
							</Text>
						) : null}
					</View>

					<ScheduleStrip habit={habit} today={today} muted={muted} />
					{period ? (
						<Text className="text-sm text-night-accent-text">{period}</Text>
					) : null}
					{archived ? (
						<Text className="text-sm font-semibold text-night-muted">
							Em Arquivados
						</Text>
					) : null}
				</View>
			</CardHeader>
			{children}
		</View>
	);
});
