import { WeeklyForm } from "../weekly/weekly-form.tsx";
import { useGoalFields } from "./goal-fields.tsx";
import type { SaveFormGoal } from "@habits/core";
import { ChevronDownIcon } from "lucide-react";
import {
	DialogTitle,
	DialogDescription,
	DialogHeader,
} from "@/components/ui/dialog.tsx";
import { ApiClientError } from "@habits/api-client";
import {
	type ArchivedTask,
	type CalendarDate,
	type Habit,
	type ScheduleEdit,
	DESCRIPTION_MAX_LENGTH,
	HabitName,
	type ReuseArchivedTaskRequest,
	type RoutineLifecycle,
	type Schedule,
	type StoredSchedule,
} from "@habits/contracts";
import {
	buildFromDraft,
	DEADLINE_LOCKED,
	DESCRIPTION_COUNTER_FROM,
	DESCRIPTION_HINT,
	plainDescription,
	descriptionError,
	type DraftErrors,
	draftFromHabit,
	emptyDraft,
	formatDayMonthYear,
	type HabitDraft,
	isDeadlinePast,
	isHabitFormDirty,
	latestDueDate,
	MONTH_NAMES,
	NO_RESCHEDULES,
	normalizeHabitForm,
	orphanedReschedules,
	orphanNotice,
	previewHabit,
	scheduleEdit,
	scheduleImpact,
	scheduleImpactText,
	type RescheduleIndex,
	REPEAT_KINDS,
	type RepeatKind,
	formLifecycle,
	initialEnd,
	UNSUPPORTED_SCHEDULE_TEXT,
} from "@habits/core";
import {
	type FormEvent,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
} from "react";
import { FieldError } from "@/components/states.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select } from "@/components/ui/select.tsx";
import { weekdayInitial, weekdayName } from "@/lib/format.ts";
import { cn } from "@/lib/utils.ts";
import { ArchivedTaskPicker } from "./archived-task-picker.tsx";
import { DateField } from "./date-field.tsx";

const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];
const MONTH_DAYS = Array.from({ length: 31 }, (_, i) => i + 1);

const isTask = (kind: RepeatKind) => kind === "once" || kind === "deadline";
const CATEGORIES = [
	{ kind: "routine", label: "Rotina" },
	{ kind: "task", label: "Tarefa" },
] as const;
const END_OPTIONS = [
	{ kind: "open", label: "Sem término" },
	{ kind: "date", label: "Em uma data" },
	{ kind: "duration", label: "Por duração" },
] as const;

export interface HabitFormValues {
	lifecycle?: RoutineLifecycle;
	expected_lifecycle?: RoutineLifecycle | null;
	saveGoal?: SaveFormGoal;
	name: string;
	/** Trimmed; empty = none (2.12.0). */
	description: string;
	/** Only sent on creation or an actual schedule change. */
	schedule?: Schedule;
	schedule_edit?: ScheduleEdit;
	/** "Começa em" (used when creating). */
	start_date: CalendarDate;
	reuse?: Pick<
		ReuseArchivedTaskRequest,
		"source_id" | "source_version" | "schedule"
	>;
}

/** An existing habit being edited. */
export interface HabitFormInitial {
	schedule_history?: Habit["schedule_history"];
	archived_at?: Habit["archived_at"];
	lifecycle?: RoutineLifecycle;
	/** An edited habit's id: its postponed occurrences (2.16.0). */
	id?: string;
	name: string;
	description?: string;
	schedule: StoredSchedule;
	start_date: CalendarDate;
}

const toggleClass = (selected: boolean) =>
	cn(
		"flex items-center justify-center rounded-md border-2 text-sm font-bold transition-colors",
		selected
			? "border-night-accent bg-night-accent text-night-accent-on"
			: "border-night-border-control bg-night-bg text-night-muted hover:border-night-subtle hover:text-night-foreground"
	);

/** Sunday = 0 ... Saturday = 6, as toggle buttons. */
export function WeekdayPicker({
	value,
	onChange,
	labelledBy,
	describedBy,
}: {
	value: number[];
	onChange: (days: number[]) => void;
	labelledBy: string;
	describedBy?: string;
}) {
	const toggle = (day: number) =>
		onChange(
			value.includes(day)
				? value.filter((d) => d !== day)
				: [...value, day].sort((a, b) => a - b)
		);

	return (
		<div
			role="group"
			aria-labelledby={labelledBy}
			aria-describedby={describedBy}
			aria-invalid={describedBy ? true : undefined}
			className="grid grid-cols-4 gap-2 @min-[22.25rem]:grid-cols-7"
		>
			{WEEKDAYS.map((day) => {
				const selected = value.includes(day);
				return (
					<button
						key={day}
						type="button"
						aria-pressed={selected}
						aria-label={weekdayName(day)}
						title={weekdayName(day)}
						onClick={() => toggle(day)}
						className={cn("min-h-touch", toggleClass(selected))}
					>
						{weekdayInitial(day)}
					</button>
				);
			})}
		</div>
	);
}

