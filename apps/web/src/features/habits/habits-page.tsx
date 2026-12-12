import {
	type ArchivedTask,
	type DesktopHabitClassification,
	type Habit,
	isSupportedSchedule,
} from "@habits/contracts";
import {
	isDeadlineSettled,
	canRepeatTask,
	classificationMenuState,
	habitClassification as scheduleKind,
	routineStatus,
} from "@habits/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	ArchiveIcon,
	ArchiveRestoreIcon,
	ArrowDownIcon,
	ArrowUpIcon,
	EllipsisVerticalIcon,
	GripVerticalIcon,
	MergeIcon,
	PencilIcon,
	PlusIcon,
	TreePalmIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Tooltip } from "radix-ui";
import { toast } from "sonner";
import { DiscardChangesDialog } from "@/components/discard-changes-dialog.tsx";
import { EmptyState, ErrorState } from "@/components/states.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog.tsx";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { habitClassification } from "@/lib/desktop-organization.ts";
import { errorMessage } from "@/lib/errors.ts";
import {
	archivedTasksQuery,
	createHabit,
	dayQuery,
	deadlineFirstsQuery,
	habitsQuery,
	invalidateHabitData,
	reuseArchivedTask,
	updateHabit,
} from "@/lib/queries.ts";
import { isUnauthorized } from "@/lib/query-client.ts";
import { useServices } from "@/lib/services.ts";
import { useScheduleOptions } from "@/lib/use-schedule-options.ts";
import { useToday, useUserTimeZone } from "@/lib/use-today.ts";
import { cn } from "@/lib/utils.ts";
import { DeleteHabitButton } from "./delete-habit-button.tsx";
import { HabitCard } from "./habit-card.tsx";
import { HabitForm, type HabitFormValues } from "./habit-form.tsx";
import { RoutineDialog, type RoutineAction } from "./routine-dialog.tsx";
import { TaskMergeDialog } from "./task-merge-dialog.tsx";
import { useDeleteHabit } from "./use-delete-habit.ts";
import { useDiscardGuard } from "./use-discard-guard.ts";
import { useHabitOrganization } from "./use-habit-organization.ts";
import { useReorderHabit } from "./use-reorder-habit.ts";
import { useSortableList } from "./use-sortable-list.ts";

/** A new habit gets its id once per opening (a double submit creates one). */
type Editing =
	| { mode: "create"; id: string; source?: ArchivedTask }
	| { mode: "edit"; habit: Habit }
	| null;

/** A single-date habit whose date has passed (kept, not archived). */
function isPastOnce(habit: Habit, today: string): boolean {
	return (
		isSupportedSchedule(habit.schedule) &&
		habit.schedule.type === "once" &&
		habit.schedule.date < today
	);
}

function notifyError(title: string) {
	return (error: unknown) => {
		if (!isUnauthorized(error)) {
			toast.error(title, { description: errorMessage(error) });
		}
	};
}

