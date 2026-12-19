import { useWeeklyFields, WeeklyPreview } from "../weekly/weekly-fields.tsx";
import { useWeeklies } from "../weekly/use-weeklies.ts";
import {
	weeklyMutations,
	startOfWeek,
	addDays,
	keyAfterLast,
} from "@habits/core";
import { useServices } from "@/data/services.ts";
import { useRecordWeekly } from "@/data/hooks.ts";
import { useGoalFields } from "./goal-fields.tsx";
import type { SaveFormGoal } from "@habits/core";
import { FieldToggle } from "./habit-form-controls.tsx";
import {
	descriptionSummary,
	firstIssue,
	type InvalidTarget,
	type FormMode,
} from "./form-display.ts";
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
	addMonths,
	buildFromDraft,
	clampDayToMonth,
	daysInAnyYear,
	DEADLINE_LOCKED,
	DESCRIPTION_COUNTER_FROM,
	DESCRIPTION_HINT,
	descriptionError,
	type DraftErrors,
	draftFromHabit,
	emptyDraft,
	formLifecycle,
	formatDayMonthYear,
	formatSchedule,
	type HabitDraft,
	initialEnd,
	isDeadlinePast,
	isHabitFormDirty,
	latestDueDate,
	type LifecycleChange,
	MONTH_NAMES,
	NO_RESCHEDULES,
	normalizeHabitForm,
	orphanedReschedules,
	orphanNotice,
	previewHabit,
	scheduleEdit,
	scheduleImpact,
	scheduleImpactText,
	REPEAT_KINDS,
	type RepeatKind,
	type RescheduleIndex,
	UNSUPPORTED_SCHEDULE_TEXT,
} from "@habits/core";
import {
	type Ref,
	type RefObject,
	useEffect,
	useLayoutEffect,
	useId,
	useMemo,
	useImperativeHandle,
	useRef,
	useState,
} from "react";
import {
	AccessibilityInfo,
	type NativeSyntheticEvent,
	Pressable,
	Text,
	TextInput,
	type TextInputKeyPressEventData,
	View,
} from "react-native";
import { DataError } from "@/data/errors.ts";
import { capitalizeFirst, weekdayInitial, weekdayName } from "@/lib/format.ts";
import { usePalette } from "@/ui/theme.tsx";
import { Button } from "@/ui/button.tsx";
import { Choice } from "@/ui/choice.tsx";
import { ConfirmDialog } from "@/ui/confirm-dialog.tsx";
import { DatePicker } from "@/ui/date-picker.tsx";
import { MonthDayPicker } from "@/ui/month-day-picker.tsx";
import { FieldError, TextField } from "@/ui/text-field.tsx";
import { useReducedMotion } from "@/ui/use-reduced-motion.ts";
import { ArchivedTaskPicker } from "./archived-task-picker.tsx";

const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];
const CATEGORIES = [
	{ kind: "routine", label: "Rotina" },
	{ kind: "task", label: "Tarefa" },
] as const;

const isTask = (kind: RepeatKind) => kind === "once" || kind === "deadline";