/** Days 1-31 of the month, as toggle buttons in a 7-column grid. */
function MonthDayPicker({
	value,
	onChange,
	labelledBy,
	describedBy,
}: {
	value: number[];
	onChange: (days: number[]) => void;
	labelledBy: string;
	describedBy?: string;
}) {
	return (
		<div
			role="group"
			aria-labelledby={labelledBy}
			aria-describedby={describedBy}
			aria-invalid={describedBy ? true : undefined}
			className="grid grid-cols-5 gap-1 @min-[20.75rem]:grid-cols-7"
		>
			{MONTH_DAYS.map((day) => {
				const selected = value.includes(day);
				return (
					<button
						key={day}
						type="button"
						aria-pressed={selected}
						aria-label={`Dia ${day}`}
						onClick={() =>
							onChange(
								selected
									? value.filter((d) => d !== day)
									: [...value, day].sort((a, b) => a - b)
							)
						}
						className={cn("min-h-touch", toggleClass(selected))}
					>
						{day}
					</button>
				);
			})}
		</div>
	);
}

function RadioPicker<T extends string>({
	value,
	onChange,
	labelledBy,
	options,
}: {
	value: T;
	onChange: (kind: T) => void;
	labelledBy: string;
	options: readonly { kind: T; label: string }[];
}) {
	const name = useId();
	return (
		<div
			role="radiogroup"
			aria-labelledby={labelledBy}
			className="flex flex-wrap gap-2"
		>
			{options.map(({ kind, label }) => (
				<label key={kind}>
					<input
						className="peer sr-only"
						type="radio"
						name={name}
						value={kind}
						checked={value === kind}
						onChange={() => onChange(kind)}
					/>
					<span
						className={cn(
							"min-h-touch cursor-pointer px-3 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-night-accent-text",
							toggleClass(value === kind)
						)}
					>
						{label}
					</span>
				</label>
			))}
		</div>
	);
}