export function HabitsPage() {
	const { api, newId } = useServices();
	const queryClient = useQueryClient();
	const today = useToday();
	const timeZone = useUserTimeZone();
	const { options: scheduleOptions } = useScheduleOptions();
	const habits = useQuery(habitsQuery(api));
	const firsts = useQuery(deadlineFirstsQuery(api));
	const day = useQuery({
		...dayQuery(api, today),
		enabled:
			habits.data?.some(
				(h) =>
					isSupportedSchedule(h.schedule) &&
					h.schedule.type === "once" &&
					h.schedule.date === today
			) ?? false,
	});
	const organization = useHabitOrganization();
	const [merging, setMerging] = useState(false);
	const [editing, setEditing] = useState<Editing>(null);
	const [routine, setRoutine] = useState<RoutineAction | null>(null);
	const reuseTask = useMutation({
		mutationFn: async (habit: Habit) => {
			const tasks = await queryClient.fetchQuery({
				...archivedTasksQuery(api),
				staleTime: 0,
			});
			return tasks.find((task) => task.habit.id === habit.id);
		},
		onSuccess: (source) => {
			if (source) setEditing({ mode: "create", id: newId(), source });
			else
				toast.error("Esta tarefa não está mais disponível para reutilização.");
		},
		onError: notifyError("Não foi possível buscar a tarefa anterior"),
	});
	const saving = useRef(false);
	const save = useMutation({
		mutationFn: async ({
			name,
			description,
			schedule,
			start_date,
			lifecycle,
			expected_lifecycle,
			reuse,
		}: HabitFormValues) => {
			if (editing?.mode === "edit") {
				return updateHabit(api, editing.habit.id, {
					name,
					description,
					...(schedule && { schedule }),
					...(lifecycle && { lifecycle, expected_lifecycle }),
				});
			}
			if (!schedule || !editing) throw new Error("Missing schedule");
			if (reuse) {
				await reuseArchivedTask(api, {
					id: editing.id,
					name,
					description,
					...reuse,
				});
				return;
			}
			return createHabit(api, {
				id: editing.id,
				name,
				description,
				schedule,
				start_date,
				...(lifecycle && { lifecycle }),
			});
		},
		onSuccess: () => {
			toast.success(
				editing?.mode === "edit" ? "Hábito atualizado" : "Hábito criado"
			);
			setEditing(null);
		},
		onSettled: () => {
			saving.current = false;
			return invalidateHabitData(queryClient);
		},
	});

	// 2.16.2: Esc, a click outside or "Fechar" with unsaved changes ask first.
	const guard = useDiscardGuard(() => {
		save.reset();
		setEditing(null);
	});

	const archive = useMutation({
		mutationFn: ({ id, archived }: { id: string; archived: boolean }) =>
			updateHabit(api, id, { archived }),
		onSuccess: (habit) =>
			toast.success(
				scheduleKind(habit) === "task"
					? habit.archived_at === null
						? "Tarefa reaberta"
						: "Tarefa cancelada"
					: habit.archived_at === null
						? "Hábito restaurado"
						: "Hábito arquivado"
			),
		onError: notifyError("Não foi possível alterar o hábito"),
		onSettled: () => invalidateHabitData(queryClient),
	});

	const deletion = useDeleteHabit();

	// Already in the user's order (the API sorts by `sort_key`).
	const all = habits.data ?? [];
	const live = all.filter((habit) => habit.archived_at === null);
	// Past single dates, and deadline tasks done or past their overdue
	// window (2.13.0), go to "Passados".
	const isPast = (habit: Habit) =>
		isPastOnce(habit, today) ||
		isDeadlineSettled(habit, firsts.data?.[habit.id], today) ||
		routineStatus(habit, today) === "ended";
	const active = live.filter((habit) => !isPast(habit));
	const pausable = active.filter(
		(habit) => routineStatus(habit, today) === "active"
	);
	const past = live.filter(isPast);
	const archived = all.filter((habit) => habit.archived_at !== null);
	const arrangement = organization.query.data;
	const merges = arrangement?.merges ?? [];
	const mergeByParticipant = new Map(
		merges.flatMap((merge) =>
			[merge.primaryId, ...merge.sourceIds].map((id) => [id, merge] as const)
		)
	);
	const kind = (habit: Habit) =>
		arrangement ? habitClassification(habit, arrangement) : null;
	const isPrincipal = (habit: Habit) =>
		mergeByParticipant.get(habit.id)?.primaryId === habit.id;
	const tasks = all.filter(
		(habit) => kind(habit) === "task" && !mergeByParticipant.has(habit.id)
	);
	const classifyItems = (habit: Habit) => {
		if (!arrangement) return null;
		const merge = mergeByParticipant.get(habit.id);
		if (merge) {
			return (
				<>
					<DropdownMenuLabel className="max-w-56 whitespace-normal">
						Desfaça a união para alterar a classificação.
					</DropdownMenuLabel>
					<DropdownMenuItem
						disabled={organization.isPending}
						onSelect={() => organization.undoMerge(merge.id)}
					>
						Desfazer união
					</DropdownMenuItem>
				</>
			);
		}
		const menu = classificationMenuState(
			kind(habit),
			arrangement.classifications[habit.id]
		);
		return (
			<>
				<DropdownMenuLabel>{menu.description}</DropdownMenuLabel>
				{menu.actions.map(({ value, label }) => (
					<DropdownMenuItem
						key={value ?? "auto"}
						disabled={organization.isPending}
						onSelect={() => {
							void organization.classify(habit, value);
						}}
					>
						{label}
					</DropdownMenuItem>
				))}
			</>
		);
	};
	const actionItems = (habit: Habit) => {
		const status = routineStatus(habit, today);
		const canReuse =
			canRepeatTask(
				habit,
				today,
				firsts.data?.[habit.id],
				day.data?.completed_habit_ids.includes(habit.id)
			) &&
			(kind(habit) ?? scheduleKind(habit)) === "task" &&
			(!mergeByParticipant.has(habit.id) || isPrincipal(habit));
		return (
			<>
				{habit.archived_at === null && (
					<>
						{status === "active" && (
							<DropdownMenuItem
								onSelect={() => setRoutine({ type: "pause", habit })}
							>
								Pausar rotina
							</DropdownMenuItem>
						)}
						{(status === "paused" || status === "ended") && (
							<DropdownMenuItem
								onSelect={() => setRoutine({ type: "resume", habit })}
							>
								Retomar rotina
							</DropdownMenuItem>
						)}
						{(status === "active" || status === "paused") && (
							<DropdownMenuItem
								onSelect={() => setRoutine({ type: "end", habit })}
							>
								Encerrar rotina
							</DropdownMenuItem>
						)}
						{habit.lifecycle?.end_date && (
							<DropdownMenuItem
								onSelect={() => setEditing({ mode: "edit", habit })}
							>
								Prorrogar rotina
							</DropdownMenuItem>
						)}
					</>
				)}
				{canReuse && (
					<DropdownMenuItem
						disabled={reuseTask.isPending}
						onSelect={() => reuseTask.mutate(habit)}
					>
						Fazer novamente
					</DropdownMenuItem>
				)}
				{classifyItems(habit)}
			</>
		);
	};
	const classificationMenu = (habit: Habit) =>
		(arrangement ||
			scheduleKind(habit) === "task" ||
			routineStatus(habit, today) === "ended") && (
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<Button
						variant="ghost"
						size="icon"
						aria-label={
							scheduleKind(habit) === "task" ||
							routineStatus(habit, today) === "ended"
								? `Mais ações para ${habit.name}`
								: `Classificar ${habit.name}`
						}
					>
						<EllipsisVerticalIcon aria-hidden="true" />
					</Button>
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end">
					{actionItems(habit)}
				</DropdownMenuContent>
			</DropdownMenu>
		);

	const editAndArchive = (habit: Habit) => (
		<>
			<Button
				variant="ghost"
				size="icon"
				aria-label={`Editar ${habit.name}`}
				onClick={() => setEditing({ mode: "edit", habit })}
			>
				<PencilIcon aria-hidden="true" />
			</Button>
			<ArchiveAction
				habit={habit}
				disabled={archive.isPending}
				onClick={() => archive.mutate({ id: habit.id, archived: true })}
			/>
			{classificationMenu(habit)}
		</>
	);

	const renderInactive = (items: Habit[]) => (
		<ul className="flex flex-col gap-2 p-2">
			{items.map((habit) => (
				<HabitCard
					key={habit.id}
					habit={habit}
					today={today}
					muted
					classification={kind(habit)}
					merged={isPrincipal(habit)}
					actions={
						habit.archived_at === null ? (
							editAndArchive(habit)
						) : (
							<>
								<Button
									variant="ghost"
									size="sm"
									disabled={archive.isPending || deletion.isPending}
									onClick={() =>
										archive.mutate({ id: habit.id, archived: false })
									}
								>
									<ArchiveRestoreIcon aria-hidden="true" />
									{scheduleKind(habit) === "task"
										? "Reabrir tarefa"
										: "Desarquivar"}
								</Button>
								<DeleteHabitButton
									habit={habit}
									disabled={archive.isPending || deletion.isPending}
									onDelete={deletion.remove}
								/>
								{classificationMenu(habit)}
							</>
						)
					}
				/>
			))}
		</ul>
	);

	const renderActive = (items: Habit[]) => (
		<ActiveList
			habits={items}
			today={today}
			archiving={archive.isPending}
			onEdit={(habit) => setEditing({ mode: "edit", habit })}
			onArchive={(habit) => archive.mutate({ id: habit.id, archived: true })}
			classification={kind}
			isPrincipal={isPrincipal}
			classifyItems={actionItems}
		/>
	);

	return (
		<section
			aria-labelledby="habits-title"
			className="mx-auto flex w-full max-w-2xl flex-col gap-6"
		>
			<header className="flex flex-wrap items-center justify-between gap-4">
				<h1
					id="habits-title"
					className="font-display text-4xl font-bold tracking-tight"
				>
					Hábitos
				</h1>
				<div className="flex flex-wrap gap-2">
					{pausable.length > 0 && (
						<Button
							variant="outline"
							onClick={() => setRoutine({ type: "vacation", habits: pausable })}
						>
							<TreePalmIcon aria-hidden="true" />
							Modo férias
						</Button>
					)}
					{arrangement && all.length > 0 && (
						<Button
							variant="outline"
							disabled={organization.isPending}
							onClick={() => setMerging(true)}
						>
							<MergeIcon aria-hidden="true" />
							Unir tarefas
						</Button>
					)}
					<Button
						variant="outline"
						onClick={() => setEditing({ mode: "create", id: newId() })}
					>
						<PlusIcon className="text-night-accent-text" aria-hidden="true" />
						Novo hábito
					</Button>
				</div>
			</header>

			{organization.query.isError && (
				<div className="flex flex-wrap items-center gap-2 text-sm text-night-muted">
					<p>Não foi possível carregar a organização dos hábitos.</p>
					<Button
						variant="ghost"
						size="sm"
						onClick={() => organization.query.refetch()}
					>
						Tentar novamente
					</Button>
				</div>
			)}

			{habits.isPending ? (
				<div className="flex flex-col gap-2" aria-busy="true">
					<Skeleton className="h-20 w-full rounded-xl" />
					<Skeleton className="h-20 w-full rounded-xl" />
				</div>
			) : habits.isError ? (
				<ErrorState error={habits.error} onRetry={() => habits.refetch()} />
			) : (
				<Tooltip.Provider delayDuration={350}>
					{active.length === 0 ? (
						<EmptyState
							title="Nenhum hábito ainda"
							description="Crie um hábito e escolha como ele se repete: dias da semana, a cada N dias, dias do mês, uma data ou todo ano."
						/>
					) : (
						renderActive(active)
					)}

					{past.length > 0 && (
						<details className="group rounded-xl border border-night-border">
							<summary className="flex min-h-touch cursor-pointer items-center rounded-xl px-4 font-semibold text-night-muted hover:text-night-foreground">
								Passados ({past.length})
							</summary>
							{renderInactive(past)}
						</details>
					)}

					{archived.length > 0 && (
						<details className="group rounded-xl border border-night-border">
							<summary className="flex min-h-touch cursor-pointer items-center rounded-xl px-4 font-semibold text-night-muted hover:text-night-foreground">
								Arquivados ({archived.length})
							</summary>
							{renderInactive(archived)}
						</details>
					)}
				</Tooltip.Provider>
			)}

			{routine && (
				<RoutineDialog
					action={routine}
					today={today}
					onClose={() => setRoutine(null)}
				/>
			)}
			{merging && (
				<TaskMergeDialog
					tasks={tasks}
					organization={organization}
					onClose={() => setMerging(false)}
				/>
			)}

			<Dialog
				open={editing !== null}
				onOpenChange={(open) => {
					if (!open && !saving.current) guard.onOpenChange(false);
				}}
			>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>
							{editing?.mode === "edit" ? "Editar hábito" : "Criar hábito"}
						</DialogTitle>
						<DialogDescription>
							{editing?.mode === "edit"
								? "Mudar a repetição altera também a contagem dos dias passados."
								: "O hábito passa a contar a partir da data escolhida."}
						</DialogDescription>
					</DialogHeader>
					{editing && (
						<HabitForm
							key={editing.mode === "edit" ? editing.habit.id : editing.id}
							initial={editing.mode === "edit" ? editing.habit : undefined}
							initialSource={
								editing.mode === "create" ? editing.source : undefined
							}
							today={today}
							timeZone={timeZone}
							reschedules={
								editing.mode === "edit"
									? scheduleOptions.reschedules
									: undefined
							}
							autoFocusName={editing.mode === "create"}
							allowArchivedReuse={editing.mode === "create"}
							submitLabel={editing.mode === "edit" ? "Salvar" : "Criar"}
							pending={save.isPending}
							error={
								save.error && !isUnauthorized(save.error)
									? errorMessage(save.error)
									: undefined
							}
							saveError={save.error}
							onDirtyChange={guard.onDirtyChange}
							onSubmit={(values) => {
								if (saving.current) return;
								saving.current = true;
								save.mutate(values);
							}}
						/>
					)}
					<DiscardChangesDialog {...guard.confirm} />
				</DialogContent>
			</Dialog>
		</section>
	);
}

