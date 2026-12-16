import { z } from "zod";
import { Uuid } from "./primitives.ts";

const version = z.int().nonnegative();

/** Missing keys inherit the history status. An explicit false overrides it. */
export const HistoryArchive = z.strictObject({
	version,
	placements: z.record(Uuid, z.boolean()),
});
export type HistoryArchive = z.infer<typeof HistoryArchive>;

export const UpdateHistoryArchiveRequest = z.strictObject({
	version,
	habitId: Uuid,
	archived: z.boolean(),
});
export type UpdateHistoryArchiveRequest = z.infer<
	typeof UpdateHistoryArchiveRequest
>;
