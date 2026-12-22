import { PushSubscriptionResponse } from "@habits/contracts";
import { beforeEach, expect, it } from "vitest";
import { listPushTargets } from "../src/repos/push.ts";
import {
	createUser,
	db,
	json,
	makeApi,
	resetDb,
	type TestApi,
	type TestUser,
} from "./helpers.ts";

beforeEach(resetDb);

const expo = { kind: "expo", token: "ExponentPushToken[phone]" };
const capable = { ...expo, notification_version: 1 };

async function register(api: TestApi, owner: TestUser, body: unknown) {
	const response = await api.request(
		"/v1/push/subscriptions",
		json(body, { method: "POST", headers: owner.auth() })
	);
	expect(response.status).toBe(200);
	const payload = await response.json();
	expect(payload).not.toHaveProperty("subscription.token");
	return PushSubscriptionResponse.parse(payload).subscription;
}

it("keeps a binding across capable refreshes, scoped to one Expo installation", async () => {
	const api = makeApi("2026-10-09T15:00:00Z");
	const owner = await createUser(api, "owner@example.com");
	const old = await register(api, owner, expo);
	expect(old.notification_binding).toBeUndefined();
	const first = await register(api, owner, capable);
	expect(first.id).toBe(old.id);
	expect(first.notification_binding).toBeDefined();
	expect(first.notification_binding).not.toBe(first.id);
	const refresh = await register(api, owner, capable);
	expect(refresh.notification_binding).toBe(first.notification_binding);
	const tablet = await register(api, owner, {
		...capable,
		token: "ExpoPushToken[tablet]",
	});
	expect(tablet.notification_binding).toBeDefined();
	expect(tablet.notification_binding).not.toBe(first.notification_binding);

	const legacy = await register(api, owner, expo);
	expect(legacy.notification_binding).toBeUndefined();
	expect(await listPushTargets(db, owner.id)).toEqual(
		expect.arrayContaining([
			expect.not.objectContaining({ notification_binding: expect.anything() }),
			expect.objectContaining({
				notification_binding: tablet.notification_binding,
			}),
		])
	);
	const upgrade = await register(api, owner, capable);
	expect(upgrade.notification_binding).toBeDefined();
	expect(upgrade.notification_binding).not.toBe(first.notification_binding);
});

it("never restores a stale binding when a token moves between users with the same client id", async () => {
	const api = makeApi(undefined, { ALLOW_SIGNUP: "true" });
	const owner = await createUser(api, "owner@example.com");
	const other = await createUser(api, "other@example.com");
	const first = await register(api, owner, capable);
	const replay = {
		...capable,
		id: first.id,
		notification_binding: first.notification_binding,
	};
	const transferred = await register(api, other, replay);
	expect(await listPushTargets(db, owner.id)).toEqual([]);
	const returned = await register(api, owner, replay);
	expect(await listPushTargets(db, other.id)).toEqual([]);
	const bindings = [first, transferred, returned].map(
		(row) => row.notification_binding
	);
	expect(bindings).not.toContain(undefined);
	expect(new Set(bindings).size).toBe(3);
});
