// What the app needs from its data source, in domain terms. Phase 5 reads and
// writes through the API (`remote-repository.ts`); Phase 7 swaps in a local
// SQLite implementation with an outbox, behind this same interface. Methods
// reject with `DataError` (see `errors.ts`), never with transport errors.
import type { ExportOptions } from "@habits/api-client";
import type {
	ExportData,
	ArchivedTask,
	CalendarDate,
	ConfirmDesktopTaskMergeRequest,
	CreateHabitRequest,
	CreateRescheduleRequest,
	DayResponse,
	DesktopHabitClassification,
	HistoryArchive,
	UpdateHistoryArchiveRequest,
	DesktopOrganization,
	DesktopTaskMergePreview,
	DesktopTaskMergePreviewRequest,
	ExceptionChange,
	Habit,
	HabitReschedule,
	PushTestResponse,
	ReschedulesResponse,
	ReuseArchivedTaskRequest,
	SummaryDay,
	PushSubscriptionView,
	UpdateDesktopOrganizationRequest,
	UpdateHabitRequest,
	UpdateUserSettingsRequest,
	UserSettings,
} from "@habits/contracts";
import type { InsightPeriods } from "@habits/core";

export type DayData = DayResponse;

export interface InsightHabitRow extends InsightPeriods {
	habit: Habit;
	classification: DesktopHabitClassification | null;
}

export interface InsightsSummary {
	weeks: 4 | 12;
	today: CalendarDate;
	period: InsightPeriods;
	rows: InsightHabitRow[];
	routines: InsightHabitRow[];
	tasks: InsightHabitRow[];
	unknown: InsightHabitRow[];
}

export interface HabitsRepository {
	getSettings(): Promise<UserSettings>;
	updateSettings(changes: UpdateUserSettingsRequest): Promise<UserSettings>;

	/** Visible live habits (archived included, merged sources excluded). */
	listHabits(): Promise<Habit[]>;
	/** All live habits (archived and merged sources included). */
	listAllHabits(): Promise<Habit[]>;
	/** Cached desktop organization from the local store. */
	getDesktopOrganization(): Promise<DesktopOrganization>;
	createHabit(input: CreateHabitRequest): Promise<Habit>;
	/** Rename, reschedule, archive (`archived: true`) or unarchive. */
	updateHabit(habitId: string, changes: UpdateHabitRequest): Promise<Habit>;
	/**
	 * Deletes an archived habit (2.11.0): it leaves every day, past ones too.
	 * `DataError` `conflict` when it is not archived.
	 */
	deleteHabit(habitId: string): Promise<Habit>;
	/** Undoes a deletion (the habit comes back archived, with its history). */
	restoreHabit(habitId: string): Promise<Habit>;

	/**
	 * First completion date of each deadline task (2.13.0), by habit id:
	 * used for deadline summaries.
	 */
	getDeadlineFirsts(): Promise<Record<string, CalendarDate>>;
	getTaskFirsts(): Promise<Record<string, CalendarDate>>;

	/**
	 * The live postponed occurrences (2.16.0) and the completions of their
	 * habits: what core's index needs for the screens computed here (cards,
	 * "Próximos", the habit form).
	 */
	getReschedules(): Promise<ReschedulesResponse>;
	/**
	 * Postpones one occurrence (2.16.0), checked with core's
	 * `checkReschedule` against today: `DataError` `conflict` (limit, another
	 * device), `out_of_range` or `invalid`, with the pt-BR reason as message.
	 */
	rescheduleHabit(
		habitId: string,
		request: CreateRescheduleRequest
	): Promise<HabitReschedule>;
	/** Undoes the last postponement of an occurrence. */
	undoReschedule(habitId: string, rescheduleId: string): Promise<void>;

	setException(habitId: string, change: ExceptionChange): Promise<void>;
	/** Habits possible on a local date and which of them were completed. */
	getDay(date: CalendarDate): Promise<DayData>;
	/**
	 * The year's days (heatmap, overview). With `habitId` or `habitIds`, only
	 * those habits count (2.7.0: the history filter and the per-habit rows).
	 */
	getYearSummary(
		year: number,
		options?: { habitId?: string; habitIds?: readonly string[] }
	): Promise<SummaryDay[]>;
	/** Per-habit insights comparing the last 4 or 12 weeks against the previous period. */
	getInsightsSummary(
		today: CalendarDate,
		weeks: 4 | 12
	): Promise<InsightsSummary>;
	/** Idempotent: marking done twice, or undone twice, is a no-op. */
	setCompletion(
		habitId: string,
		date: CalendarDate,
		completed: boolean
	): Promise<void>;
}

/**
 * Online-only remote endpoints: settings, desktop organization (classifications
 * and task merges), and archived-task reuse.
 */
export interface RemoteRepository {
	readExport: (options: ExportOptions) => Promise<ExportData>;
	getHistoryArchive(): Promise<HistoryArchive>;
	updateHistoryArchive(
		request: UpdateHistoryArchiveRequest
	): Promise<HistoryArchive>;
	getSettings(): Promise<UserSettings>;
	updateSettings(changes: UpdateUserSettingsRequest): Promise<UserSettings>;
	getDesktopOrganization(): Promise<DesktopOrganization>;
	updateDesktopOrganization(
		organization: UpdateDesktopOrganizationRequest
	): Promise<DesktopOrganization>;
	previewTaskMerge(
		selection: DesktopTaskMergePreviewRequest
	): Promise<DesktopTaskMergePreview>;
	confirmTaskMerge(
		request: ConfirmDesktopTaskMergeRequest
	): Promise<DesktopOrganization>;
	undoTaskMerge(mergeId: string, version: number): Promise<DesktopOrganization>;
	listArchivedTasks(): Promise<ArchivedTask[]>;
	reuseArchivedTask(body: ReuseArchivedTaskRequest): Promise<{ id: string }>;
}

/**
 * This device's push registration with the server. Stays remote in Phase 7
 * (push needs the server anyway).
 */
export interface NotificationsRepository {
	/** Registers or refreshes an Expo push token; returns the device id. */
	registerDevice(
		token: string,
		label: string | null,
		signal: AbortSignal
	): Promise<Pick<PushSubscriptionView, "id" | "notification_binding">>;
	unregisterDevice(deviceId: string): Promise<void>;
	/** Rate limited (one per minute): `DataError` kind `rate_limited`. */
	sendTest(): Promise<PushTestResponse>;
}
