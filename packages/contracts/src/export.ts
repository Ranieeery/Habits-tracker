import { z } from "zod";
import { isSupportedSchedule } from "./schedule.ts";
import { Completion } from "./completion.ts";
import { DesktopOrganizationSchema } from "./desktop-organization.ts";
import { HistoryArchive } from "./history-archive.ts";
import { InsightFacts } from "./insight-range.ts";
import { CalendarDate, TimestampMs, TimeZone, Uuid } from "./primitives.ts";

export const ExportCsvSelection = z
	.strictObject({
		format: z.literal("csv"),
		table: z.enum(["daily", "weekly", "entries"]),
		from: CalendarDate.optional(),
		to: CalendarDate.optional(),
	})
	.refine(({ from, to }) =>
		from === undefined ? to === undefined : to !== undefined && from <= to
	);
export type ExportCsvSelection = z.infer<typeof ExportCsvSelection>;
export const ExportSelection = z.union([
	z.strictObject({ format: z.literal("json") }),
	ExportCsvSelection,
]);
export type ExportSelection = z.infer<typeof ExportSelection>;

const cursor = z.string().min(1).max(512);
export const ExportRequest = z.strictObject({
	selection: ExportSelection,
	limit: z.int().min(1).max(100).optional(),
	cursor: cursor.optional(),
});
export type ExportRequest = z.infer<typeof ExportRequest>;

export const ExportGroup = z.object({
	id: Uuid,
	name: z.string(),
	habitIds: z.array(Uuid),
});
export type ExportGroup = z.infer<typeof ExportGroup>;
export const ExportMetadata = z.strictObject({
	classifications: DesktopOrganizationSchema.shape.classifications,
	placements: HistoryArchive.shape.placements,
	groups: z.array(ExportGroup),
});
export type ExportMetadata = z.infer<typeof ExportMetadata>;
export const ExportFacts = InsightFacts.extend({
	completions: z.array(Completion.extend({ deleted_at: z.null() })),
})
	.refine((f) =>
		f.habits.every(
			(h) =>
				isSupportedSchedule(h.schedule) &&
				h.schedule_history?.every((s) => isSupportedSchedule(s.schedule)) !==
					false
		)
	)
	.refine((f) =>
		[...f.habits, ...f.weeklyRoutines, ...f.reschedules].every(
			(row) => row.deleted_at === null
		)
	);
export type ExportFacts = z.infer<typeof ExportFacts>;
export const ExportReuse = z.strictObject({
	habit_id: Uuid,
	source_id: Uuid,
	created_at: TimestampMs,
});
export type ExportReuse = z.infer<typeof ExportReuse>;
export const ExportPage = z
	.strictObject({
		user_id: z.string().min(1),
		today: CalendarDate,
		timezone: TimeZone,
		generated_at: TimestampMs,
		reference: z.string().min(1).max(256),
		facts: ExportFacts,
		metadata: ExportMetadata.optional(),
		reuses: z.array(ExportReuse),
		cursor: cursor.optional(),
		has_more: z.boolean(),
	})
	.refine((p) => p.has_more === (p.cursor !== undefined));
export type ExportPage = z.infer<typeof ExportPage>;

/** Only assembled after all pages of a single export have been verified.
 * Transport identifiers and cursors are deliberately absent. */
export type ExportData = Pick<
	ExportPage,
	"today" | "timezone" | "generated_at" | "facts" | "reuses"
> & {
	metadata: ExportMetadata;
	selection: ExportSelection;
};