function sameSchedule(a: StoredSchedule, b: Schedule): boolean {
	return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * The habit form (habits screen and today's dialog): name and repetition.
 * Validation, the schedule built from the fields and the preview all come
 * from `@habits/core`. Editing the repetition of a habit that already started
 * defaults to today. Rewriting past days requires an explicit choice.
 */
export function HabitForm({
	initial: openingHabit,
	onWeeklySaved,
	initialSource,
	today,
	timeZone,
	reschedules = NO_RESCHEDULES,
	submitLabel,
	dialogTitle,
	pending = false,
	autoFocusName = false,
	allowArchivedReuse = false,
	firstHabit = false,
	error,
	saveError,
	onDirtyChange,
	onSubmit,
}: {
	/** The habit being edited (absent: a new habit). */
	initial?: HabitFormInitial;
	onWeeklySaved?: () => void;
	/** A task chosen with "Fazer novamente" in the list. */
	initialSource?: ArchivedTask;
	today: CalendarDate;
	timeZone: string;
	/**
	 * The user's postponed occurrences (2.16.0), for an edited habit: the
	 * preview's next date and the notice about the ones a new repetition
	 * leaves without effect. A new habit has none.
	 */
	reschedules?: RescheduleIndex;
	submitLabel: string;
	dialogTitle?: string;
	pending?: boolean;
	/** Focus the name when the form appears (dialogs opened for creating). */
	autoFocusName?: boolean;
	allowArchivedReuse?: boolean;
	firstHabit?: boolean;
	/** A failure to save, shown above the button; the typed values stay. */
	error?: string;
	saveError?: unknown;
	/**
	 * 2.16.2: whether the fields differ from the ones the form opened with
	 * (core's `isHabitFormDirty`), called only when that changes.
	 */
	onDirtyChange?: (dirty: boolean) => void;
	onSubmit: (values: HabitFormValues) => void;
}) {
	// Freeze the baseline for stale-write checks even if a refetch updates the dialog's parent.
	const [initial] = useState(openingHabit);
	const [weekly, setWeekly] = useState(false);
	const ids = {
		name: useId(),
		nameError: useId(),
		description: useId(),
		descriptionHint: useId(),
		descriptionError: useId(),
		category: useId(),
		kind: useId(),
		field: useId(),
		fieldError: useId(),
		startError: useId(),
		end: useId(),
		duration: useId(),
		endError: useId(),
		preview: useId(),
		effective: useId(),
	};
	const editing = initial;
	const [retroactive, setRetroactive] = useState(false);
	const [name, setName] = useState(
		initial?.name ?? initialSource?.habit.name ?? ""
	);
	// null: a repetition this version cannot edit (name only).
	const [draft, setDraft] = useState<HabitDraft | null>(() => {
		if (initial) return draftFromHabit(initial, today);
		if (initialSource)
			return {
				...emptyDraft(today),
				kind:
					initialSource.habit.schedule.type === "deadline"
						? "deadline"
						: "once",
				date: "",
				due: "",
			};
		return emptyDraft(today);
	});
	const [description, setDescription] = useState(
		initial?.description ?? initialSource?.habit.description ?? ""
	);
	const [end, setEnd] = useState(() => initialEnd(initial?.lifecycle));
	const [showEndError, setShowEndError] = useState(false);
	const [nameError, setNameError] = useState<string>();
	const [descriptionProblem, setDescriptionProblem] = useState<string>();
	const [errors, setErrors] = useState<DraftErrors>({});
	const [confirming, setConfirming] = useState<HabitFormValues | null>(null);
	const [source, setSource] = useState<ArchivedTask | null>(
		initialSource ?? null
	);
	const [archiveSearch, setArchiveSearch] = useState("");
	const [choosingSource, setChoosingSource] = useState(false);
	const [customized, setCustomized] = useState(!firstHabit);
	const [showDescription, setShowDescription] = useState(false);
	const [expanded, setExpanded] = useState(Boolean(initial));
	const task = !!draft && isTask(draft.kind);
	const [focusInvalid, setFocusInvalid] = useState(0);
	const formRef = useRef<HTMLFormElement>(null);
	// Apply each server rejection once so editing and retrying can clear it.
	const [lastError, setLastError] = useState<unknown>();
	if (saveError instanceof ApiClientError && saveError !== lastError) {
		setLastError(saveError);
		const paths = new Set<string>();
		if (
			saveError.code === "validation_error" &&
			Array.isArray(saveError.details)
		) {
			for (const issue of saveError.details as unknown[]) {
				if (
					issue &&
					typeof issue === "object" &&
					"path" in issue &&
					Array.isArray(issue.path)
				) {
					paths.add(String(issue.path[0]));
				}
			}
		}
		if (saveError.code === "date_out_of_range" && draft && !confirming?.reuse) {
			paths.add(isTask(draft.kind) ? "schedule" : "start_date");
		}
		if (paths.has("name")) setNameError("Revise o nome do hábito.");
		if (paths.has("description")) {
			setDescriptionProblem("Revise a descrição.");
			setShowDescription(true);
		}
		if (draft && (paths.has("schedule") || paths.has("start_date"))) {
			const fields = {
				weekdays: "weekdays",
				interval: "every",
				monthly_days: "monthDays",
				yearly: "day",
				once: "date",
				deadline: "due",
			} as const;
			const issues: DraftErrors = {};
			if (paths.has("start_date") && !isTask(draft.kind))
				issues.start = "Revise a data de início.";
			if (paths.has("schedule") || isTask(draft.kind))
				issues[fields[draft.kind]] = isTask(draft.kind)
					? "Revise a data da tarefa."
					: "Revise a repetição.";
			setErrors(issues);
			setExpanded(true);
		}
		if (paths.size) {
			setCustomized(true);
			setFocusInvalid(focusInvalid + 1);
		}
	}
	const rejectedDate =
		confirming?.reuse?.schedule &&
		saveError instanceof ApiClientError &&
		saveError.code === "date_out_of_range"
			? confirming.reuse.schedule.type === "once"
				? "date"
				: "due"
			: null;
	useEffect(() => {
		if (focusInvalid === 0 && !rejectedDate) return;
		const selector = rejectedDate
			? '[data-task-date] [aria-invalid="true"]'
			: '[aria-invalid="true"]';
		const field = formRef.current?.querySelector<HTMLElement>(selector);
		if (field?.getAttribute("role") === "group") {
			field.querySelector("button")?.focus();
		} else {
			field?.focus();
		}
	}, [focusInvalid, rejectedDate]);
	// 2.16.2: the state it opened with, normalized once; a habit refetched
	// while the form is open (another device) never moves it.
	const [baseline] = useState(() =>
		normalizeHabitForm({ name, description, draft })
	);
	const hasEndControl = draft !== null && !isTask(draft.kind);
	const built = useMemo(
		() => (draft ? buildFromDraft(draft, { today, editing }) : null),
		[draft, today, editing]
	);
	const period = built?.ok
		? formLifecycle(
				end,
				initial?.lifecycle,
				built.start_date,
				today,
				!hasEndControl
			)
		: undefined;
	const lifecycle = period?.changes.lifecycle;
	const endError = period?.error;
	const endEdited = Boolean(endError || lifecycle);
	const update = (changes: Partial<HabitDraft>) => {
		setRetroactive(false);
		setConfirming(null);
		setDraft((current) => (current ? { ...current, ...changes } : current));
	};

	const chooseSource = (task: ArchivedTask) => {
		setSource(task);
		setChoosingSource(false);
		setName(task.habit.name);
		setDescription(task.habit.description);
		setNameError(undefined);
		setDescriptionProblem(undefined);
		setErrors({});
		update({
			kind: task.habit.schedule.type === "deadline" ? "deadline" : "once",
			date: "",
			due: "",
		});
		formRef.current?.querySelector("input")?.focus();
	};

	const effectiveLifecycle = lifecycle ?? initial?.lifecycle;
	const endProblem = showEndError ? endError : undefined;
	const scheduleOptions = { timeZone, reschedules };
	const scheduleChanged =
		initial !== undefined &&
		built?.ok === true &&
		!sameSchedule(initial.schedule, built.schedule);
	const goalFields = useGoalFields(
		draft
			? {
					id: initial?.id ?? "",
					start_date: built?.ok
						? built.start_date
						: (initial?.start_date ?? today),
					schedule: built?.ok
						? built.schedule
						: (initial?.schedule ?? {
								type: "weekdays",
								days: [0, 1, 2, 3, 4, 5, 6],
							}),
					lifecycle: effectiveLifecycle,
					archived_at: initial?.archived_at ?? null,
					deleted_at: null,
				}
			: null,
		today,
		scheduleOptions,
		scheduleChanged,
		!!draft && isTask(draft.kind),
		() => setConfirming(null)
	);
	const dirty =
		weekly ||
		goalFields.dirty ||
		endEdited ||
		source !== null ||
		isHabitFormDirty(baseline, { name, description, draft });
	useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);

	const canCorrect = scheduleChanged && initial.start_date < today;
	const correction = canCorrect && retroactive;
	const edit = scheduleChanged
		? scheduleEdit(initial, today, correction)
		: undefined;
	const impact = useMemo(
		() =>
			correction && initial && built?.ok
				? scheduleImpactText(
						scheduleImpact(
							initial,
							built.schedule,
							today,
							{
								timeZone,
								reschedules,
							},
							effectiveLifecycle
						)
					)
				: undefined,
		[
			correction,
			initial,
			built,
			today,
			timeZone,
			reschedules,
			effectiveLifecycle,
		]
	);
	const confirmation =
		edit &&
		(correction
			? "Confirmar a correção dos dias anteriores? As conclusões serão preservadas."
			: edit.effective_from > today
				? `A nova repetição valerá a partir de ${formatDayMonthYear(edit.effective_from)}.`
				: "A nova repetição valerá a partir de hoje. O histórico anterior será preservado.");

	const preview =
		built?.ok === true && !endError
			? previewHabit(
					{
						id: initial?.id,
						lifecycle: effectiveLifecycle,
						schedule: built.schedule,
						start_date: built.start_date,
					},
					today,
					scheduleOptions
				)
			: null;
	// 2.16.0: postponements the new repetition would leave without effect.
	const orphanText =
		initial?.id !== undefined && built?.ok === true && edit
			? orphanNotice(
					orphanedReschedules(
						{
							id: initial.id,
							schedule: initial.schedule,
							schedule_history: initial.schedule_history,
							start_date: initial.start_date,
						},
						{ schedule: built.schedule, start_date: built.start_date },
						scheduleOptions.reschedules
					).filter((move) => move.effective >= edit.effective_from),
					{ schedule: built.schedule, start_date: built.start_date },
					today
				)
			: null;

	const handleSubmit = (event: FormEvent) => {
		event.preventDefault();
		if (pending || choosingSource || goalFields.busy) return;
		if (goalFields.retry) {
			goalFields.retry();
			return;
		}
		if (confirming) {
			onSubmit(confirming);
			return;
		}
		const parsedName = HabitName.safeParse(name);
		setNameError(parsedName.success ? undefined : "Dê um nome ao hábito.");
		setErrors(built && !built.ok ? built.errors : {});
		setShowEndError(true);
		const describedBad = descriptionError(description);
		setDescriptionProblem(describedBad ?? undefined);
		if (describedBad) setShowDescription(true);
		if (built && !built.ok) setExpanded(true);
		if (
			!parsedName.success ||
			(built && !built.ok) ||
			describedBad ||
			endError
		) {
			setFocusInvalid((previous) => previous + 1);
			return;
		}
		if (!goalFields.validate()) {
			setFocusInvalid((previous) => previous + 1);
			return;
		}
		const trimmed = description.trim();

		const values: HabitFormValues =
			built?.ok === true
				? {
						...(goalFields.saveGoal && { saveGoal: goalFields.saveGoal }),
						name: parsedName.data,
						description: trimmed,
						...(!initial || edit ? { schedule: built.schedule } : {}),
						...(edit && { schedule_edit: edit }),
						...(initial ? period?.changes : lifecycle && { lifecycle }),
						start_date: built.start_date,
					}
				: {
						name: parsedName.data,
						description: trimmed,
						start_date: initial?.start_date ?? today,
					};
		if (
			source &&
			(values.schedule?.type === "once" || values.schedule?.type === "deadline")
		) {
			setConfirming({
				...values,
				reuse: {
					source_id: source.habit.id,
					source_version: source.version,
					schedule: values.schedule,
				},
			});
		} else if (edit || orphanText !== null) setConfirming(values);
		else onSubmit(values);
	};

	// Center the dialog in the visible area when a software keyboard covers the layout viewport.
	useEffect(() => {
		const viewport = window.visualViewport;
		const dialog = formRef.current?.closest<HTMLElement>('[role="dialog"]');
		if (!viewport || !dialog) return;
		const resize = () => {
			dialog.style.maxHeight = Math.max(0, viewport.height - 24) + "px";
			dialog.style.top = viewport.offsetTop + viewport.height / 2 + "px";
		};
		resize();
		viewport.addEventListener("resize", resize);
		viewport.addEventListener("scroll", resize);
		return () => {
			viewport.removeEventListener("resize", resize);
			viewport.removeEventListener("scroll", resize);
		};
	}, []);
	const notice = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (
			(confirming || error) &&
			!formRef.current?.querySelector('[aria-invalid="true"]')
		)
			notice.current?.scrollIntoView?.({ block: "nearest" });
	}, [confirming, error]);
	const fieldError = (key: keyof DraftErrors) =>
		errors[key] || rejectedDate === key ? ids.fieldError : undefined;
	const kindError = draft
		? rejectedDate
			? "Escolha uma nova data dentro do período permitido."
			: (errors.weekdays ??
				errors.every ??
				errors.monthDays ??
				errors.date ??
				errors.day ??
				errors.due)
		: undefined;
	// 2.13.0: a task whose due date went by keeps it (read only).
	const lockedDue =
		initial && isDeadlinePast(initial.schedule, today)
			? (draftFromHabit(initial, today)?.due ?? null)
			: null;
	// "Começa em": new habits (except single dates) and the interval's anchor.
	const showStart =
		draft !== null &&
		draft.kind !== "once" &&
		draft.kind !== "deadline" &&
		(!initial || draft.kind === "interval");

	if (weekly && onWeeklySaved)
		return (
			<WeeklyForm
				today={today}
				initialName={name}
				initialDescription={description}
				onSaved={onWeeklySaved}
				onBack={(n, d) => {
					setName(n);
					setDescription(d);
					setWeekly(false);
				}}
			/>
		);
	if (goalFields.retry)
		return (
			<div className="grid gap-4 p-6">
				{dialogTitle && <DialogTitle>Salvar meta</DialogTitle>}
				<p role="status">
					{goalFields.busy
						? "Salvando meta…"
						: "A rotina foi salva, mas a meta não. Tente novamente ou reabra a edição para conferir a vigência."}
				</p>
				<Button disabled={goalFields.busy} onClick={goalFields.retry}>
					Tentar salvar meta
				</Button>
			</div>
		);
	return (
		<form
			ref={formRef}
			noValidate
			onSubmit={handleSubmit}
			onKeyDownCapture={(event) => {
				if (
					event.key !== "Enter" ||
					!event.ctrlKey ||
					event.altKey ||
					event.shiftKey ||
					event.nativeEvent.isComposing ||
					!event.currentTarget.contains(event.target as Node)
				)
					return;
				event.preventDefault();
				if (!event.repeat && !pending) event.currentTarget.requestSubmit();
			}}
			className="flex min-h-0 flex-col"
		>
			{dialogTitle && (
				<DialogHeader className="shrink-0 px-4 py-3 pr-14 sm:px-6 sm:pr-14">
					<DialogTitle>
						{task
							? initial
								? "Editar tarefa"
								: "Nova tarefa"
							: initial
								? "Editar hábito"
								: dialogTitle}
					</DialogTitle>
					<DialogDescription className="sr-only">
						{initial && !task
							? "Por padrão, a nova repetição vale a partir de hoje."
							: task
								? "Escolha uma data ou um prazo."
								: "Começa a contar na data escolhida e não muda os dias anteriores."}
					</DialogDescription>
				</DialogHeader>
			)}
			<div className="@container flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain px-4 py-2 [scroll-padding:1rem] sm:px-6">
				{customized && draft !== null && (
					<div className="flex flex-col gap-2">
						<span id={ids.category} className="text-sm font-semibold">
							Tipo
						</span>
						<RadioPicker
							value={isTask(draft.kind) ? "task" : "routine"}
							options={CATEGORIES}
							labelledBy={ids.category}
							onChange={(category) => {
								setSource(null);
								setChoosingSource(false);
								setErrors({});
								update({ kind: category === "task" ? "once" : "weekdays" });
							}}
						/>
					</div>
				)}
				<div className="flex flex-col gap-2">
					<div className="flex flex-wrap items-center justify-between gap-1">
						<Label htmlFor={ids.name}>
							{choosingSource ? "Buscar tarefa anterior" : "Nome"}
						</Label>
						{allowArchivedReuse &&
							draft !== null &&
							isTask(draft.kind) &&
							!choosingSource && (
								<Button
									type="button"
									variant="ghost"
									aria-expanded={choosingSource}
									onClick={() => {
										setConfirming(null);
										setArchiveSearch(source ? "" : name);
										setChoosingSource(true);
										document.getElementById(ids.name)?.focus();
									}}
								>
									{source ? "Trocar tarefa de origem" : "Usar tarefa anterior"}
								</Button>
							)}
					</div>
					<Input
						id={ids.name}
						value={choosingSource ? archiveSearch : name}
						maxLength={120}
						placeholder={
							choosingSource
								? "Buscar pelo nome"
								: task
									? "Ex.: pagar a conta"
									: "Ex.: ler 20 páginas"
						}
						autoComplete="off"
						autoFocus={autoFocusName}
						aria-invalid={nameError ? true : undefined}
						aria-describedby={nameError ? ids.nameError : undefined}
						onChange={(event) => {
							setConfirming(null);
							if (choosingSource) setArchiveSearch(event.target.value);
							else setName(event.target.value);
						}}
					/>
					{choosingSource && (
						<>
							<ArchivedTaskPicker
								search={archiveSearch}
								onChoose={(task) => {
									chooseSource(task);
									document.getElementById(ids.name)?.focus();
								}}
							/>
							<Button
								variant="ghost"
								type="button"
								onClick={() => {
									setChoosingSource(false);
									document.getElementById(ids.name)?.focus();
								}}
							>
								Cancelar busca
							</Button>
						</>
					)}
					{source && !choosingSource && (
						<p className="text-sm text-night-muted">
							Origem: {source.habit.name}
						</p>
					)}
					<FieldError id={ids.nameError}>{nameError}</FieldError>
				</div>

				{!customized && (
					<div className="flex flex-col items-start gap-2">
						<p>Todos os dias, a partir de hoje</p>
						<Button
							variant="outline"
							type="button"
							onClick={() => setCustomized(true)}
						>
							Personalizar frequência e datas
						</Button>
					</div>
				)}
				{customized &&
					(draft === null ? (
						<p className="rounded-md border border-night-border p-3 text-sm text-night-muted">
							{UNSUPPORTED_SCHEDULE_TEXT}. Atualize o app para mudar a
							repetição; aqui você pode renomear o hábito.
						</p>
					) : (
						<>
							<div className="flex flex-col gap-2">
								{!task && (
									<button
										type="button"
										aria-expanded={expanded}
										className="flex min-h-touch items-center gap-2 rounded-md border border-night-border-control bg-night-bg px-3 text-left text-sm"
										onClick={() => setExpanded(!expanded)}
									>
										<span className="font-semibold">Frequência</span>
										<span className="ml-auto text-night-muted">
											{expanded
												? "Personalizar"
												: draft.kind === "weekdays" &&
													  draft.weekdays.length === 7
													? "Todos os dias"
													: (preview?.summary ?? "Personalizar")}
										</span>
										<ChevronDownIcon
											className={cn(
												"size-4 shrink-0",
												expanded && "rotate-180"
											)}
											aria-hidden
										/>
									</button>
								)}
								{(expanded || task) && (
									<>
										{initial && !task && (
											<p className="text-sm text-night-muted">
												Para passar a uma meta semanal flexível, crie outra
												rotina. Encerre esta separadamente em Hábitos para
												preservar a agenda anterior.
											</p>
										)}
										{!initial && !task && onWeeklySaved && (
											<Button
												type="button"
												variant="outline"
												onClick={() => setWeekly(true)}
											>
												Meta semanal flexível
											</Button>
										)}
										<span id={ids.kind} className="text-sm font-semibold">
											{isTask(draft.kind) ? "Agendamento" : "Repetição"}
										</span>
										<RadioPicker
											value={draft.kind}
											onChange={(kind) => update({ kind })}
											labelledBy={ids.kind}
											options={REPEAT_KINDS.filter(
												({ kind }) => isTask(kind) === isTask(draft.kind)
											).map((option) =>
												option.kind === "once"
													? { ...option, label: "Em uma data" }
													: option
											)}
										/>
									</>
								)}
							</div>
							{(expanded || task) && (
								<div
									className="flex flex-col gap-2"
									data-task-date={isTask(draft.kind) ? "" : undefined}
								>
									{draft.kind === "weekdays" && (
										<>
											<span id={ids.field} className="text-sm font-semibold">
												Em quais dias da semana?
											</span>
											<WeekdayPicker
												value={draft.weekdays}
												onChange={(weekdays) => update({ weekdays })}
												labelledBy={ids.field}
												describedBy={fieldError("weekdays")}
											/>
										</>
									)}
									{draft.kind === "interval" && (
										<>
											<Label htmlFor={ids.field}>A cada quantos dias?</Label>
											<Input
												id={ids.field}
												type="number"
												inputMode="numeric"
												min={1}
												max={366}
												className="w-32"
												value={draft.every}
												aria-invalid={errors.every ? true : undefined}
												aria-describedby={fieldError("every")}
												onChange={(event) =>
													update({ every: event.target.value })
												}
											/>
										</>
									)}
									{draft.kind === "monthly_days" && (
										<>
											<span id={ids.field} className="text-sm font-semibold">
												Em quais dias do mês?
											</span>
											<MonthDayPicker
												value={draft.monthDays}
												onChange={(monthDays) => update({ monthDays })}
												labelledBy={ids.field}
												describedBy={fieldError("monthDays")}
											/>
											<p className="text-xs text-night-subtle">
												Em meses sem o dia escolhido (como 31 ou 30 em
												fevereiro), vale o último dia do mês.
											</p>
										</>
									)}
									{draft.kind === "once" && (
										<DateField
											today={today}
											label="Em qual data?"
											value={draft.date}
											min={
												initial && initial.start_date > today
													? initial.start_date
													: today
											}
											invalid={Boolean(fieldError("date"))}
											describedBy={fieldError("date")}
											onChange={(date) => update({ date })}
										/>
									)}
									{draft.kind === "deadline" &&
										(lockedDue ? (
											<div className="flex flex-col gap-1">
												<p className="text-sm font-semibold">
													Até quando: {formatDayMonthYear(lockedDue)}
												</p>
												<p className="text-sm text-night-muted">
													{DEADLINE_LOCKED}
												</p>
											</div>
										) : (
											<DateField
												label="Até quando?"
												value={draft.due}
												min={today}
												max={latestDueDate(today)}
												invalid={Boolean(fieldError("due"))}
												describedBy={fieldError("due")}
												onChange={(due) => update({ due })}
											/>
										))}
									{draft.kind === "yearly" && (
										<fieldset className="flex flex-col gap-2">
											<legend className="text-sm font-semibold">
												Em qual dia do ano?
											</legend>
											<div className="flex flex-wrap gap-2">
												<Select
													aria-label="Dia"
													value={draft.day}
													aria-invalid={errors.day ? true : undefined}
													aria-describedby={fieldError("day")}
													onChange={(event) =>
														update({ day: Number(event.target.value) })
													}
												>
													{MONTH_DAYS.map((day) => (
														<option key={day} value={day}>
															{day}
														</option>
													))}
												</Select>
												<Select
													aria-label="Mês"
													value={draft.month}
													onChange={(event) =>
														update({ month: Number(event.target.value) })
													}
												>
													{MONTH_NAMES.map((month, index) => (
														<option key={month} value={index + 1}>
															{month}
														</option>
													))}
												</Select>
											</div>
											{draft.month === 2 && draft.day === 29 && (
												<p className="text-xs text-night-subtle">
													Em anos não bissextos, vale 28/02.
												</p>
											)}
										</fieldset>
									)}
									<FieldError id={ids.fieldError}>{kindError}</FieldError>
								</div>
							)}
							{showStart && (
								<div className="flex flex-col gap-2">
									<DateField
										label="Começa em"
										value={draft.start}
										min={today}
										invalid={Boolean(errors.start)}
										describedBy={errors.start ? ids.startError : undefined}
										onChange={(start) => update({ start })}
									/>
									<FieldError id={ids.startError}>{errors.start}</FieldError>
								</div>
							)}
							{hasEndControl && (
								<div className="flex flex-col gap-2">
									<span id={ids.end} className="text-sm font-semibold">
										Término
									</span>
									<RadioPicker
										value={end.mode}
										labelledBy={ids.end}
										options={END_OPTIONS}
										onChange={(mode) => {
											setConfirming(null);
											setShowEndError(false);
											setEnd({ ...end, mode });
										}}
									/>
									{end.mode === "date" && (
										<DateField
											label="Último dia"
											value={end.date}
											min={initial?.start_date || draft.start || today}
											invalid={Boolean(endProblem)}
											describedBy={endProblem ? ids.endError : undefined}
											onChange={(date) => {
												setConfirming(null);
												setEnd({ ...end, date });
											}}
										/>
									)}
									{end.mode === "duration" && (
										<>
											<Label htmlFor={ids.duration}>Duração em dias</Label>
											<Input
												type="number"
												min={1}
												step={1}
												inputMode="numeric"
												className="w-32"
												id={ids.duration}
												aria-invalid={endProblem ? true : undefined}
												aria-describedby={endProblem ? ids.endError : undefined}
												value={end.days}
												onChange={(event) => {
													setConfirming(null);
													setEnd({ ...end, days: event.target.value });
												}}
											/>
											<p className="text-sm text-night-muted">
												Dias corridos a partir de{" "}
												{formatDayMonthYear(
													initial?.start_date || draft.start || today
												)}
												, incluindo o primeiro dia.
											</p>
										</>
									)}
									<FieldError id={ids.endError}>{endProblem}</FieldError>
								</div>
							)}
							{goalFields.controls}
							<p
								id={ids.preview}
								aria-live="polite"
								className="rounded-md border border-night-border bg-night-bg px-3 py-2 text-sm"
							>
								{preview ? (
									<>
										{preview.summary}
										{goalFields.summary && (
											<span className="block text-night-muted">
												{goalFields.summary}
											</span>
										)}
										{hasEndControl && effectiveLifecycle?.end_date && (
											<span className="block">
												Até {formatDayMonthYear(effectiveLifecycle.end_date)},
												inclusive.
											</span>
										)}
										{preview.next && (
											<span className="block text-night-muted">
												{preview.next}
											</span>
										)}
									</>
								) : (
									<span className="text-night-muted">
										{isTask(draft.kind)
											? "Escolha a nova data."
											: "Complete a repetição."}
									</span>
								)}
							</p>
						</>
					))}

				{canCorrect && (
					<div className="flex flex-col gap-2">
						<span id={ids.effective} className="text-sm font-semibold">
							Quando aplicar a nova repetição?
						</span>
						<RadioPicker
							value={correction ? "past" : "today"}
							options={
								[
									{ kind: "today", label: "A partir de hoje" },
									{ kind: "past", label: "Corrigir desde o início" },
								] as const
							}
							labelledBy={ids.effective}
							onChange={(value) => {
								setRetroactive(value === "past");
								setConfirming(null);
							}}
						/>
						<p
							aria-live="polite"
							className={
								correction
									? "text-sm text-night-warning"
									: "text-sm text-night-muted"
							}
						>
							{impact ? (
								<>
									Desde {formatDayMonthYear(initial.start_date)}. {impact}
								</>
							) : (
								"Os dias anteriores mantêm a repetição que estava em vigor."
							)}
						</p>
					</div>
				)}
				{customized && (
					<>
						<button
							className="flex min-h-touch items-center gap-2 text-left text-sm font-semibold"
							aria-expanded={showDescription}
							type="button"
							onClick={() => setShowDescription(!showDescription)}
						>
							Descrição (opcional)
							{!showDescription && description.trim() && (
								<span className="min-w-0 flex-1 truncate font-normal text-night-muted">
									{plainDescription(description)}
								</span>
							)}
							<ChevronDownIcon
								aria-hidden
								className={cn(
									"ml-auto size-4 shrink-0",
									showDescription && "rotate-180"
								)}
							/>
						</button>
						{showDescription && (
							<div className="flex flex-col gap-2">
								<Label className="sr-only" htmlFor={ids.description}>
									Descrição (opcional)
								</Label>
								<Textarea
									id={ids.description}
									value={description}
									rows={3}
									placeholder="Detalhes, passos, links…"
									aria-invalid={descriptionProblem ? true : undefined}
									aria-describedby={
										descriptionProblem
											? `${ids.descriptionHint} ${ids.descriptionError}`
											: ids.descriptionHint
									}
									onChange={(event) => {
										setConfirming(null);
										setDescription(event.target.value);
									}}
								/>
								<div
									id={ids.descriptionHint}
									className="flex justify-between gap-3 text-sm text-night-muted"
								>
									<span>{DESCRIPTION_HINT}</span>
									{description.length >= DESCRIPTION_COUNTER_FROM && (
										<span
											className={cn(
												"shrink-0 tabular-nums",
												description.trim().length > DESCRIPTION_MAX_LENGTH &&
													"text-night-danger"
											)}
										>
											{description.trim().length} de {DESCRIPTION_MAX_LENGTH}
										</span>
									)}
								</div>
								<FieldError id={ids.descriptionError}>
									{descriptionProblem}
								</FieldError>
							</div>
						)}
					</>
				)}
				<div ref={notice} className="empty:hidden">
					<FieldError>{rejectedDate ? undefined : error}</FieldError>

					{confirming && (
						<p
							role="alert"
							className="rounded-md border border-night-warning/50 bg-night-warning-surface px-3 py-2 text-sm text-night-warning"
						>
							{confirming.reuse && (
								<>
									Agendar nova data para <strong>{confirming.name}</strong>? O
									histórico anterior continua reunido nesta tarefa.
								</>
							)}
							{confirmation}
							{orphanText && <span className="block">{orphanText}</span>}
						</p>
					)}
				</div>
			</div>
			<div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-night-border px-4 py-3 sm:px-6">
				{confirming && (
					<Button
						type="button"
						variant="outline"
						onClick={() => setConfirming(null)}
					>
						Cancelar
					</Button>
				)}
				<Button
					type="submit"
					variant="default"
					disabled={pending || choosingSource}
					aria-keyshortcuts="Control+Enter"
					title="Ctrl + Enter"
				>
					{pending
						? "Salvando…"
						: confirming
							? confirming.reuse
								? "Confirmar nova data"
								: correction
									? "Confirmar correção"
									: "Confirmar alteração"
							: !initial && task
								? "Criar tarefa"
								: submitLabel}
				</Button>
			</div>
		</form>
	);
}
