import { createRoute } from "@hono/zod-openapi";
import { ExportPage, ExportRequest } from "@habits/contracts";
import { todayIn } from "@habits/core";
import { router } from "../http/context.ts";
import {
	jsonBody,
	jsonResponse,
	errorBody,
	commonErrors,
	conflictError,
} from "../http/errors.ts";
import { readExportPage } from "../repos/exports.ts";

const route = createRoute({
	method: "post",
	path: "/exports",
	tags: ["Exports"],
	summary: "Read a consistent page of account data for local export",
	request: { body: jsonBody(ExportRequest) },
	responses: {
		200: jsonResponse(ExportPage, "One account snapshot page"),
		...commonErrors,
		...conflictError,
	},
});

const encoder = new TextEncoder();
async function sign(key: CryptoKey, fields: unknown[]) {
	const mac = await crypto.subtle.sign(
		"HMAC",
		key,
		encoder.encode(JSON.stringify(fields))
	);
	return Array.from(new Uint8Array(mac), (b) =>
		b.toString(16).padStart(2, "0")
	).join("");
}

export const exportRoutes = router().openapi(route, async (c) => {
	const { db, userId, config } = c.var;
	const { selection, cursor, limit = 100 } = c.req.valid("json");
	const now = c.var.now();
	const match = cursor?.match(
		/^e1\.([1-9]\d{0,15})\.(\d{1,16})\.([a-f0-9]{64})$/
	);
	const after = match ? Number(match[1]) : 0;
	const generated_at = match ? Number(match[2]) : now;
	if (
		(cursor && !match) ||
		!Number.isSafeInteger(after) ||
		!Number.isSafeInteger(generated_at)
	)
		return c.json(errorBody("validation_error", "Invalid export cursor"), 422);
	const page = await readExportPage(db, userId, after, limit);
	const restart = () =>
		c.json(errorBody("conflict", "Restart the export"), 409);
	if (!page) return restart();
	const { timezone, facts, metadata, reuses, revisions, next } = page;
	const today = todayIn(timezone, now);
	const rollout = config.recurringOverdueFrom;
	if (rollout && rollout <= today) facts.recurringOverdueFrom = rollout;
	const key = await crypto.subtle.importKey(
		"raw",
		encoder.encode(config.authSecret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"]
	);
	const reference = await sign(key, [
		"export-v1",
		userId,
		selection,
		limit,
		generated_at,
		today,
		timezone,
		revisions,
		facts.recurringOverdueFrom,
	]);
	const token = async (pos: number) =>
		"e1." +
		pos +
		"." +
		generated_at +
		"." +
		(await sign(key, ["export-page-v1", reference, pos]));
	if (cursor && cursor !== (await token(after))) return restart();
	if (selection.format === "csv" && selection.to && selection.to > today)
		return c.json(errorBody("validation_error", "Future export date"), 422);
	return c.json(
		ExportPage.parse({
			user_id: userId,
			today,
			timezone,
			generated_at,
			reference,
			facts,
			reuses,
			...(metadata && { metadata }),
			has_more: next !== undefined,
			...(next !== undefined && { cursor: await token(next) }),
		}),
		200
	);
});
