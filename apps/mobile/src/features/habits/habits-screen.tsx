import { MaterialCommunityIcons } from "@expo/vector-icons";
import { type Habit, isSupportedSchedule } from "@habits/contracts";
import {
	habitClassification,
	isDeadlineSettled,
	routineStatus,
} from "@habits/core";
import { nightColors } from "@habits/design-tokens";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useRef, useState } from "react";
import { FlatList, Pressable, RefreshControl, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { errorMessage, isUnauthorized } from "@/data/errors.ts";
import {
	isSettled,
	useDeadlineFirsts,
	useDesktopOrganization,
	useHabits,
	useReorderHabit,
} from "@/data/hooks.ts";
import { useToday } from "@/data/today.ts";
import { TabHeader } from "@/features/shell/tab-header.tsx";
import { Button, IconButton } from "@/ui/button.tsx";
import { DisplayText } from "@/ui/display-text.tsx";
import { useHideSplashWhen } from "@/ui/splash.ts";
import { EmptyState, QueryState } from "@/ui/states.tsx";
import { useToast, useToastAnchor } from "@/ui/toast.tsx";
import { HabitCard } from "./habit-card.tsx";
import { PauseSheet } from "./pause-sheet.tsx";
import { TaskMergeSheet } from "./task-merge-sheet.tsx";

/** A single-date habit whose date has passed (kept, not archived). */
function isPastOnce(habit: Habit, today: string): boolean {
	return (
		isSupportedSchedule(habit.schedule) &&
		habit.schedule.type === "once" &&
		habit.schedule.date < today
	);
}

type ListRow =
	| { type: "note"; key: string; text: string }
	| {
			type: "habit";
			key: string;
			habit: Habit;
			section: "active" | "past" | "archived";
			index?: number;
			total?: number;
			muted: boolean;
	  }
	| { type: "past-toggle"; key: string; count: number }
	| { type: "archived-toggle"; key: string; count: number };

/**
 * The Hábitos tab (2.6.0 identity): virtualized `FlatList` with memoized
 * `HabitCard` rows showing category badges (`Rotina` / `Tarefa` / `Tarefa unida`),
 * "Unir tarefas" opening `TaskMergeSheet`, "Novo hábito" in the fixed footer
 * (thumb's reach, as on Hoje), and a "Reordenar" mode with 44 dp up/down
 * buttons. The reorder mode lives in memory and ends when the tab loses focus.
 */
export function HabitsScreen() {
	const router = useRouter();
	const habits = useHabits();
	const firsts = useDeadlineFirsts();
	const orgQuery = useDesktopOrganization();
	const today = useToday();
	const toast = useToast();
	const reportFooter = useToastAnchor();
	const footerRef = useRef<View>(null);
	const focused = useRef(false);
	const [showPast, setShowPast] = useState(false);
	const [showArchived, setShowArchived] = useState(false);
	const [reordering, setReordering] = useState(false);
	const [merging, setMerging] = useState(false);
	const [vacation, setVacation] = useState<Habit[] | null>(null);

	const { move } = useReorderHabit((error) => {
		if (!isUnauthorized(error)) {
			toast("error", "Não foi possível mover o hábito", errorMessage(error));
		}
	});
	useHideSplashWhen(isSettled(habits));

	const measureFooter = useCallback(() => {
		if (!focused.current) return;
		footerRef.current?.measureInWindow((_x, y) => reportFooter(y));
	}, [reportFooter]);

	useFocusEffect(
		useCallback(() => {
			focused.current = true;
			measureFooter();
			return () => {
				focused.current = false;
				reportFooter(null);
				setReordering(false);
			};
		}, [measureFooter, reportFooter])
	);

	const open = useCallback(
		(habit: Habit) =>
			router.push({ pathname: "/habit/[id]", params: { id: habit.id } }),
		[router]
	);

	const organization = orgQuery.data;
	const primaryIds = useMemo(
		() => new Set((organization?.merges ?? []).map((m) => m.primaryId)),
		[organization]
	);

	const { list, active, rows } = useMemo(() => {
		const all = habits.data ?? [];
		if (all.length === 0) {
			return { list: all, active: [] as Habit[], rows: [] as ListRow[] };
		}
		const live = all.filter((habit) => habit.archived_at === null);
		const firstsMap = firsts.data ?? {};
		const isPast = (habit: Habit) =>
			routineStatus(habit, today) === "ended" ||
			isPastOnce(habit, today) ||
			isDeadlineSettled(habit, firstsMap[habit.id], today);
		const activeItems = live.filter((habit) => !isPast(habit));
		const pastItems = live.filter(isPast);
		const archivedItems = all.filter((habit) => habit.archived_at !== null);

		const built: ListRow[] = [];
		if (activeItems.length === 0) {
			built.push({
				type: "note",
				key: "all-archived",
				text:
					pastItems.length === 0
						? "Todos os hábitos estão arquivados."
						: "Nenhum hábito ativo no momento.",
			});
		} else {
			activeItems.forEach((habit, index) => {
				built.push({
					type: "habit",
					key: `active:${habit.id}`,
					habit,
					section: "active",
					index,
					total: activeItems.length,
					muted: false,
				});
			});
		}

		if (pastItems.length > 0) {
			built.push({
				type: "past-toggle",
				key: "past-toggle",
				count: pastItems.length,
			});
			if (showPast) {
				for (const habit of pastItems) {
					built.push({
						type: "habit",
						key: `past:${habit.id}`,
						habit,
						section: "past",
						muted: true,
					});
				}
			}
		}

		if (archivedItems.length > 0) {
			built.push({
				type: "archived-toggle",
				key: "archived-toggle",
				count: archivedItems.length,
			});
			if (showArchived) {
				for (const habit of archivedItems) {
					built.push({
						type: "habit",
						key: `archived:${habit.id}`,
						habit,
						section: "archived",
						muted: true,
					});
				}
			}
		}

		return { list: all, active: activeItems, rows: built };
	}, [habits.data, firsts.data, today, showPast, showArchived]);

	const renderRow = useCallback(
		({ item }: { item: ListRow }) => {
			switch (item.type) {
				case "note":
					return <Text className="pb-4 text-night-muted">{item.text}</Text>;
				case "past-toggle":
					return (
						<View className="pt-5 pb-2">
							<Pressable
								accessibilityRole="button"
								accessibilityState={{ expanded: showPast }}
								accessibilityHint="Mostra ou esconde rotinas encerradas e tarefas passadas"
								onPress={() => setShowPast((isOpen) => !isOpen)}
								className="min-h-touch flex-row items-center justify-between rounded-xl border border-night-border px-4 active:bg-night-surface-raised"
							>
								<Text className="text-sm font-semibold text-night-muted">
									Passados ({item.count})
								</Text>
								<MaterialCommunityIcons
									name={showPast ? "chevron-up" : "chevron-down"}
									size={24}
									color={nightColors.muted}
								/>
							</Pressable>
						</View>
					);
				case "archived-toggle":
					return (
						<View className="pt-5 pb-2">
							<Pressable
								accessibilityRole="button"
								accessibilityState={{ expanded: showArchived }}
								accessibilityHint="Mostra ou esconde os hábitos arquivados"
								onPress={() => setShowArchived((isOpen) => !isOpen)}
								className="min-h-touch flex-row items-center justify-between rounded-xl border border-night-border px-4 active:bg-night-surface-raised"
							>
								<Text className="text-sm font-semibold text-night-muted">
									Arquivados ({item.count})
								</Text>
								<MaterialCommunityIcons
									name={showArchived ? "chevron-up" : "chevron-down"}
									size={24}
									color={nightColors.muted}
								/>
							</Pressable>
						</View>
					);
				case "habit": {
					const { habit, section, index = 0, total = 0, muted } = item;
					const classification = organization
						? habitClassification(habit, organization)
						: null;
					const merged = primaryIds.has(habit.id);
					const canReorder = reordering && section === "active";
					return (
						<View className="mb-2">
							<HabitCard
								habit={habit}
								today={today}
								muted={muted}
								classification={classification}
								merged={merged}
								onPress={canReorder ? undefined : () => open(habit)}
								actions={
									canReorder ? (
										<View className="flex-row pr-1">
											<IconButton
												icon="arrow-up"
												label={`Subir ${habit.name}`}
												disabled={index === 0}
												onPress={() => move(active, habit.id, index - 1)}
											/>
											<IconButton
												icon="arrow-down"
												label={`Descer ${habit.name}`}
												disabled={index === total - 1}
												onPress={() => move(active, habit.id, index + 1)}
											/>
										</View>
									) : undefined
								}
							/>
						</View>
					);
				}
			}
		},
		[
			organization,
			primaryIds,
			reordering,
			today,
			showPast,
			showArchived,
			open,
			move,
			active,
		]
	);

	const pausable = useMemo(
		() => active.filter((h) => routineStatus(h, today) === "active"),
		[active, today]
	);
	const header = (
		<View className="gap-5 pb-3">
			<TabHeader
				title={
					<DisplayText
						accessibilityRole="header"
						className="text-3xl tracking-tight text-night-foreground"
					>
						Hábitos
					</DisplayText>
				}
			/>

			{orgQuery.isError ? (
				<View className="flex-row flex-wrap items-center justify-between gap-2 rounded-xl border border-night-border bg-night-surface px-4 py-2">
					<Text className="flex-1 text-sm text-night-muted">
						Não foi possível carregar a organização dos hábitos.
					</Text>
					<Button
						variant="ghost"
						label="Tentar novamente"
						onPress={() => void orgQuery.refetch()}
					/>
				</View>
			) : null}

			{habits.data !== undefined && list.length > 0 ? (
				<View className="gap-2">
					<View className="flex-row flex-wrap items-center justify-between gap-2">
						{pausable.length && !reordering ? (
							<Button
								variant="secondary"
								icon="palm-tree"
								label="Modo férias"
								accessibilityHint="Pausa uma ou mais rotinas a partir de hoje"
								onPress={() => setVacation(pausable)}
							/>
						) : null}
						{organization ? (
							<Button
								variant="outline"
								icon="source-merge"
								label="Unir tarefas"
								accessibilityHint="Une tarefas repetidas preservando o histórico"
								onPress={() => setMerging(true)}
							/>
						) : (
							<View />
						)}
						{active.length > 1 ? (
							<Button
								variant="ghost"
								icon={reordering ? "check" : "swap-vertical"}
								label={reordering ? "Concluir" : "Reordenar"}
								onPress={() => setReordering((on) => !on)}
							/>
						) : null}
					</View>
					{active.length > 1 ? (
						<Text className="text-sm text-night-muted">
							{reordering
								? "Use as setas para mudar a ordem."
								: "Na ordem em que aparecem em Hoje."}
						</Text>
					) : null}
				</View>
			) : null}
		</View>
	);

	return (
		<SafeAreaView
			edges={["top"]}
			style={{ flex: 1, backgroundColor: nightColors.bg }}
		>
			<FlatList
				data={habits.data !== undefined && list.length > 0 ? rows : []}
				keyExtractor={(item) => item.key}
				renderItem={renderRow}
				ListHeaderComponent={header}
				ListEmptyComponent={
					<QueryState query={habits} loadingLabel="Carregando hábitos…">
						{() => (
							<EmptyState
								title="Nenhum hábito ainda"
								description="Escolha um nome e como ele se repete: dias da semana, a cada N dias, dias do mês, uma data ou todo ano. Toque em Novo hábito, aqui embaixo."
							/>
						)}
					</QueryState>
				}
				contentContainerStyle={{
					paddingHorizontal: 16,
					paddingTop: 16,
					paddingBottom: 40,
				}}
				initialNumToRender={15}
				maxToRenderPerBatch={15}
				windowSize={7}
				refreshControl={
					<RefreshControl
						refreshing={habits.isRefetching}
						onRefresh={() => {
							void habits.refetch();
							void orgQuery.refetch();
						}}
						colors={[nightColors.accent.DEFAULT]}
						progressBackgroundColor={nightColors.surface.DEFAULT}
						tintColor={nightColors.accent.text}
					/>
				}
			/>

			<View
				ref={footerRef}
				onLayout={measureFooter}
				className="border-t border-night-border bg-night-bg px-4 pt-3"
				style={{ paddingBottom: 12 }}
			>
				<Button
					icon="plus"
					label="Novo hábito"
					accessibilityHint="Cria um hábito"
					onPress={() => router.push("/habit/new")}
				/>
			</View>

			<TaskMergeSheet visible={merging} onClose={() => setMerging(false)} />
			{vacation ? (
				<PauseSheet
					vacation
					habits={vacation}
					onClose={() => setVacation(null)}
					onSaved={() => setVacation(null)}
				/>
			) : null}
		</SafeAreaView>
	);
}
