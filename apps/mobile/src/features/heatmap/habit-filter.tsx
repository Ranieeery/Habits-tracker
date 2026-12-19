import { MaterialCommunityIcons } from "@expo/vector-icons";
import { isSupportedSchedule } from "@habits/contracts";
import {
	formatDayMonthYear,
	matchesHabitName,
	type MapHabit,
	toggleMapHabit,
} from "@habits/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	AccessibilityInfo,
	FlatList,
	Pressable,
	Text,
	TextInput,
	useWindowDimensions,
	View,
} from "react-native";
import { usePalette } from "@/ui/theme.tsx";
import { BottomSheet } from "@/ui/bottom-sheet.tsx";
import { Button } from "@/ui/button.tsx";
import { PressableScale } from "@/ui/pressable-scale.tsx";

function habitMetaText(habit: MapHabit, hasHomonym: boolean): string | null {
	if ("history" in habit)
		return "Meta semanal · Início " + formatDayMonthYear(habit.start_date);
	const parts: string[] = [];
	const schedule = habit.schedule;
	if (isSupportedSchedule(schedule)) {
		if (schedule.type === "once") {
			parts.push(formatDayMonthYear(schedule.date));
		} else if (schedule.type === "deadline") {
			parts.push(formatDayMonthYear(schedule.due_date));
		} else if (hasHomonym) {
			parts.push(`Início ${formatDayMonthYear(habit.start_date)}`);
		}
	} else if (hasHomonym) {
		parts.push(`Início ${formatDayMonthYear(habit.start_date)}`);
	}
	if (habit.archived_at !== null) {
		parts.push(habit.lifecycle?.cancelled ? "Cancelada" : "Arquivado");
	}
	return parts.length > 0 ? parts.join(" · ") : null;
}

/**
 * Multi-select habit filter next to the year in expanded history: opens a
 * BottomSheet with accent-insensitive search (`matchesHabitName`), virtualized
 * habit list (already excluding merged source tasks), homonym disambiguation,
 * and "Limpar". The trigger keeps constant position and dimensions across
 * selections, search, and clear.
 */
