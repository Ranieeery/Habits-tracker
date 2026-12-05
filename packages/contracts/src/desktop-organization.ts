import { z } from "zod";
import { CalendarDate, Uuid } from "./primitives.ts";

export const DesktopHabitClassification = z.enum(["routine", "task"]);
export type DesktopHabitClassification = z.infer<
	typeof DesktopHabitClassification
>;

const organizationVersion = z.int().nonnegative();
const classifications = z.record(Uuid, DesktopHabitClassification);
const mergeParticipants = {
	primaryId: Uuid,
	sourceIds: z.array(Uuid).min(1),
};

function distinctParticipants({
	primaryId,
	sourceIds,
}: {
	primaryId: string;
	sourceIds: string[];
}) {
	return new Set([primaryId, ...sourceIds]).size === sourceIds.length + 1;
}

export const DesktopTaskMergePreviewRequest = z
	.strictObject(mergeParticipants)
	.refine(distinctParticipants, {
		path: ["sourceIds"],
		message: "Merged tasks must be distinct",
	});
export type DesktopTaskMergePreviewRequest = z.infer<
	typeof DesktopTaskMergePreviewRequest
>;

export const DesktopTaskMerge = z.strictObject({
	id: Uuid,
	...mergeParticipants,
	effectiveDate: CalendarDate,
	startDate: CalendarDate,
});
export type DesktopTaskMerge = z.infer<typeof DesktopTaskMerge>;

const mergePreview = {
	...mergeParticipants,
	effectiveDate: CalendarDate,
	startDate: CalendarDate,
	version: organizationVersion,
	syncVersion: organizationVersion,
	historicalCompletedDates: z.array(CalendarDate),
	historicalAddedDates: z.array(CalendarDate),
	impact: z.object({
		fromYear: z.int(),
		throughYear: z.int(),
		changedDays: z
			.array(
				z.object({
					date: CalendarDate,
					beforePossible: z.int(),
					beforeCompleted: z.int(),
					afterPossible: z.int(),
					afterCompleted: z.int(),
				})
			)
			.optional(),
		before: z.object({
			possible: organizationVersion,
			completed: organizationVersion,
		}),
		after: z.object({
			possible: organizationVersion,
			completed: organizationVersion,
		}),
	}),
};
export const DesktopTaskMergePreview = z.strictObject(mergePreview);
export type DesktopTaskMergePreview = z.infer<typeof DesktopTaskMergePreview>;

export const ConfirmDesktopTaskMergeRequest = z
	.strictObject({ id: Uuid, ...mergePreview })
	.refine(distinctParticipants, {
		path: ["sourceIds"],
		message: "Merged tasks must be distinct",
	});
export type ConfirmDesktopTaskMergeRequest = z.infer<
	typeof ConfirmDesktopTaskMergeRequest
>;

export const UndoDesktopTaskMergeQuery = z.object({
	version: z
		.string()
		.regex(/^\d+$/)
		.transform(Number)
		.pipe(organizationVersion),
});

export const UpdateDesktopOrganizationRequest = z.strictObject({
	version: organizationVersion,
	classifications,
});
export type UpdateDesktopOrganizationRequest = z.infer<
	typeof UpdateDesktopOrganizationRequest
>;

/** Desktop organization is independent of habit history and the sync feed. */
export const DesktopOrganizationSchema =
	UpdateDesktopOrganizationRequest.extend({
		merges: z.array(DesktopTaskMerge),
	});
export type DesktopOrganization = z.infer<typeof DesktopOrganizationSchema>;
