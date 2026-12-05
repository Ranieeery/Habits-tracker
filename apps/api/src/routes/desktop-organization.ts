import {
	ConfirmDesktopTaskMergeRequest,
	DesktopOrganizationSchema,
	DesktopTaskMergePreview,
	DesktopTaskMergePreviewRequest,
	UndoDesktopTaskMergeQuery,
	UpdateDesktopOrganizationRequest,
	Uuid,
} from "@habits/contracts";
import { createRoute, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { type AppEnv, router } from "../http/context.ts";
import {
	commonErrors,
	errorBody,
	errorResponse,
	jsonBody,
	jsonResponse,
	notFoundError,
} from "../http/errors.ts";
import { userToday } from "../http/today.ts";
import {
	confirmDesktopTaskMerge,
	previewDesktopTaskMerge,
	readDesktopOrganization,
	undoDesktopTaskMerge,
	writeDesktopOrganization,
} from "../repos/desktop-organization.ts";

const tags = ["desktop organization"];
const path = "/desktop-organization";
const organizationResponse = jsonResponse(
	DesktopOrganizationSchema,
	"Desktop organization"
);
const orgConflict = {
	409: errorResponse("Desktop organization or task data changed"),
};

const getRoute = createRoute({
	method: "get",
	path,
	tags,
	summary: "Get desktop habit classifications and task merges",
	responses: { 200: organizationResponse, ...commonErrors },
});

const putRoute = createRoute({
	method: "put",
	path,
	tags,
	summary: "Replace desktop classifications at the supplied version",
	request: { body: jsonBody(UpdateDesktopOrganizationRequest) },
	responses: { 200: organizationResponse, ...commonErrors, ...orgConflict },
});

const previewRoute = createRoute({
	method: "post",
	path: "/desktop-organization/merge-preview",
	tags,
	summary: "Preview a reversible desktop task merge",
	request: { body: jsonBody(DesktopTaskMergePreviewRequest) },
	responses: {
		200: jsonResponse(DesktopTaskMergePreview, "Task merge preview"),
		...commonErrors,
		...orgConflict,
	},
});

const confirmRoute = createRoute({
	method: "post",
	path: "/desktop-organization/merges",
	tags,
	summary: "Confirm a desktop task merge at its preview version",
	request: { body: jsonBody(ConfirmDesktopTaskMergeRequest) },
	responses: { 200: organizationResponse, ...commonErrors, ...orgConflict },
});

const undoRoute = createRoute({
	method: "delete",
	path: "/desktop-organization/merges/{merge_id}",
	tags,
	summary: "Undo a desktop task merge",
	request: {
		params: z.object({ merge_id: Uuid }),
		query: UndoDesktopTaskMergeQuery,
	},
	responses: {
		200: organizationResponse,
		...commonErrors,
		...orgConflict,
		...notFoundError,
	},
});

function organizationError(
	c: Context<AppEnv>,
	reason: "conflict" | "invalid_habit" | "merged_habit" | "unmatched_completion"
) {
	switch (reason) {
		case "invalid_habit":
			return c.json(
				errorBody(
					"validation_error",
					"One or more selected habits are unavailable or ineligible."
				),
				422
			);
		case "unmatched_completion":
			return c.json(
				errorBody(
					"validation_error",
					"A selected source has a completion on or after the effective date that the primary task does not have.",
					{ reason: "unmatched_completion_after_effective" }
				),
				422
			);
		case "merged_habit":
			return c.json(
				errorBody(
					"conflict",
					"One or more selected tasks already belong to a merge."
				),
				409
			);
		case "conflict":
			return c.json(
				errorBody(
					"conflict",
					"Desktop organization or task data changed. Refresh and try again."
				),
				409
			);
	}
}

export const desktopOrganizationRoutes = router()
	.openapi(getRoute, async (c) =>
		c.json(await readDesktopOrganization(c.var.db, c.var.userId), 200)
	)
	.openapi(putRoute, async (c) => {
		const result = await writeDesktopOrganization(
			c.var.db,
			c.var.userId,
			c.req.valid("json")
		);
		return typeof result === "string"
			? organizationError(c, result)
			: c.json(result, 200);
	})
	.openapi(previewRoute, async (c) => {
		const { today, timeZone } = await userToday(c);
		const result = await previewDesktopTaskMerge(
			c.var.db,
			c.var.userId,
			c.req.valid("json"),
			today,
			timeZone
		);
		return typeof result === "string"
			? organizationError(c, result)
			: c.json(result, 200);
	})
	.openapi(confirmRoute, async (c) => {
		const { today, timeZone } = await userToday(c);
		const result = await confirmDesktopTaskMerge(
			c.var.db,
			c.var.userId,
			c.req.valid("json"),
			today,
			timeZone
		);
		return typeof result === "string"
			? organizationError(c, result)
			: c.json(result, 200);
	})
	.openapi(undoRoute, async (c) => {
		const result = await undoDesktopTaskMerge(
			c.var.db,
			c.var.userId,
			c.req.valid("param").merge_id,
			c.req.valid("query").version
		);
		if (result === "not_found")
			return c.json(errorBody("not_found", "Task merge not found"), 404);
		return result === "conflict"
			? organizationError(c, result)
			: c.json(result, 200);
	});
