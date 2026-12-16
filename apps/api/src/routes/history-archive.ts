import { HistoryArchive, UpdateHistoryArchiveRequest } from "@habits/contracts";
import { createRoute } from "@hono/zod-openapi";
import { router } from "../http/context.ts";
import {
	commonErrors,
	errorBody,
	errorResponse,
	jsonBody,
	jsonResponse,
	notFoundError,
} from "../http/errors.ts";
import {
	readHistoryArchive,
	writeHistoryArchive,
} from "../repos/history-archive.ts";
const path = "/history-archive";
const tags = ["history"];
const responses = {
	200: jsonResponse(HistoryArchive, "History archive preferences"),
	...commonErrors,
};
const getRoute = createRoute({
	method: "get",
	path,
	tags,
	summary: "Get history archive preferences",
	responses,
});
const putRoute = createRoute({
	method: "put",
	path,
	tags,
	summary: "Set one habit's history placement",
	request: { body: jsonBody(UpdateHistoryArchiveRequest) },
	responses: {
		...responses,
		...notFoundError,
		409: errorResponse("History archive changed"),
	},
});
export const historyArchiveRoutes = router()
	.openapi(getRoute, async (c) =>
		c.json(await readHistoryArchive(c.var.db, c.var.userId), 200)
	)
	.openapi(putRoute, async (c) => {
		const result = await writeHistoryArchive(
			c.var.db,
			c.var.userId,
			c.req.valid("json")
		);
		if (result === "conflict")
			return c.json(
				errorBody(
					"conflict",
					"History archive changed. Refresh and try again."
				),
				409
			);
		if (result === "not_found")
			return c.json(errorBody("not_found", "Habit not found"), 404);
		return c.json(result, 200);
	});
