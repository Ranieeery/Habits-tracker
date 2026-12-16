import { MaterialCommunityIcons } from "@expo/vector-icons";
import {
	parseDescription,
	formatSchedule,
	historyStatuses,
	managementLabels,
	type ManagementItem,
	type ManagementStatus,
} from "@habits/core";
import { DescriptionText } from "@/ui/description-text.tsx";
import { useState } from "react";
import { FlatList, Text, TextInput, View } from "react-native";
import { formatFullDate } from "@/lib/format.ts";
import { usePalette } from "@/ui/theme.tsx";
import { BottomSheet } from "@/ui/bottom-sheet.tsx";
import { Button, IconButton } from "@/ui/button.tsx";
import { Choice } from "@/ui/choice.tsx";
import { PressableScale } from "@/ui/pressable-scale.tsx";

export type HistoryFilters = {
	search: string;
	kind: ManagementItem["kind"];
	status: ManagementStatus | null;
};
export const NO_FILTERS: HistoryFilters = {
	search: "",
	kind: null,
	status: null,
};

const kinds = [
	{ value: null, label: "Todos" },
	{ value: "task", label: "Tarefas" },
	{ value: "routine", label: "Rotinas" },
] as const;

export function HistorySearch({
	expanded,
	onExpandedChange,
	filters,
	onChange,
	count,
}: {
	expanded: boolean;
	onExpandedChange: (expanded: boolean) => void;
	filters: HistoryFilters;
	onChange: (next: HistoryFilters) => void;
	count: number;
}) {
	const palette = usePalette();
	const [searchFocused, setSearchFocused] = useState(false);

	const { kind, status, search } = filters;
	const active = [
		kinds.find((option) => kind && option.value === kind)?.label,
		status && managementLabels[status],
	]
		.filter(Boolean)
		.join(" · ");
	return (
		<View className="gap-2">
			<View
				className={`min-h-touch flex-row items-center gap-2 rounded-md border-2 bg-night-surface pl-3 ${searchFocused ? "border-night-accent-text" : "border-night-border-control"}`}
			>
				<MaterialCommunityIcons
					name="magnify"
					size={20}
					color={palette.muted}
				/>
				<TextInput
					onFocus={() => setSearchFocused(true)}
					onBlur={() => setSearchFocused(false)}
					value={search}
					onChangeText={(value) => onChange({ ...filters, search: value })}
					placeholder="Buscar por nome"
					accessibilityLabel="Buscar por nome no histórico"
					placeholderTextColor={palette.muted}
					selectionColor={palette.accent.text}
					cursorColor={palette.accent.text}
					autoCorrect={false}
					returnKeyType="search"
					className="min-h-touch flex-1 py-2 text-base text-night-foreground"
				/>
				{search.length > 0 ? (
					<IconButton
						icon="close-circle"
						label="Limpar busca"
						onPress={() => onChange({ ...filters, search: "" })}
					/>
				) : null}
			</View>
			<View className="flex-row flex-wrap items-center justify-between gap-1">
				<PressableScale
					accessibilityRole="button"
					accessibilityState={{ expanded }}
					onPress={() => onExpandedChange(!expanded)}
					className="min-h-touch flex-row items-center gap-2 rounded-md px-2 active:bg-night-surface-raised"
				>
					<MaterialCommunityIcons
						name="filter-variant"
						size={19}
						color={palette.accent.text}
					/>
					<Text className="shrink text-sm font-semibold text-night-accent-text">
						{active || "Filtros"}
					</Text>
					<MaterialCommunityIcons
						name={expanded ? "chevron-up" : "chevron-down"}
						size={18}
						color={palette.muted}
					/>
				</PressableScale>
				{search || active ? (
					<Button
						variant="ghost"
						label="Limpar filtros"
						onPress={() => onChange(NO_FILTERS)}
					/>
				) : null}
			</View>
			{expanded ? (
				<View className="gap-2 pb-2">
					<Text className="text-sm font-semibold text-night-foreground">
						Tipo
					</Text>
					<View
						accessibilityRole="radiogroup"
						accessibilityLabel="Tipo"
						className="flex-row flex-wrap gap-2"
					>
						{kinds.map(({ value, label }) => (
							<Choice
								key={label}
								role="radio"
								label={label}
								selected={kind === value}
								onPress={() => onChange({ ...filters, kind: value })}
							/>
						))}
					</View>
					<Text className="pt-2 text-sm font-semibold text-night-foreground">
						Situação
					</Text>
					<View
						accessibilityRole="radiogroup"
						accessibilityLabel="Situação"
						className="flex-row flex-wrap gap-2"
					>
						<Choice
							role="radio"
							label="Todas"
							selected={status === null}
							onPress={() => onChange({ ...filters, status: null })}
						/>
						{historyStatuses.map((value) => (
							<Choice
								key={value}
								role="radio"
								label={managementLabels[value]}
								selected={status === value}
								onPress={() => onChange({ ...filters, status: value })}
							/>
						))}
					</View>
				</View>
			) : null}
			{search || active ? (
				<Text
					accessibilityLiveRegion="polite"
					className="text-sm text-night-muted"
				>
					{count === 1 ? "1 resultado" : `${count} resultados`}
				</Text>
			) : null}
		</View>
	);
}

/** Source records stay read-only. Only the primary opens the edit screen. */
export function OccurrencesSheet({
	item,
	onClose,
	onOpen,
}: {
	item: ManagementItem;
	onClose: () => void;
	onOpen: (id: string) => void;
}) {
	return (
		<BottomSheet visible title="Ocorrências vinculadas" onClose={onClose}>
			<FlatList
				data={item.occurrences}
				keyExtractor={(row) => row.habit.id}
				contentInsetAdjustmentBehavior="automatic"
				style={{ flexShrink: 1 }}
				renderItem={({ item: row }) => (
					<View className="gap-1 border-t border-night-border py-3">
						<Text
							selectable
							className="text-base font-semibold text-night-foreground"
						>
							{row.habit.name}
						</Text>
						<Text className="text-sm text-night-accent-text">
							{row.habit.id === item.primaryId ? "Principal · " : ""}
							{managementLabels[row.status]}
						</Text>
						<Text className="text-sm text-night-muted">
							{formatSchedule(row.habit.schedule)}
						</Text>
						{row.completedOn ? (
							<Text className="text-sm text-night-muted">
								Conclusão em {formatFullDate(row.completedOn)}
							</Text>
						) : null}
						{row.habit.description ? (
							<DescriptionText
								blocks={parseDescription(row.habit.description)}
							/>
						) : null}
					</View>
				)}
			/>
			<Button
				variant="secondary"
				label="Abrir tarefa principal"
				onPress={() => onOpen(item.primaryId)}
			/>
		</BottomSheet>
	);
}