/**
 * The active habits, in the user's order: drag by the handle (pointer or
 * keyboard), or the up/down buttons (from `md`; in the "Mais ações" menu on
 * phones, next to "Arquivar"). Moving writes one key (core `moveHabit`).
 */
function ActiveList({
	habits,
	today,
	archiving,
	onEdit,
	onArchive,
	classification,
	isPrincipal,
	classifyItems,
}: {
	habits: Habit[];
	today: string;
	archiving: boolean;
	onEdit: (habit: Habit) => void;
	onArchive: (habit: Habit) => void;
	classification: (habit: Habit) => DesktopHabitClassification | null;
	isPrincipal: (habit: Habit) => boolean;
	classifyItems?: (habit: Habit) => ReactNode;
}) {
	const reorder = useReorderHabit();
	const sortable = useSortableList({
		items: habits.map((habit) => ({ id: habit.id, label: habit.name })),
		onMove: (id, toIndex) => reorder.move(habits, id, toIndex),
	});
	// The moved card changes place in the DOM: keep the focus on the button
	// that moved it (or on its handle once that button is disabled).
	const listRef = useRef<HTMLUListElement>(null);
	const refocus = useRef<{ id: string; action: "up" | "down" } | null>(null);
	useEffect(() => {
		const target = refocus.current;
		if (!target) return;
		refocus.current = null;
		const card = listRef.current?.querySelector(
			`[data-habit-id="${target.id}"]`
		);
		const button = card?.querySelector<HTMLButtonElement>(
			`[data-action="${target.action}"]`
		);
		(button && !button.disabled
			? button
			: card?.querySelector<HTMLElement>("[data-action='handle']")
		)?.focus();
	}, [habits]);

	const step = (habit: Habit, index: number, action: "up" | "down") => {
		refocus.current = { id: habit.id, action };
		reorder.move(habits, habit.id, index + (action === "up" ? -1 : 1));
	};

	return (
		<>
			<p id={sortable.instructionsId} className="sr-only">
				Para reordenar pela alça: Espaço pega o hábito, as setas para cima e
				para baixo movem, Espaço solta e Esc cancela.
			</p>
			<p aria-live="assertive" className="sr-only">
				{sortable.message}
			</p>
			<ul
				ref={listRef}
				aria-label="Hábitos ativos"
				className="flex flex-col gap-2"
			>
				{habits.map((habit, index) => {
					const item = sortable.itemProps(habit.id, index);
					const lifted = item["data-dragging"] !== undefined;
					const first = index === 0;
					const last = index === habits.length - 1;
					return (
						<HabitCard
							key={habit.id}
							ref={item.ref}
							style={item.style}
							className={cn(
								item.className,
								lifted &&
									"border-night-accent-text bg-night-surface-raised shadow-xl shadow-night-bg/80"
							)}
							habit={habit}
							classification={classification(habit)}
							merged={isPrincipal(habit)}
							today={today}
							handle={
								<button
									type="button"
									data-action="handle"
									aria-label={`Reordenar ${habit.name}`}
									aria-roledescription="alça de arrastar"
									className="flex size-touch shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-night-subtle transition-colors hover:text-night-foreground active:cursor-grabbing"
									{...sortable.handleProps(habit.id, index)}
								>
									<GripVerticalIcon className="size-5" aria-hidden="true" />
								</button>
							}
							actions={
								<>
									<Button
										variant="ghost"
										size="icon"
										data-action="up"
										className="hidden md:inline-flex"
										aria-label={`Mover ${habit.name} para cima`}
										disabled={first}
										onClick={() => step(habit, index, "up")}
									>
										<ArrowUpIcon aria-hidden="true" />
									</Button>
									<Button
										variant="ghost"
										size="icon"
										data-action="down"
										className="hidden md:inline-flex"
										aria-label={`Mover ${habit.name} para baixo`}
										disabled={last}
										onClick={() => step(habit, index, "down")}
									>
										<ArrowDownIcon aria-hidden="true" />
									</Button>
									<Button
										variant="ghost"
										size="icon"
										aria-label={`Editar ${habit.name}`}
										onClick={() => onEdit(habit)}
									>
										<PencilIcon aria-hidden="true" />
									</Button>
									<ArchiveAction
										habit={habit}
										className="hidden md:inline-flex"
										disabled={archiving}
										onClick={() => onArchive(habit)}
									/>
									<DropdownMenu>
										<DropdownMenuTrigger asChild>
											<Button
												variant="ghost"
												size="icon"
												className={classifyItems ? undefined : "md:hidden"}
												aria-label={`Mais ações para ${habit.name}`}
											>
												<EllipsisVerticalIcon aria-hidden="true" />
											</Button>
										</DropdownMenuTrigger>
										<DropdownMenuContent>
											<DropdownMenuItem
												className="md:hidden"
												disabled={first}
												onSelect={() => step(habit, index, "up")}
											>
												<ArrowUpIcon aria-hidden="true" />
												Mover para cima
											</DropdownMenuItem>
											<DropdownMenuItem
												className="md:hidden"
												disabled={last}
												onSelect={() => step(habit, index, "down")}
											>
												<ArrowDownIcon aria-hidden="true" />
												Mover para baixo
											</DropdownMenuItem>
											<DropdownMenuItem
												className="md:hidden"
												disabled={archiving}
												onSelect={() => onArchive(habit)}
											>
												<ArchiveIcon aria-hidden="true" />
												{scheduleKind(habit) === "task"
													? "Cancelar tarefa"
													: "Arquivar"}
											</DropdownMenuItem>
											{classifyItems?.(habit)}
										</DropdownMenuContent>
									</DropdownMenu>
								</>
							}
						/>
					);
				})}
			</ul>
		</>
	);
}

function ArchiveAction({
	habit,
	disabled,
	onClick,
	className,
}: {
	habit: Habit;
	disabled: boolean;
	onClick: () => void;
	className?: string;
}) {
	const task = scheduleKind(habit) === "task";
	const action = task ? "Cancelar tarefa" : "Arquivar";
	return (
		<Tooltip.Root>
			<Tooltip.Trigger asChild>
				<Button
					variant="ghost"
					size="icon"
					className={className}
					aria-label={action + " " + habit.name}
					disabled={disabled}
					onClick={onClick}
				>
					<ArchiveIcon aria-hidden="true" />
				</Button>
			</Tooltip.Trigger>
			<Tooltip.Portal>
				<Tooltip.Content
					sideOffset={6}
					collisionPadding={12}
					className="z-50 max-w-64 rounded-lg border border-night-border bg-night-surface-overlay px-3 py-2 text-sm text-night-foreground shadow-lg"
				>
					<strong className="block">{action}</strong>
					<span className="text-night-muted">
						{task
							? "Mantém o histórico. Você pode reabrir a tarefa em Arquivados."
							: "Mantém o histórico. Você pode desarquivar o item em Arquivados."}
					</span>
				</Tooltip.Content>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}