export function HabitFilter({
	habits,
	selectedIds,
	onChange,
}: {
	habits: readonly MapHabit[];
	selectedIds: readonly string[];
	onChange: (ids: string[]) => void;
}) {
	const palette = usePalette();
	const [searchFocused, setSearchFocused] = useState(false);
	const { height } = useWindowDimensions();
	const [open, setOpen] = useState(false);
	const [search, setSearch] = useState("");
	const titleRef = useRef<View>(null);
	const triggerRef = useRef<View>(null);
	const wasOpen = useRef(false);

	const closeSheet = useCallback(() => {
		setOpen(false);
		setSearch("");
	}, []);

	const openSheet = useCallback(() => {
		setSearch("");
		setOpen(true);
	}, []);

	useEffect(() => {
		if (open) {
			wasOpen.current = true;
			return;
		}
		if (!wasOpen.current) return;
		wasOpen.current = false;
		const timer = setTimeout(() => {
			if (triggerRef.current) {
				AccessibilityInfo.sendAccessibilityEvent(triggerRef.current, "focus");
			}
		}, 350);
		return () => clearTimeout(timer);
	}, [open]);

	const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

	const homonyms = useMemo(() => {
		const counts = new Map<string, number>();
		for (const habit of habits) {
			const key = habit.name.trim().toLocaleLowerCase("pt-BR");
			counts.set(key, (counts.get(key) ?? 0) + 1);
		}
		const dupes = new Set<string>();
		for (const [key, count] of counts) {
			if (count > 1) dupes.add(key);
		}
		return dupes;
	}, [habits]);

	const visible = useMemo(
		() => habits.filter((habit) => matchesHabitName(habit.name, search)),
		[habits, search]
	);

	const toggleHabit = useCallback(
		(item: MapHabit) => onChange(toggleMapHabit(selectedIds, item, habits)),
		[onChange, selectedIds, habits]
	);

	if (habits.length === 0) return null;

	const activeCount = selectedIds.length;
	const active = activeCount > 0;

	return (
		<>
			<PressableScale
				ref={triggerRef}
				accessibilityRole="button"
				accessibilityLabel={
					active
						? `Filtrar por hábito, ${activeCount} ${activeCount === 1 ? "selecionado" : "selecionados"}`
						: "Filtrar por hábito"
				}
				onPress={openSheet}
				className={`min-h-touch flex-row items-center gap-1.5 rounded-lg border px-3 ${
					active
						? "border-night-accent/40 bg-night-accent/15"
						: "border-night-border bg-night-surface active:bg-night-surface-raised"
				}`}
			>
				<MaterialCommunityIcons
					name="filter-variant"
					size={16}
					color={active ? palette.accent.text : palette.muted}
				/>
				<Text
					className={`text-sm font-semibold ${
						active ? "text-night-accent-text" : "text-night-muted"
					}`}
				>
					Filtrar
				</Text>
				<View className="w-5 items-center justify-center">
					{active ? (
						<Text
							className="text-xs font-semibold text-night-accent-text"
							style={{ fontVariant: ["tabular-nums"] }}
						>
							{activeCount}
						</Text>
					) : (
						<MaterialCommunityIcons
							name="chevron-down"
							size={16}
							color={palette.muted}
						/>
					)}
				</View>
			</PressableScale>

			<BottomSheet
				visible={open}
				title="Filtrar por hábito"
				titleRef={titleRef}
				onClose={closeSheet}
				onShow={() => {
					if (titleRef.current) {
						AccessibilityInfo.sendAccessibilityEvent(titleRef.current, "focus");
					}
				}}
			>
				<View
					className={`min-h-touch flex-row items-center gap-2 rounded-md border-2 bg-night-bg px-3 ${searchFocused ? "border-night-accent-text" : "border-night-border-control"}`}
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
						onChangeText={setSearch}
						placeholder="Buscar por nome"
						accessibilityLabel="Buscar por nome"
						placeholderTextColor={palette.muted}
						selectionColor={palette.accent.text}
						cursorColor={palette.accent.text}
						returnKeyType="search"
						className="min-h-touch flex-1 py-2 text-base text-night-foreground"
					/>
					{search.length > 0 ? (
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Limpar busca"
							onPress={() => setSearch("")}
							hitSlop={6}
							className="size-touch items-center justify-center rounded-md active:bg-night-surface-raised"
						>
							<MaterialCommunityIcons
								name="close-circle"
								size={18}
								color={palette.muted}
							/>
						</Pressable>
					) : null}
				</View>

				<FlatList
					data={visible}
					keyExtractor={(item) => item.id}
					keyboardShouldPersistTaps="handled"
					style={{ maxHeight: height * 0.45, flexShrink: 1 }}
					contentContainerStyle={{ gap: 4 }}
					extraData={selectedSet}
					renderItem={({ item }) => {
						const checked = selectedSet.has(item.id);
						const hasHomonym = homonyms.has(
							item.name.trim().toLocaleLowerCase("pt-BR")
						);
						const meta = habitMetaText(item, hasHomonym);
						return (
							<Pressable
								accessibilityRole="checkbox"
								accessibilityState={{ checked }}
								accessibilityLabel={[item.name, meta]
									.filter(Boolean)
									.join(", ")}
								onPress={() => toggleHabit(item)}
								className={`min-h-touch flex-row items-center justify-between gap-3 rounded-lg px-3 py-2.5 ${
									checked
										? "bg-night-accent/15"
										: "active:bg-night-surface-raised"
								}`}
							>
								<View className="flex-1 gap-0.5">
									<Text
										className={`text-base font-medium ${
											checked
												? "text-night-accent-text"
												: "text-night-foreground"
										}`}
									>
										{item.name}
									</Text>
									{meta ? (
										<Text className="text-xs text-night-muted">{meta}</Text>
									) : null}
								</View>
								<View className="w-6 items-center justify-center">
									{checked ? (
										<MaterialCommunityIcons
											name="check"
											size={20}
											color={palette.accent.text}
										/>
									) : null}
								</View>
							</Pressable>
						);
					}}
					ListEmptyComponent={
						<Text className="py-4 text-sm text-night-muted">
							Nenhum resultado.
						</Text>
					}
				/>

				<View className="flex-row items-center justify-between border-t border-night-border pt-3">
					<Text className="text-sm text-night-muted">
						{activeCount === 0
							? "Todos os hábitos"
							: activeCount === 1
								? "1 selecionado"
								: `${activeCount} selecionados`}
					</Text>
					<Button
						variant="ghost"
						label="Limpar"
						disabled={activeCount === 0}
						onPress={() => onChange([])}
					/>
				</View>
			</BottomSheet>
		</>
	);
}