export interface HabitFormValues extends LifecycleChange {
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

/** Confirmation prompt emitted by `HabitForm` (so sheets render it inline in their `overlay`). */
export interface HabitConfirmRequest {
	title: string;
	body: string;
	cancelLabel: string;
	confirmLabel: string;
	onConfirm: () => void;
}

export interface HabitFormScrollTarget {
	scrollTo: (options: { y?: number; animated?: boolean }) => void;
}

type KeyEventWithModifiers = TextInputKeyPressEventData & {
	ctrlKey?: boolean;
	altKey?: boolean;
	shiftKey?: boolean;
	metaKey?: boolean;
};

function toggled(values: number[], value: number): number[] {
	return values.includes(value)
		? values.filter((v) => v !== value)
		: [...values, value].sort((a, b) => a - b);
}

/** Sunday = 0 ... Saturday = 6, as 44 dp toggle buttons. */
export function WeekdayPicker({
	value,
	onChange,
}: {
	value: number[];
	onChange: (days: number[]) => void;
}) {
	return (
		<View className="flex-row flex-wrap gap-1">
			{[WEEKDAYS.slice(0, 4), WEEKDAYS.slice(4)].map((days) => (
				<View key={days[0]} className="flex-row gap-1">
					{days.map((day) => (
						<Choice
							key={day}
							label={weekdayInitial(day)}
							accessibilityLabel={weekdayName(day)}
							selected={value.includes(day)}
							className="size-touch px-0"
							onPress={() => onChange(toggled(value, day))}
						/>
					))}
				</View>
			))}
		</View>
	);
}

/**
 * "Todo ano": a month calendar like "Começa em", the arrows paging through
 * the months (December → January wraps), without a year (a yearly habit has
 * none, so no weekday header). The shown month is local; a tap picks that
 * month and day.
 */
function YearlyDatePicker({
	month,
	day,
	onChange,
}: {
	month: number;
	day: number;
	onChange: (month: number, day: number) => void;
}) {
	const [shown, setShown] = useState(month);
	// Any year works for paging months; only `month` is used.
	const step = (delta: number) =>
		setShown(addMonths({ year: 2024, month: shown }, delta).month);
	return (
		<MonthDayPicker
			title={capitalizeFirst(MONTH_NAMES[shown - 1] ?? "")}
			days={daysInAnyYear(shown)}
			role="radio"
			selected={(value) => shown === month && value === day}
			onPress={(value) => onChange(shown, clampDayToMonth(shown, value))}
			onPrevious={() => step(-1)}
			onNext={() => step(1)}
		/>
	);
}

function sameSchedule(a: StoredSchedule, b: Schedule): boolean {
	return JSON.stringify(a) === JSON.stringify(b);
}

function errorCodeAndDetails(err: unknown): {
	code?: string;
	details?: unknown;
} {
	if (err instanceof DataError) {
		return { code: err.code, details: err.details };
	}
	if (err instanceof ApiClientError) {
		return { code: err.code, details: err.details };
	}
	return {};
}

/**
 * The habit form (habits screens and sheets): category, name (or archived-task
 * search in reuse mode), scheduling, preview and optional description.
 * Validation, the schedule built from the fields and the preview all come from
 * `@habits/core` (`buildFromDraft`, `previewHabit`), matching the web.
 */
export function HabitForm({
	initial: openingHabit,
	today,
	timeZone,
	reschedules = NO_RESCHEDULES,
	submitRef,
	onMode,
	pending = false,
	firstHabit = false,
	allowArchivedReuse = false,
	error,
	saveError,
	nameRef,
	scrollRef,
	onConfirmRequest,
	onDirtyChange,
	onWeeklyCreated,
	onSubmit,
}: {
	/** The habit being edited (absent: a new habit). */
	initial?: HabitFormInitial;
	today: CalendarDate;
	timeZone: string;
	/**
	 * The user's postponed occurrences (2.16.0), for an edited habit: the
	 * preview's next date and the notice about the ones a new repetition
	 * leaves without effect. A new habit has none.
	 */
	reschedules?: RescheduleIndex;
	submitRef: Ref<() => void>;
	onMode: (mode: FormMode | null) => void;
	pending?: boolean;
	/** First-habit simplified entry (daily from today, with "Personalizar"). */
	firstHabit?: boolean;
	/** Enables "Usar tarefa anterior" when creating a task. */
	allowArchivedReuse?: boolean;
	/** A failure to save, shown above the button; the typed values stay. */
	error?: string;
	/** Raw API/repository error for mapping server validation paths to fields. */
	saveError?: unknown;
	/** The name input, for focusing it when a sheet opens. */
	nameRef?: Ref<TextInput>;
	/** Parent scroll view for scrolling the first invalid field above the keyboard. */
	scrollRef?: RefObject<HabitFormScrollTarget | null>;
	/**
	 * When inside a `BottomSheet` Modal, delegates confirmation to the sheet's
	 * inline `overlay` (`ConfirmDialog inline`) so two Modals never stack.
	 */
	onConfirmRequest?: (request: HabitConfirmRequest | null) => void;
	/**
	 * 2.16.2: whether the fields differ from the ones the form opened with
	 * (core's `isHabitFormDirty`), called only when that changes.
	 */
	onWeeklyCreated?: () => void;
	onDirtyChange?: (dirty: boolean) => void;
	onSubmit: (values: HabitFormValues) => void;
}) {
	const palette = usePalette();
	const [initial] = useState(openingHabit);
	const reduced = useReducedMotion();
	const nameLabelId = useId();
	const editing = initial;
	const [retroactive, setRetroactive] = useState(false);
	const [name, setName] = useState(initial?.name ?? "");
	// null: a repetition this version cannot edit (name only).
	const [draft, setDraft] = useState<HabitDraft | null>(() =>
		initial ? draftFromHabit(initial, today) : emptyDraft(today)
	);
	const [description, setDescription] = useState(initial?.description ?? "");
	const [originalLifecycle] = useState(initial?.lifecycle);
	const [end, setEnd] = useState(() => initialEnd(originalLifecycle));
	const [showEndError, setShowEndError] = useState(false);
	const [nameError, setNameError] = useState<string>();
	const [descriptionProblem, setDescriptionProblem] = useState<string>();
	const [errors, setErrors] = useState<DraftErrors>({});
	const [source, setSource] = useState<ArchivedTask | null>(null);
	const [archiveSearch, setArchiveSearch] = useState("");
	const [choosingSource, setChoosingSource] = useState(false);
	const [weeklyMode, setWeeklyMode] = useState(false);
	const weekly = weeklyMode && draft && !isTask(draft.kind);
	const weeks = useWeeklies();
	const fields = useWeeklyFields();
	const services = useServices();
	const recordWeekly = useRecordWeekly();
	const sending = useRef(false);
	const [weeklyError, setWeeklyError] = useState("");
	const [frequencyOpen, setFrequencyOpen] = useState(false);
	const [startOpen, setStartOpen] = useState(false);
	const [endOpen, setEndOpen] = useState(false);
	const [descriptionOpen, setDescriptionOpen] = useState(false);
	const durationInputRef = useRef<TextInput>(null);
	const [customized, setCustomized] = useState(!firstHabit);
	const mode: FormMode = choosingSource
		? "search"
		: draft && isTask(draft.kind)
			? "task"
			: "routine";
	useLayoutEffect(() => {
		onMode(mode);
		return () => onMode(null);
	}, [mode, onMode]);
	const [rejectedDate, setRejectedDate] = useState<"date" | "due" | null>(null);
	const [localConfirm, setLocalConfirm] = useState<HabitConfirmRequest | null>(
		null
	);
	const [lastError, setLastError] = useState<unknown>();
	const [invalidTarget, setInvalidTarget] = useState<{
		nonce: number;
		target: InvalidTarget;
	} | null>(null);

	const internalNameRef = useRef<TextInput>(null);
	const descriptionInputRef = useRef<TextInput>(null);
	const intervalInputRef = useRef<TextInput>(null);
	const scheduleContainerRef = useRef<View>(null);
	const startContainerRef = useRef<View>(null);
	const endContainerRef = useRef<View>(null);
	const yOffsets = useRef<{
		name: number;
		description: number;
		schedule: number;
		start: number;
		end: number;
	}>({ name: 0, description: 0, schedule: 0, start: 0, end: 0 });

	useImperativeHandle(nameRef, () => internalNameRef.current as TextInput, []);

	const showConfirm = (request: HabitConfirmRequest | null) => {
		if (onConfirmRequest) onConfirmRequest(request);
		else setLocalConfirm(request);
	};

	const triggerInvalidFeedback = (target: InvalidTarget) => {
		if (target.field === "description") setDescriptionOpen(true);
		if (target.field === "schedule") setFrequencyOpen(true);
		if (target.field === "start") setStartOpen(true);
		if (target.field === "end") setEndOpen(true);
		setInvalidTarget((prev) => ({
			nonce: (prev?.nonce ?? 0) + 1,
			target,
		}));
	};

	useEffect(() => {
		if (!invalidTarget) return;
		const { field, message } = invalidTarget.target;
		const timer = setTimeout(() => {
			const y = yOffsets.current[field];
			scrollRef?.current?.scrollTo({
				y: Math.max(0, y - 16),
				animated: !reduced,
			});
			if (field === "name") {
				internalNameRef.current?.focus();
			} else if (field === "description") {
				descriptionInputRef.current?.focus();
			} else if (field === "schedule") {
				if (draft?.kind === "interval") {
					intervalInputRef.current?.focus();
				} else if (scheduleContainerRef.current) {
					AccessibilityInfo.sendAccessibilityEvent(
						scheduleContainerRef.current,
						"focus"
					);
				}
			} else if (field === "end" && durationInputRef.current) {
				durationInputRef.current.focus();
			} else if (field === "end" && endContainerRef.current) {
				AccessibilityInfo.sendAccessibilityEvent(
					endContainerRef.current,
					"focus"
				);
			} else if (field === "start" && startContainerRef.current) {
				AccessibilityInfo.sendAccessibilityEvent(
					startContainerRef.current,
					"focus"
				);
			}
			AccessibilityInfo.announceForAccessibility(message);
			setInvalidTarget(null);
		}, 60);
		return () => clearTimeout(timer);
	}, [invalidTarget, draft?.kind, reduced, scrollRef]);

	// Map server field rejections once so editing and retrying can clear them.
	if (
		saveError !== undefined &&
		saveError !== null &&
		saveError !== lastError
	) {
		const { code, details } = errorCodeAndDetails(saveError);
		if (code === "validation_error" || code === "date_out_of_range") {
			setLastError(saveError);
			const paths = new Set<string>();
			if (code === "validation_error" && Array.isArray(details)) {
				for (const issue of details as unknown[]) {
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
			let nextRejected: "date" | "due" | null = null;
			if (code === "date_out_of_range" && draft) {
				if (source !== null && isTask(draft.kind)) {
					nextRejected = draft.kind === "once" ? "date" : "due";
					setRejectedDate(nextRejected);
				}
				paths.add(isTask(draft.kind) ? "schedule" : "start_date");
			}
			let nextNameMsg: string | undefined;
			let nextDescMsg: string | undefined;
			const issues: DraftErrors = {};
			if (paths.has("name")) {
				nextNameMsg = "Revise o nome do hábito.";
				setNameError(nextNameMsg);
			}
			if (paths.has("description")) {
				nextDescMsg = "Revise a descrição.";
				setDescriptionProblem(nextDescMsg);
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
				if (paths.has("start_date") && !isTask(draft.kind)) {
					issues.start = "Revise a data de início.";
				}
				if (paths.has("schedule") || isTask(draft.kind)) {
					issues[fields[draft.kind]] = nextRejected
						? "Escolha uma nova data dentro do período permitido."
						: isTask(draft.kind)
							? "Revise a data da tarefa."
							: "Revise a repetição.";
				}
				setErrors(issues);
			}
			if (paths.size > 0) {
				setCustomized(true);
				const target = firstIssue(nextNameMsg, issues, undefined, nextDescMsg);
				if (target) triggerInvalidFeedback(target);
			}
		}
	}

	// 2.16.2: the state it opened with, normalized once; a habit changed by a
	// sync while the form is open never moves it.
	const [baseline] = useState(() =>
		normalizeHabitForm({ name, description, draft })
	);
	const built = useMemo(
		() => (draft ? buildFromDraft(draft, { today, editing }) : null),
		[draft, today, editing]
	);
	const start = built?.ok
		? built.start_date
		: initial?.start_date || draft?.start || today;
	const period: { changes: LifecycleChange; error?: string } = draft
		? formLifecycle(end, originalLifecycle, start, today, isTask(draft.kind))
		: { changes: {} };
	const lifecycle = period.changes.lifecycle ?? originalLifecycle;
	const update = (changes: Partial<HabitDraft>) => {
		setRetroactive(false);
		showConfirm(null);
		setRejectedDate(null);
		setErrors((previous) =>
			changes.kind !== undefined
				? {}
				: changes.start !== undefined
					? { ...previous, start: undefined }
					: { start: previous.start }
		);
		setDraft((current) => (current ? { ...current, ...changes } : current));
	};

	const chooseSource = (task: ArchivedTask) => {
		setSource(task);
		setDescriptionOpen(false);
		setChoosingSource(false);
		setName(task.habit.name);
		setDescription(task.habit.description);
		setNameError(undefined);
		setDescriptionProblem(undefined);
		setErrors({});
		setRejectedDate(null);
		update({
			kind: task.habit.schedule.type === "deadline" ? "deadline" : "once",
			date: "",
			due: "",
		});
		internalNameRef.current?.focus();
	};

	// 2.13.0: a task whose due date went by keeps it (read only).
	const lockedDue =
		initial && isDeadlinePast(initial.schedule, today)
			? (draftFromHabit(initial, today)?.due ?? null)
			: null;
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
					lifecycle: lifecycle,
					archived_at: initial?.archived_at ?? null,
					deleted_at: null,
				}
			: null,
		today,
		scheduleOptions,
		scheduleChanged,
		!!draft && isTask(draft.kind),
		() => showConfirm(null)
	);
	const dirty =
		weeklyMode ||
		goalFields.dirty ||
		source !== null ||
		!!period.error ||
		!!period.changes.lifecycle ||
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
							lifecycle
						)
					)
				: undefined,
		[correction, initial, built, today, timeZone, reschedules, lifecycle]
	);
	const confirmation =
		edit &&
		(correction
			? "Confirmar a correção dos dias anteriores? As conclusões serão preservadas."
			: edit.effective_from > today
				? `A nova repetição valerá a partir de ${formatDayMonthYear(edit.effective_from)}.`
				: "A nova repetição valerá a partir de hoje. O histórico anterior será preservado.");

	const preview =
		built?.ok === true && !period.error
			? previewHabit(
					{
						id: initial?.id,
						lifecycle,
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
						reschedules
					).filter((move) => move.effective >= edit.effective_from),
					{ schedule: built.schedule, start_date: built.start_date },
					today
				)
			: null;

	const submit = () => {
		if (pending || choosingSource || goalFields.busy) return;
		if (goalFields.retry) {
			goalFields.retry();
			return;
		}
		const parsedName = HabitName.safeParse(name);
		const nextNameError = parsedName.success
			? undefined
			: "Dê um nome ao hábito.";
		const nextErrors = built && !built.ok ? built.errors : {};
		const describedBad = descriptionError(description);
		const nextDescProblem = describedBad ?? undefined;
		setNameError(nextNameError);
		setErrors(nextErrors);
		setDescriptionProblem(nextDescProblem);
		setShowEndError(true);

		if (
			!parsedName.success ||
			(built && !built.ok) ||
			describedBad ||
			period.error
		) {
			const target = firstIssue(
				nextNameError,
				nextErrors,
				period.error,
				nextDescProblem
			);
			if (target) {
				if (target.field !== "name") setCustomized(true);
				triggerInvalidFeedback(target);
			}
			return;
		}
		if (weekly) {
			if (!fields.validate() || !fields.goal || sending.current) return;
			if (!weeks?.supported) {
				setWeeklyError("Sincronize as metas semanais para continuar.");
				return;
			}
			const ops = weeklyMutations(
				{
					habit_id: services.newId(),
					sort_key: keyAfterLast(weeks.routines),
					name,
					description: description.trim(),
					goal: fields.goal,
					start_date: start,
					lifecycle,
				},
				null,
				today,
				services.newId,
				services.now()
			);
			const mutation = ops?.[0];
			if (!mutation) {
				setWeeklyError("Revise o início e o término da rotina.");
				return;
			}
			sending.current = true;
			recordWeekly.mutate(
				{ user: weeks.user, from: start, to: start, mutation },
				{
					onSuccess: onWeeklyCreated,
					onError: () =>
						setWeeklyError(
							"Não foi possível salvar. Confira a sincronização e tente novamente."
						),
					onSettled: () => {
						sending.current = false;
					},
				}
			);
			return;
		}
		if (!goalFields.validate()) {
			setCustomized(true);
			return;
		}
		const trimmed = description.trim();

		const values: HabitFormValues =
			built?.ok === true
				? {
						...period.changes,
						...(goalFields.saveGoal && { saveGoal: goalFields.saveGoal }),
						name: parsedName.data,
						description: trimmed,
						...(!initial || edit ? { schedule: built.schedule } : {}),
						...(edit && { schedule_edit: edit }),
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
			const reuseValues: HabitFormValues = {
				...values,
				reuse: {
					source_id: source.habit.id,
					source_version: source.version,
					schedule: values.schedule,
				},
			};
			showConfirm({
				title: "Agendar nova data?",
				body: `Agendar nova data para ${reuseValues.name}? O histórico anterior continua reunido nesta tarefa.`,
				cancelLabel: "Cancelar",
				confirmLabel: "Confirmar nova data",
				onConfirm: () => {
					showConfirm(null);
					onSubmit(reuseValues);
				},
			});
			return;
		}

		if (!edit && orphanText === null) {
			onSubmit(values);
			return;
		}
		showConfirm({
			title: "Mudar a repetição?",
			body: [confirmation, orphanText].filter(Boolean).join("\n\n"),
			cancelLabel: "Cancelar",
			confirmLabel: correction ? "Confirmar correção" : "Confirmar alteração",
			onConfirm: () => {
				showConfirm(null);
				onSubmit(values);
			},
		});
	};

	useImperativeHandle(submitRef, () => submit);
	const handleKeyPress = (
		event: NativeSyntheticEvent<TextInputKeyPressEventData>
	) => {
		const native = event.nativeEvent as KeyEventWithModifiers;
		if (
			native.key === "Enter" &&
			native.ctrlKey === true &&
			!native.altKey &&
			!native.shiftKey &&
			!native.metaKey
		) {
			submit();
		}
	};

	const dateError =
		rejectedDate === "date"
			? "Escolha uma nova data dentro do período permitido."
			: errors.date;
	const dueError =
		rejectedDate === "due"
			? "Escolha uma nova data dentro do período permitido."
			: errors.due;
	const kindError = draft
		? (errors.weekdays ??
			errors.every ??
			errors.monthDays ??
			dateError ??
			errors.day ??
			dueError)
		: undefined;
	// "Começa em": new habits (except single dates) and the interval's anchor.
	const showStart =
		draft !== null &&
		draft.kind !== "once" &&
		draft.kind !== "deadline" &&
		(!initial || draft.kind === "interval");

	const showFrequency = frequencyOpen || !!kindError;
	const showStartDate = startOpen || !!errors.start;
	if (goalFields.retry)
		return (
			<View>
				<Text
					accessibilityLiveRegion="polite"
					className="text-base text-night-foreground"
				>
					{goalFields.busy
						? "Salvando meta…"
						: "A rotina foi salva, mas a meta não. Tente novamente ou reabra a edição para conferir a vigência."}
				</Text>
				<Button
					label="Tentar salvar meta"
					disabled={goalFields.busy}
					onPress={goalFields.retry}
				/>
			</View>
		);
	const showEnd = endOpen || !!(showEndError && period.error);
	return (
		<View className="gap-4">
			{!onConfirmRequest && localConfirm ? (
				<ConfirmDialog
					visible
					title={localConfirm.title}
					body={localConfirm.body}
					cancelLabel={localConfirm.cancelLabel}
					confirmLabel={localConfirm.confirmLabel}
					onCancel={() => setLocalConfirm(null)}
					onConfirm={localConfirm.onConfirm}
				/>
			) : null}

			{customized && draft !== null ? (
				<View className="gap-2">
					<Text className="text-sm font-semibold text-night-foreground">
						Tipo
					</Text>
					<View
						accessibilityRole="radiogroup"
						className="flex-row flex-wrap gap-2"
					>
						{CATEGORIES.map(({ kind, label }) => (
							<Choice
								key={kind}
								role="radio"
								label={label}
								selected={(isTask(draft.kind) ? "task" : "routine") === kind}
								onPress={() => {
									if ((kind === "task") === isTask(draft.kind)) return;
									setSource(null);
									setChoosingSource(false);
									setErrors({});
									setRejectedDate(null);
									update({ kind: kind === "task" ? "once" : "weekdays" });
								}}
							/>
						))}
					</View>
				</View>
			) : null}

			<View
				className="gap-2"
				onLayout={(event) => {
					yOffsets.current.name = event.nativeEvent.layout.y;
				}}
			>
				<View className="flex-row flex-wrap items-center justify-between gap-2">
					<Text
						nativeID={nameLabelId}
						className="text-sm font-semibold text-night-foreground"
					>
						{choosingSource ? "Buscar tarefa anterior" : "Nome"}
					</Text>
					{allowArchivedReuse &&
					draft !== null &&
					isTask(draft.kind) &&
					!choosingSource ? (
						<Pressable
							accessibilityRole="button"
							accessibilityState={{ expanded: choosingSource }}
							onPress={() => {
								showConfirm(null);
								setArchiveSearch(source ? "" : name);
								setChoosingSource(true);
								internalNameRef.current?.focus();
							}}
							className="min-h-touch justify-center rounded-md px-2 active:bg-night-surface-raised"
						>
							<Text className="text-sm font-semibold text-night-accent-text">
								{source ? "Trocar tarefa de origem" : "Usar tarefa anterior"}
							</Text>
						</Pressable>
					) : null}
				</View>
				<TextInput
					ref={internalNameRef}
					accessibilityLabel={
						choosingSource ? "Buscar tarefa anterior" : "Nome"
					}
					accessibilityLabelledBy={nameLabelId}
					value={choosingSource ? archiveSearch : name}
					onChangeText={(text) => {
						showConfirm(null);
						if (choosingSource) {
							setArchiveSearch(text);
						} else {
							setName(text);
							if (nameError) setNameError(undefined);
						}
					}}
					maxLength={120}
					placeholder={
						choosingSource
							? "Digite o nome ou escolha na lista"
							: mode === "task"
								? "Ex.: pagar a conta"
								: "Ex.: ler 20 páginas"
					}
					placeholderTextColor={palette.muted}
					selectionColor={palette.accent.text}
					cursorColor={palette.accent.text}
					autoCapitalize="sentences"
					returnKeyType={choosingSource ? "search" : "done"}
					onKeyPress={handleKeyPress}
					onSubmitEditing={choosingSource ? undefined : submit}
					className={`min-h-touch rounded-md border-2 bg-night-bg px-4 py-3 text-base text-night-foreground focus:border-night-accent-text ${nameError ? "border-night-danger" : "border-night-border-control"}`}
				/>
				{choosingSource ? (
					<View className="gap-2">
						<ArchivedTaskPicker
							search={archiveSearch}
							onChoose={chooseSource}
						/>
						<Button
							variant="ghost"
							label="Cancelar busca"
							onPress={() => {
								setChoosingSource(false);
								internalNameRef.current?.focus();
							}}
						/>
					</View>
				) : null}
				{source && !choosingSource ? (
					<Text className="text-sm text-night-muted">
						Origem: {source.habit.name}
					</Text>
				) : null}
				<FieldError>{nameError}</FieldError>
			</View>

			{!customized ? (
				<View className="items-start gap-3">
					<Text className="text-base text-night-muted">
						Todos os dias, a partir de hoje
					</Text>
					<Button
						variant="outline"
						label="Personalizar frequência e datas"
						onPress={() => setCustomized(true)}
					/>
				</View>
			) : null}

			{customized &&
				(draft === null ? (
					<Text className="rounded-md border border-night-border p-3 text-sm text-night-muted">
						{UNSUPPORTED_SCHEDULE_TEXT}. Atualize o app para mudar a repetição;
						aqui você pode renomear ou arquivar o hábito.
					</Text>
				) : (
					<>
						{!isTask(draft.kind) ? (
							<FieldToggle
								label="Frequência"
								summary={
									weekly
										? "Meta semanal flexível"
										: built?.ok
											? formatSchedule(built.schedule, { today })
											: "Personalizar frequência"
								}
								expanded={showFrequency}
								onPress={() =>
									kindError
										? triggerInvalidFeedback({
												field: "schedule",
												message: kindError,
											})
										: setFrequencyOpen(!frequencyOpen)
								}
							/>
						) : null}
						{isTask(draft.kind) || showFrequency ? (
							<>
								<View className="gap-2">
									<Text className="text-sm font-semibold text-night-foreground">
										{isTask(draft.kind) ? "Agendamento" : "Repetição"}
									</Text>
									<View
										accessibilityRole="radiogroup"
										className="flex-row flex-wrap gap-2"
									>
										{REPEAT_KINDS.filter(
											({ kind }) => isTask(kind) === isTask(draft.kind)
										).map(({ kind, label }) => (
											<Choice
												key={kind}
												role="radio"
												label={kind === "once" ? "Em uma data" : label}
												selected={!weekly && draft.kind === kind}
												onPress={() => {
													setWeeklyMode(false);
													update({ kind });
												}}
											/>
										))}
										{onWeeklyCreated &&
										!isTask(draft.kind) &&
										weeks?.supported ? (
											<Choice
												label="Meta semanal flexível"
												role="radio"
												selected={!!weekly}
												onPress={() => {
													setWeeklyMode(true);
													update({
														kind: "weekdays",
														weekdays: [0, 1, 2, 3, 4, 5, 6],
														start: today,
													});
												}}
											/>
										) : null}
									</View>
								</View>
								{initial && !isTask(draft.kind) && weeks?.supported ? (
									<Text className="text-sm text-night-muted">
										Para usar uma meta semanal flexível, crie outra rotina.
										Encerre esta separadamente para preservar o histórico.
									</Text>
								) : null}
								{weekly ? null : (
									<View
										ref={scheduleContainerRef}
										className="gap-2"
										onLayout={(event) => {
											yOffsets.current.schedule = event.nativeEvent.layout.y;
										}}
									>
										{draft.kind === "weekdays" && (
											<>
												<Text className="text-sm font-semibold text-night-foreground">
													Em quais dias da semana?
												</Text>
												<WeekdayPicker
													value={draft.weekdays}
													onChange={(weekdays) => update({ weekdays })}
												/>
											</>
										)}
										{draft.kind === "interval" && (
											<TextField
												ref={intervalInputRef}
												label="A cada quantos dias?"
												value={draft.every}
												onChangeText={(every) => update({ every })}
												onKeyPress={handleKeyPress}
												keyboardType="number-pad"
												maxLength={3}
												error={errors.every}
											/>
										)}
										{draft.kind === "monthly_days" && (
											<>
												<Text className="text-sm font-semibold text-night-foreground">
													Em quais dias do mês?
												</Text>
												<MonthDayPicker
													title="Dias do mês"
													days={31}
													role="checkbox"
													selected={(day) => draft.monthDays.includes(day)}
													onPress={(day) =>
														update({ monthDays: toggled(draft.monthDays, day) })
													}
												/>
												<Text className="text-xs text-night-muted">
													Nos meses mais curtos, 29, 30 e 31 caem no último dia
													do mês.
												</Text>
											</>
										)}
										{draft.kind === "once" && (
											<DatePicker
												label="Em qual data?"
												value={draft.date}
												today={today}
												min={
													editing && editing.start_date > today
														? editing.start_date
														: today
												}
												error={dateError}
												onChange={(date) => update({ date })}
											/>
										)}
										{draft.kind === "deadline" &&
											(lockedDue ? (
												<View className="gap-2">
													<Text className="text-sm font-semibold text-night-foreground">
														Até quando: {formatDayMonthYear(lockedDue)}
													</Text>
													<Text className="text-sm text-night-muted">
														{DEADLINE_LOCKED}
													</Text>
													<FieldError>{dueError}</FieldError>
												</View>
											) : (
												<DatePicker
													label="Até quando?"
													value={draft.due}
													min={today}
													max={latestDueDate(today)}
													error={dueError}
													onChange={(due) => update({ due })}
												/>
											))}
										{draft.kind === "yearly" && (
											<>
												<Text className="text-sm font-semibold text-night-foreground">
													Em qual dia do ano?
												</Text>
												<YearlyDatePicker
													month={draft.month}
													day={draft.day}
													onChange={(month, day) => update({ month, day })}
												/>
												{draft.month === 2 && draft.day === 29 ? (
													<Text className="text-xs text-night-muted">
														Em anos não bissextos, vale 28/02.
													</Text>
												) : null}
											</>
										)}
										{draft.kind !== "interval" &&
										draft.kind !== "once" &&
										draft.kind !== "deadline" ? (
											<FieldError>{kindError}</FieldError>
										) : null}
									</View>
								)}
							</>
						) : null}
						{weekly ? (
							<>
								{fields.controls}
								<View className="flex-row flex-wrap gap-2">
									<Choice
										role="radio"
										selected={start === today}
										label="Começar hoje"
										onPress={() => update({ start: today })}
									/>
									<Choice
										role="radio"
										selected={start !== today}
										label="Começar no próximo domingo"
										onPress={() =>
											update({ start: addDays(startOfWeek(today), 7) })
										}
									/>
								</View>
								<FieldError>{weeklyError}</FieldError>
							</>
						) : null}
						{showStart && !weekly && (
							<View
								ref={startContainerRef}
								onLayout={(event) => {
									yOffsets.current.start = event.nativeEvent.layout.y;
								}}
							>
								<FieldToggle
									label="Início"
									expanded={showStartDate}
									summary={
										draft.start === today
											? "Hoje"
											: draft.start
												? formatDayMonthYear(draft.start)
												: "Escolher data"
									}
									onPress={() =>
										errors.start
											? triggerInvalidFeedback({
													field: "start",
													message: errors.start,
												})
											: setStartOpen(!startOpen)
									}
								/>
								{showStartDate ? (
									<DatePicker
										label="Começa em"
										value={draft.start}
										min={today}
										error={errors.start}
										onChange={(start) => {
											update({ start });
											setStartOpen(false);
										}}
									/>
								) : null}
							</View>
						)}

						{!isTask(draft.kind) ? (
							<View
								ref={endContainerRef}
								className="gap-2"
								onLayout={(event) => {
									yOffsets.current.end = event.nativeEvent.layout.y;
								}}
							>
								<FieldToggle
									label="Término"
									expanded={showEnd}
									summary={
										period.error
											? "Revise o término"
											: lifecycle?.end_date
												? formatDayMonthYear(lifecycle.end_date)
												: "Sem término"
									}
									onPress={() =>
										showEndError && period.error
											? triggerInvalidFeedback({
													field: "end",
													message: period.error,
												})
											: setEndOpen(!endOpen)
									}
								/>
								{showEnd ? (
									<>
										<View
											accessibilityRole="radiogroup"
											className="flex-row flex-wrap gap-2"
										>
											{(["open", "date", "duration"] as const).map((mode) => (
												<Choice
													key={mode}
													role="radio"
													label={
														{
															open: "Sem término",
															date: "Em uma data",
															duration: "Por duração",
														}[mode]
													}
													selected={end.mode === mode}
													onPress={() => {
														setEnd({ ...end, mode });
														setShowEndError(false);
													}}
												/>
											))}
										</View>
										{end.mode === "date" ? (
											<DatePicker
												key={start}
												label="Último dia"
												min={start}
												today={today}
												value={end.date}
												onChange={(date) => setEnd({ ...end, date })}
											/>
										) : end.mode === "duration" ? (
											<TextField
												ref={durationInputRef}
												label="Duração em dias"
												keyboardType="number-pad"
												maxLength={7}
												hint={`Dias corridos, incluindo o início em ${formatDayMonthYear(start)}.`}
												value={end.days}
												onChangeText={(days) => setEnd({ ...end, days })}
											/>
										) : null}
										<FieldError>
											{showEndError ? period.error : undefined}
										</FieldError>
									</>
								) : null}
							</View>
						) : null}

						{!weekly && goalFields.controls}
						<View
							accessibilityLiveRegion="polite"
							className="rounded-md border border-night-border bg-night-bg px-3 py-2"
						>
							{weekly ? (
								<WeeklyPreview
									goal={fields.goal}
									start={start}
									end={lifecycle?.end_date}
								/>
							) : preview ? (
								<>
									<Text className="text-sm text-night-foreground">
										{preview.summary}
									</Text>
									{goalFields.summary ? (
										<Text className="text-sm text-night-muted">
											{goalFields.summary}
										</Text>
									) : null}
									{lifecycle?.end_date ? (
										<Text className="text-sm text-night-muted">
											Último dia: {formatDayMonthYear(lifecycle.end_date)}
										</Text>
									) : null}
									{preview.next ? (
										<Text className="text-sm text-night-muted">
											{preview.next}
										</Text>
									) : null}
								</>
							) : (
								<Text className="text-sm text-night-muted">
									{period.error
										? "Complete o término."
										: isTask(draft.kind)
											? "Escolha a nova data."
											: "Complete a repetição."}
								</Text>
							)}
						</View>
					</>
				))}

			{canCorrect ? (
				<View className="gap-2">
					<Text className="text-sm font-semibold text-night-foreground">
						Quando aplicar a nova repetição?
					</Text>
					<View
						accessibilityRole="radiogroup"
						accessibilityLabel="Quando aplicar a nova repetição?"
						className="flex-row flex-wrap gap-2"
					>
						<Choice
							role="radio"
							label="A partir de hoje"
							selected={!correction}
							onPress={() => setRetroactive(false)}
						/>
						<Choice
							role="radio"
							label="Corrigir desde o início"
							selected={correction}
							onPress={() => setRetroactive(true)}
						/>
					</View>
					<Text
						selectable
						accessibilityLiveRegion="polite"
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
					</Text>
				</View>
			) : null}
			{customized ? (
				<View
					className="gap-1"
					onLayout={(event) => {
						yOffsets.current.description = event.nativeEvent.layout.y;
					}}
				>
					<FieldToggle
						label="Descrição"
						summary={descriptionSummary(description)}
						expanded={descriptionOpen || !!descriptionProblem}
						onPress={() =>
							descriptionProblem
								? triggerInvalidFeedback({
										field: "description",
										message: descriptionProblem,
									})
								: setDescriptionOpen(!descriptionOpen)
						}
					/>
					{descriptionOpen || descriptionProblem ? (
						<>
							<TextField
								ref={descriptionInputRef}
								label="Descrição (opcional)"
								value={description}
								onChangeText={(text) => {
									showConfirm(null);
									setDescription(text);
									if (descriptionProblem) setDescriptionProblem(undefined);
								}}
								onKeyPress={handleKeyPress}
								multiline
								textAlignVertical="top"
								maxLength={DESCRIPTION_MAX_LENGTH + 200}
								placeholder="Detalhes, passos, links…"
								hint={DESCRIPTION_HINT}
								error={descriptionProblem}
								style={{ minHeight: 96 }}
							/>
							{description.length >= DESCRIPTION_COUNTER_FROM ? (
								<Text
									style={{ fontVariant: ["tabular-nums"] }}
									className={`self-end text-xs ${description.trim().length > DESCRIPTION_MAX_LENGTH ? "text-night-danger" : "text-night-muted"}`}
								>
									{description.trim().length} de {DESCRIPTION_MAX_LENGTH}
								</Text>
							) : null}
						</>
					) : null}
				</View>
			) : null}
			<FieldError>{rejectedDate ? undefined : error}</FieldError>
		</View>
	);
}
