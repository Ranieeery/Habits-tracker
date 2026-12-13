import { FocusPressable } from "@/ui/focus-pressable.tsx";
import type { CalendarDate } from "@habits/contracts";
import {
	addMonths,
	formatDayMonthYear,
	isMonthBefore,
	monthGrid,
	monthOf,
	monthTitle,
	WEEKDAY_SHORT_NAMES,
} from "@habits/core";
import { useState } from "react";
import { Text, View } from "react-native";
import { capitalizeFirst } from "@/lib/format.ts";
import { IconButton } from "./button.tsx";
import { FieldError } from "./text-field.tsx";

/**
 * Inline month calendar (no native picker: 2.2.0 needs no new build). Dates
 * before `min` are disabled; each day is a 44 dp target with its full date
 * as the accessibility label.
 */
const monthIndex = ({ year, month }: { year: number; month: number }) =>
	year * 12 + month;

export function DatePicker({
	label,
	value,
	min,
	max,
	today,
	error,
	onChange,
	onSelectToday,
}: {
	label: string;
	value: CalendarDate | "";
	min: CalendarDate;
	/** Latest date that can be picked (2.13.0: a task's due date). */
	max?: CalendarDate;
	/** Account's today date: marks today's cell and shows a "Hoje" shortcut. */
	today?: CalendarDate;
	error?: string;
	onChange: (date: CalendarDate) => void;
	onSelectToday?: () => void;
}) {
	const [shown, setShown] = useState(() => monthOf(value || min));
	const previous = addMonths(shown, -1);
	const weeks = monthGrid(shown);
	const todayDisabled =
		today !== undefined && (today < min || (max !== undefined && today > max));

	return (
		<View className="gap-2">
			<Text className="text-sm font-semibold text-night-foreground">
				{label}
				{value ? `: ${formatDayMonthYear(value)}` : ""}
			</Text>
			<View className="gap-1 rounded-xl border border-night-border bg-night-surface p-2">
				<View className="flex-row items-center justify-between">
					<IconButton
						icon="chevron-left"
						label="Mês anterior"
						disabled={isMonthBefore(previous, min)}
						onPress={() => setShown(previous)}
					/>
					<Text
						accessibilityRole="header"
						accessibilityLiveRegion="polite"
						className="text-base font-semibold text-night-foreground"
					>
						{capitalizeFirst(monthTitle(shown))}
					</Text>
					<IconButton
						icon="chevron-right"
						label="Próximo mês"
						disabled={
							max !== undefined &&
							monthIndex(addMonths(shown, 1)) > monthIndex(monthOf(max))
						}
						onPress={() => setShown(addMonths(shown, 1))}
					/>
				</View>
				<View
					className="flex-row"
					importantForAccessibility="no-hide-descendants"
				>
					{WEEKDAY_SHORT_NAMES.map((name) => (
						<Text
							key={name}
							className="flex-1 text-center text-xs font-semibold text-night-muted"
						>
							{name.charAt(0).toUpperCase()}
						</Text>
					))}
				</View>
				{weeks.map((week, index) => (
					<View key={index} className="flex-row">
						{week.map((date, day) =>
							date === null ? (
								<View key={day} className="min-h-touch flex-1" />
							) : (
								<DayCell
									key={date}
									date={date}
									selected={date === value}
									isToday={today !== undefined && date === today}
									disabled={date < min || (max !== undefined && date > max)}
									onPress={() => onChange(date)}
								/>
							)
						)}
					</View>
				))}
				{today !== undefined ? (
					<View className="mt-1 border-t border-night-border pt-1">
						<FocusPressable
							accessibilityRole="button"
							accessibilityLabel="Hoje"
							accessibilityState={{ disabled: todayDisabled }}
							disabled={todayDisabled}
							onPress={() => {
								setShown(monthOf(today));
								onChange(today);
								onSelectToday?.();
							}}
							className={`min-h-touch items-center justify-center rounded-md active:bg-night-surface-raised ${todayDisabled ? "opacity-40" : ""}`}
						>
							<Text
								className={`text-base font-semibold ${todayDisabled ? "text-night-subtle" : "text-night-accent-text"}`}
							>
								Hoje
							</Text>
						</FocusPressable>
					</View>
				) : null}
			</View>
			<FieldError>{error}</FieldError>
		</View>
	);
}

function DayCell({
	date,
	selected,
	isToday,
	disabled,
	onPress,
}: {
	date: CalendarDate;
	selected: boolean;
	isToday: boolean;
	disabled: boolean;
	onPress: () => void;
}) {
	return (
		<FocusPressable
			accessibilityRole="button"
			accessibilityLabel={formatDayMonthYear(date)}
			accessibilityState={{ selected, disabled }}
			disabled={disabled}
			onPress={onPress}
			className={`min-h-touch flex-1 items-center justify-center rounded-md ${
				selected
					? "bg-night-accent"
					: isToday
						? "border border-night-foreground/50 active:bg-night-surface-raised"
						: "active:bg-night-surface-raised"
			} ${disabled ? "opacity-30" : ""}`}
		>
			<Text
				style={{ fontVariant: ["tabular-nums"] }}
				className={`text-base ${
					selected
						? "font-bold text-night-accent-on"
						: disabled
							? "text-night-subtle"
							: "text-night-foreground"
				}`}
			>
				{Number(date.slice(8))}
			</Text>
		</FocusPressable>
	);
}
