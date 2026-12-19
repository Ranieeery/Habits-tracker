import { detailHref } from "../insights/detail-model.ts";
import { GoalControls, useGoalEntry } from "./goal-controls.tsx";
import { useDayGoals } from "@/data/hooks.ts";
import { dayItems } from "@habits/core";
import {
	HistorySearch,
	NO_FILTERS,
	OccurrencesSheet,
} from "./management-history.tsx";
import { type Habit } from "@habits/contracts";
import {
	isHistoryArchived,
	managementLists,
	filterManagementHistory,
	type ManagementItem,
	routineStatus,
} from "@habits/core";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useRef, useState } from "react";
import { useManagementMemory } from "./management-memory.tsx";
import { FlatList, RefreshControl, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { errorMessage, isUnauthorized } from "@/data/errors.ts";
import {
	isSettled,
	useTaskFirsts,
	useDay,
	useScheduleOptions,
	useDesktopOrganization,
	useAllHabits,
	useReorderHabit,
} from "@/data/hooks.ts";
import { useHistoryArchive } from "@/data/use-history-archive.ts";
import { FocusPressable } from "@/ui/focus-pressable.tsx";
import { matchesHabitName } from "@habits/core";
import { useWeeklies } from "../weekly/use-weeklies.ts";
import { WeeklyCard } from "../weekly/weekly-card.tsx";
import { useToday } from "@/data/today.ts";
import { TabHeader } from "@/features/shell/tab-header.tsx";
import { usePalette } from "@/ui/theme.tsx";
import { Button, IconButton } from "@/ui/button.tsx";
import { DisplayText } from "@/ui/display-text.tsx";
import { useHideSplashWhen } from "@/ui/splash.ts";
import { EmptyState, QueryState } from "@/ui/states.tsx";
import { useToast, useToastAnchor } from "@/ui/toast.tsx";
import { useCompletionChange } from "@/features/day/use-completion-change.ts";
import { useHabitActionsSheet } from "@/features/day/habit-actions-sheet.tsx";
import { OverdueActions } from "./overdue-actions.tsx";
import { HabitCard } from "./habit-card.tsx";
import { PauseSheet } from "./pause-sheet.tsx";
import { TaskMergeSheet } from "./task-merge-sheet.tsx";

/**
 * The Hábitos tab (2.6.0 identity): virtualized `FlatList` with memoized
 * `HabitCard` rows showing category badges (`Rotina` / `Tarefa` / `Tarefa unida`),
 * "Unir tarefas" opening `TaskMergeSheet`, "Novo hábito" in the fixed footer
 * (thumb's reach, as on Hoje), and a "Reordenar" mode with 44 dp up/down
 * buttons. The reorder mode lives in memory and ends when the tab loses focus.
 */
export function HabitsScreen() {
	const palette = usePalette();
	const router = useRouter();
	const habits = useAllHabits();
	const firsts = useTaskFirsts();
	const orgQuery = useDesktopOrganization();
	const today = useToday();
	const day = useDay(today);
	const { change, rowStates } = useCompletionChange(today);
	const actions = useHabitActionsSheet();
	const pending = useMemo(
		() =>
			new Map(
				day.data?.overdue
					?.filter((row) => !row.completed_today)
					.map((row) => [row.habit.id, row])
			),
		[day.data]
	);
	const options = useScheduleOptions();
	const entry = useGoalEntry();
	const occurrences = useMemo(
		() => (day.data ? dayItems(day.data).items : []),
		[day.data]
	);
	const goals = useDayGoals(
		today,
		occurrences.map((item) => {
			const due = item.overdueSince ?? today;
			return {
				id: item.habit.id,
				origin:
					item.rescheduledFrom ??
					options.reschedules.byHabit.get(item.habit.id)?.byEffective.get(due)
						?.original ??
					due,
			};
		})
	).data;
	const toast = useToast();
	const reportFooter = useToastAnchor();
	const footerRef = useRef<View>(null);
	const focused = useRef(false);
	const memory = useManagementMemory();
	const [initial] = useState(memory.read);
	const [historyOpen, setHistoryOpen] = useState(initial?.historyOpen ?? false);
	const [archived, setArchived] = useState(initial?.archived ?? false);
	const [expanded, setExpanded] = useState(initial?.expanded ?? false);
	const [toolsOpen, setToolsOpen] = useState(false);
	const listRef = useRef<FlatList<ManagementItem>>(null);
	const offset = useRef(initial?.offset ?? 0);
	const pendingOffset = useRef(initial?.offset ?? 0);

	const archive = useHistoryArchive(historyOpen);
	const [filters, setFilters] = useState(initial?.filters ?? NO_FILTERS);
	const [detail, setDetail] = useState<string | null>(null);
	const [reordering, setReordering] = useState(false);
	const [merging, setMerging] = useState(false);
	const [vacation, setVacation] = useState<Habit[] | null>(null);

	const { move } = useReorderHabit((error) => {
		if (!isUnauthorized(error)) {
			toast("error", "Não foi possível mover o hábito", errorMessage(error));
		}
	});
	useHideSplashWhen(isSettled(habits));

	useFocusEffect(
		useCallback(
			() => () => {
				memory.save({
					historyOpen,
					archived,
					filters,
					expanded,
					offset: offset.current,
				});
			},
			[memory, historyOpen, archived, filters, expanded]
		)
	);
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
	const missing = [habits, firsts, day, orgQuery].find(
		(q) => q.data === undefined
	);

	const lists = useMemo(
		() =>
			managementLists({
				habits: missing ? [] : (habits.data ?? []),
				firsts: firsts.data ?? {},
				today,
				options,
				organization,
				day: day.data,
			}),
		[missing, habits.data, firsts.data, today, options, organization, day.data]
	);
	const active = useMemo(
		() => lists.active.map((i) => i.habit),
		[lists.active]
	);
	const weeks = useWeeklies();
	const weeklyHistory =
		weeks?.routines.filter((r) => routineStatus(r, today) === "ended") ?? [];
	const historyCount = lists.history.length + weeklyHistory.length;
	const activeWeekly =
		weeks?.routines.filter((r) => routineStatus(r, today) !== "ended") ?? [];
	const archivedCount =
		weeklyHistory.filter((r) => archive.placements?.[r.id]).length +
		lists.history.filter((item) => isHistoryArchived(item, archive.placements))
			.length;
	const searching = filters.search.trim().length > 0;
	const weeklyRows = historyOpen
		? weeklyHistory.filter(
				(r) =>
					(!filters.kind || filters.kind === "routine") &&
					(!filters.status || filters.status === "ended") &&
					(searching || !!archive.placements?.[r.id] === archived) &&
					matchesHabitName(r.name, filters.search)
			)
		: activeWeekly;
	const rows = historyOpen
		? filterManagementHistory(lists.history, {
				...filters,
				archived,
				placements: archive.placements,
			})
		: lists.active;
	const selected = rows.find((row) => row.habit.id === detail);
	const renderRow = ({
		item,
		index,
	}: {
		item: ManagementItem;
		index: number;
	}) => {
		const { habit } = item;
		const inArchive = isHistoryArchived(item, archive.placements);
		const source = item.primaryId !== habit.id;
		const goal = goals?.[habit.id];
		const canReorder = reordering && !historyOpen;
		const overdue =
			!historyOpen && !canReorder && !source && item.status === "overdue"
				? pending.get(habit.id)
				: undefined;
		return (
			<View className="mb-2">
				{historyOpen && searching && inArchive ? (
					<Text className="self-start rounded-md bg-night-surface-raised px-2 py-1 text-sm font-semibold text-night-muted">
						Em Arquivados
					</Text>
				) : null}
				<HabitCard
					habit={habit}
					today={today}
					muted={historyOpen}
					classification={item.kind}
					management={item}
					merged={!!item.occurrences.length}
					onPress={
						canReorder
							? undefined
							: source
								? () => setDetail(habit.id)
								: () => open(habit)
					}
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
									disabled={index === active.length - 1}
									onPress={() => move(active, habit.id, index + 1)}
								/>
							</View>
						) : undefined
					}
				/>
				{!canReorder && !source ? (
					<Button
						label="Ver evolução"
						accessibilityHint={habit.name}
						variant="ghost"
						icon="chart-line"
						onPress={() => router.push(detailHref(habit.id))}
					/>
				) : null}
				{goal && !canReorder && !historyOpen && !source ? (
					<GoalControls
						target={{ habit, date: today, summary: goal, editable: true }}
						entry={entry}
						showLabel
					/>
				) : null}
				{historyOpen ? (
					<Button
						variant="ghost"
						icon={
							inArchive
								? "archive-arrow-up-outline"
								: "archive-arrow-down-outline"
						}
						label={inArchive ? "Voltar ao Geral" : "Mover para Arquivados"}
						accessibilityHint={habit.name}
						disabled={
							!archive.placements ||
							archive.unavailable ||
							archive.move.isPending
						}
						pending={
							archive.move.isPending &&
							archive.move.variables.habitId === item.primaryId
						}
						onPress={() =>
							archive.move.mutate({
								habitId: item.primaryId,
								archived: !inArchive,
							})
						}
					/>
				) : null}
				{overdue ? (
					<OverdueActions
						habit={habit}
						since={overdue.since}
						today={today}
						options={options}
						write={rowStates[habit.id]}
						onComplete={goal || !goals ? undefined : () => change(habit, true)}
						onAction={actions.show}
					/>
				) : null}
				{!canReorder && item.occurrences.length > 0 ? (
					<Button
						variant="ghost"
						icon="history"
						label={`Ocorrências vinculadas (${item.occurrences.length})`}
						onPress={() => setDetail(habit.id)}
					/>
				) : null}
			</View>
		);
	};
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

			<View
				accessibilityRole="tablist"
				className="flex-row gap-1 rounded-xl border border-night-border bg-night-surface p-1"
			>
				{[false, true].map((history) => (
					<FocusPressable
						key={String(history)}
						accessibilityRole="tab"
						accessibilityState={{ selected: historyOpen === history }}
						onPress={() => {
							pendingOffset.current = 0;
							setHistoryOpen(history);
							setReordering(false);
						}}
						className={`min-h-touch flex-1 items-center justify-center rounded-lg px-1 ${historyOpen === history ? "bg-night-surface-raised" : ""}`}
					>
						<Text
							className={`text-sm font-semibold ${historyOpen === history ? "text-night-accent-text" : "text-night-muted"}`}
						>
							{history
								? `Histórico (${historyCount})`
								: `Ativos (${lists.active.length + activeWeekly.length})`}
						</Text>
					</FocusPressable>
				))}
			</View>
			{historyOpen ? (
				<View className="gap-3">
					<View
						accessibilityRole="tablist"
						accessibilityLabel="Histórico"
						className="flex-row gap-2"
					>
						{[false, true].map((folder) => (
							<FocusPressable
								key={String(folder)}
								accessibilityRole="tab"
								accessibilityState={{ selected: archived === folder }}
								onPress={() => {
									pendingOffset.current = 0;
									setArchived(folder);
								}}
								className={`min-h-touch flex-1 items-center justify-center border-b-2 ${archived === folder ? "border-night-accent-text" : "border-night-border"}`}
							>
								<Text
									className={`text-sm font-semibold ${archived === folder ? "text-night-accent-text" : "text-night-muted"}`}
								>
									{folder
										? `Arquivados (${archivedCount})`
										: `Geral (${historyCount - archivedCount})`}
								</Text>
							</FocusPressable>
						))}
					</View>
					{archive.unavailable ? (
						<View className="gap-1">
							<Text className="text-sm text-night-muted">
								{archive.placements
									? "Exibindo a última organização salva. Conecte-se para mover itens."
									: "Organização indisponível. Exibindo a divisão inicial."}
							</Text>
							<Button
								variant="ghost"
								label="Tentar novamente"
								onPress={() => void archive.refetch()}
							/>
						</View>
					) : null}
					{searching ? (
						<Text
							accessibilityLiveRegion="polite"
							className="text-sm text-night-muted"
						>
							Busca em Geral e Arquivados
						</Text>
					) : null}
					<HistorySearch
						filters={filters}
						expanded={expanded}
						onExpandedChange={setExpanded}
						onChange={(next) => {
							pendingOffset.current = 0;
							setFilters(next);
						}}
						count={rows.length}
					/>
				</View>
			) : null}
			{!missing && !historyOpen && habits.data?.length ? (
				<View className="gap-2">
					<View className="flex-row flex-wrap items-center justify-between gap-2">
						{!reordering && (pausable.length > 0 || organization) ? (
							<FocusPressable
								accessibilityRole="button"
								accessibilityState={{ expanded: toolsOpen }}
								className="min-h-touch flex-row items-center gap-2 px-2"
								onPress={() => setToolsOpen((open) => !open)}
							>
								<Text className="shrink text-sm font-semibold text-night-accent-text">
									Ações em grupo
								</Text>
								<Text
									accessible={false}
									importantForAccessibility="no"
									className="text-night-accent-text"
								>
									{toolsOpen ? "−" : "+"}
								</Text>
							</FocusPressable>
						) : null}
						{active.length > 1 ? (
							<Button
								variant="ghost"
								icon={reordering ? "check" : "swap-vertical"}
								label={reordering ? "Concluir" : "Reordenar"}
								onPress={() => {
									setToolsOpen(false);
									setReordering((on) => !on);
								}}
							/>
						) : null}
					</View>
					{toolsOpen && !reordering ? (
						<View className="gap-2">
							{pausable.length > 0 ? (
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
							) : null}
						</View>
					) : null}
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
			style={{ flex: 1, backgroundColor: palette.bg }}
		>
			<FlatList
				ref={listRef}
				onScroll={(event) => {
					offset.current = Math.max(0, event.nativeEvent.contentOffset.y);
				}}
				scrollEventThrottle={100}
				onScrollBeginDrag={() => {
					pendingOffset.current = 0;
				}}
				onContentSizeChange={(_, height) => {
					const target = pendingOffset.current;
					if (!missing && target > 0 && height > target && rows.length) {
						pendingOffset.current = 0;
						listRef.current?.scrollToOffset({
							offset: target,
							animated: false,
						});
					}
				}}
				data={rows}
				keyboardShouldPersistTaps="handled"
				keyExtractor={(item) => item.habit.id}
				renderItem={renderRow}
				ListHeaderComponent={header}
				ListFooterComponent={
					weeks && weeklyRows.length ? (
						<View className="gap-3 pt-4">
							<Text
								accessibilityRole="header"
								className="text-lg font-bold text-night-foreground"
							>
								Metas semanais
							</Text>
							{weeklyRows.map((r) => (
								<View key={r.id} className="gap-2">
									{historyOpen && searching && archive.placements?.[r.id] ? (
										<Text className="text-sm text-night-muted">Arquivada</Text>
									) : null}
									<WeeklyCard
										weeks={weeks}
										routine={r}
										management
										today={today}
										date={
											historyOpen
												? (r.lifecycle.end_date ?? today)
												: r.start_date > today
													? r.start_date
													: today
										}
									/>
									<Button
										label="Ver evolução"
										accessibilityHint={r.name}
										variant="ghost"
										icon="chart-line"
										onPress={() => router.push(detailHref(r.id))}
									/>
									{historyOpen ? (
										<Button
											variant="ghost"
											label={
												archive.placements?.[r.id]
													? "Voltar ao Geral"
													: "Mover para Arquivados"
											}
											disabled={
												!archive.placements ||
												archive.unavailable ||
												archive.move.isPending
											}
											onPress={() =>
												archive.move.mutate({
													habitId: r.id,
													archived: !archive.placements?.[r.id],
												})
											}
										/>
									) : null}
								</View>
							))}
						</View>
					) : null
				}
				ListEmptyComponent={
					weeklyRows.length ? null : (
						<QueryState<unknown>
							query={missing ?? habits}
							loadingLabel="Carregando hábitos…"
						>
							{() => (
								<EmptyState
									title={
										historyOpen
											? historyCount
												? !searching && !filters.kind && !filters.status
													? archived
														? "Nenhum item em Arquivados"
														: "Nenhum item em Geral"
													: "Nenhum resultado"
												: "Histórico vazio"
											: historyCount
												? "Nenhum hábito ativo"
												: "Nenhum hábito ainda"
									}
									description={
										historyOpen
											? historyCount
												? !searching && !filters.kind && !filters.status
													? archived
														? "Use Mover para Arquivados na aba Geral."
														: "Veja a aba Arquivados ou busque pelo nome."
													: "Tente outro nome ou altere os filtros."
												: "Aqui ficam tarefas concluídas, canceladas ou expiradas, rotinas encerradas e itens arquivados."
											: "Toque em Novo hábito para começar."
									}
								/>
							)}
						</QueryState>
					)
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
							void day.refetch();
							void firsts.refetch();
							void orgQuery.refetch();
							if (historyOpen) void archive.refetch();
						}}
						colors={[palette.accent.DEFAULT]}
						progressBackgroundColor={palette.surface.DEFAULT}
						tintColor={palette.accent.text}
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

			{entry.sheet}
			{actions.sheet}
			{selected ? (
				<OccurrencesSheet
					item={selected}
					onClose={() => setDetail(null)}
					onOpen={(id) => {
						setDetail(null);
						router.push({ pathname: "/habit/[id]", params: { id } });
					}}
				/>
			) : null}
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
