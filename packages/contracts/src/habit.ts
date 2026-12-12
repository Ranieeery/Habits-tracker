import { z } from "zod";
import { CalendarDate, TimestampMs, Uuid } from "./primitives.ts";
import {
	DeadlineSchedule,
	OnceSchedule,
	Schedule,
	StoredSchedule,
} from "./schedule.ts";
import { SyncableFields } from "./syncable.ts";

export const HabitName = z.string().trim().min(1).max(120);

/** Longest description (2.12.0), in characters. */
export const DESCRIPTION_MAX_LENGTH = 5000;

/**
 * Optional notes of a habit (2.12.0): plain text with a little Markdown
 * (bold, italic, lists, links; core `parseDescription`). Empty = none.
 */
export const HabitDescription = z.string().trim().max(DESCRIPTION_MAX_LENGTH);
export type HabitDescription = z.infer<typeof HabitDescription>;

/**
 * Position of a habit in the user's list (2.4.0): a fractional index in
 * base 62 (ASCII order: 0-9, A-Z, a-z), compared as plain strings. Moving a
 * habit writes only its own key, between its new neighbors (core
 * `keyBetween`), so a reorder is one field change that merges like any other.
 */
export const SortKey = z
	.string()
	.max(64)
	.regex(/^[0-9A-Za-z]+$/);
export type SortKey = z.infer<typeof SortKey>;

/** The last day is inclusive. A pause excludes its resume date. */
export const RoutineLifecycle = z.object({
	/** Only a newly cancelled task stops counting on the archive day. */
	cancelled: z.literal(true).optional(),
	end_date: CalendarDate.nullable(),
	pauses: z
		.array(
			z.object({
				start_date: CalendarDate,
				resume_date: CalendarDate,
			})
		)
		.refine(
			(pauses) =>
				pauses.every(
					(pause, i) =>
						pause.start_date < pause.resume_date &&
						(i === 0 || pauses[i - 1]!.resume_date <= pause.start_date)
				),
			"Pauses must be ordered, nonempty and disjoint"
		),
});
export type RoutineLifecycle = z.infer<typeof RoutineLifecycle>;

/** Previous schedules, oldest first. Each boundary is exclusive. */
export const ScheduleHistory = z
	.array(
		z.object({
			before: CalendarDate,
			schedule: StoredSchedule,
			lifecycle: RoutineLifecycle.optional(),
		})
	)
	.refine(
		(rows) =>
			rows.every((row, i) => i === 0 || rows[i - 1]!.before < row.before),
		"Schedule boundaries must be strictly increasing"
	);
export type ScheduleHistory = z.infer<typeof ScheduleHistory>;
export const ScheduleEdit = z.object({
	effective_from: CalendarDate,
	expected_schedule: StoredSchedule,
	expected_history: ScheduleHistory,
});
export type ScheduleEdit = z.infer<typeof ScheduleEdit>;

export const EXCEPTION_REASON_MAX_LENGTH = 500;
export const OccurrenceException = z
	.object({
		date: CalendarDate,
		kind: z.enum(["excused", "missed"]),
		reason: z
			.string()
			.trim()
			.min(1)
			.max(EXCEPTION_REASON_MAX_LENGTH)
			.optional(),
	})
	.refine((row) => row.kind === "missed" || row.reason === undefined);
export type OccurrenceException = z.infer<typeof OccurrenceException>;
export const ExceptionChange = z
	.object({
		date: CalendarDate,
		exception: OccurrenceException.nullable(),
		expected: OccurrenceException.nullable(),
	})
	.refine(
		({ date, exception, expected }) =>
			(exception === null) !== (expected === null) &&
			(exception ?? expected)?.date === date
	);
export type ExceptionChange = z.infer<typeof ExceptionChange>;

export const Habit = z.object({
	exceptions: z.array(OccurrenceException).optional(),
	...SyncableFields,
	name: HabitName,
	/** Empty when none; defaults to empty from an API older than 2.12.0. */
	description: z.string().max(DESCRIPTION_MAX_LENGTH).default(""),
	/**
	 * Read tolerantly: a schedule type from a newer version is kept as is (see
	 * `UnsupportedSchedule`). Writes always validate with `Schedule`.
	 */
	schedule: StoredSchedule,
	schedule_history: ScheduleHistory.optional(),
	lifecycle: RoutineLifecycle.optional(),
	/** First local date on which the habit is possible. */
	start_date: CalendarDate,
	archived_at: TimestampMs.nullable(),
	/**
	 * Order in the list (`sortHabits` in core). Empty sorts last; defaults to
	 * empty when reading from an API older than 2.4.0.
	 */
	sort_key: z.union([SortKey, z.literal("")]).default(""),
});
export type Habit = z.infer<typeof Habit>;

export const CreateHabitRequest = z.object({
	/** Client-generated id (UUID v7), so offline clients can create habits. */
	id: Uuid.optional(),
	name: HabitName,
	/** Optional (2.12.0): absent = empty. */
	description: HabitDescription.optional(),
	schedule: Schedule,
	lifecycle: RoutineLifecycle.optional(),
	start_date: CalendarDate,
	/** Where the habit goes; absent = after the last one (server assigns). */
	sort_key: SortKey.optional(),
});
export type CreateHabitRequest = z.infer<typeof CreateHabitRequest>;

export const UpdateHabitRequest = z
	.object({
		name: HabitName,
		/** Empty clears it (2.12.0). */
		description: HabitDescription,
		schedule: Schedule,
		lifecycle: RoutineLifecycle,
		expected_lifecycle: RoutineLifecycle.nullable(),
		schedule_edit: ScheduleEdit,
		archived: z.boolean(),
		/** Moves the habit (a key between its new neighbors). */
		sort_key: SortKey,
	})
	.partial();
export type UpdateHabitRequest = z.infer<typeof UpdateHabitRequest>;

export const HabitParams = z.object({ habit_id: Uuid });
export type HabitParams = z.infer<typeof HabitParams>;

export const HabitResponse = z.object({ habit: Habit });
export type HabitResponse = z.infer<typeof HabitResponse>;

const TaskCompletion = z.object({ habit_id: Uuid, date: CalendarDate });

export const HabitListResponse = z.object({
	schedule_history_supported: z.literal(true).optional(),
	habits: z.array(Habit),
	/** First live completion, split by schedule for older clients. */
	deadline_completions: z.array(TaskCompletion).optional(),
	/** Present for single-date tasks since 2.18.0, including merged sources. */
	once_completions: z.array(TaskCompletion).optional(),
});
export type HabitListResponse = z.infer<typeof HabitListResponse>;

export const ArchivedTasksResponse = z.object({
	tasks: z.array(
		z.object({ habit: Habit, version: z.number().int().nonnegative() })
	),
});
export type ArchivedTask = z.infer<
	typeof ArchivedTasksResponse
>["tasks"][number];

export const ReuseArchivedTaskRequest = z.object({
	id: Uuid,
	source_id: Uuid,
	source_version: z.number().int().nonnegative(),
	name: HabitName,
	description: HabitDescription,
	schedule: z.discriminatedUnion("type", [OnceSchedule, DeadlineSchedule]),
});
export type ReuseArchivedTaskRequest = z.infer<typeof ReuseArchivedTaskRequest>;

export const ReuseArchivedTaskResponse = z.object({ id: Uuid });
