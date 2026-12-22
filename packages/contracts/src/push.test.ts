import { expect, it } from "vitest";
import { NotificationNotice, RegisterPushSubscriptionRequest } from "./push.ts";

it("allows only an optional supported Expo version and strips a client-supplied binding", () => {
	const legacy = { kind: "expo", token: "ExpoPushToken[phone]" };
	expect(RegisterPushSubscriptionRequest.parse(legacy)).toEqual(legacy);
	const capable = { ...legacy, notification_version: 1 };
	expect(
		RegisterPushSubscriptionRequest.parse({
			...capable,
			notification_binding: "client",
		})
	).toEqual(capable);
	expect(
		RegisterPushSubscriptionRequest.safeParse({
			...legacy,
			notification_version: 2,
		}).success
	).toBe(false);
});

it("rejects unrecognized metadata, invalid time spans and unsupported notice kinds", () => {
	const notice = {
		v: 1,
		kind: "digest",
		date: "2026-12-21",
		binding: "01943091-0b59-7000-8000-000000000001",
		generated_at: 1,
		expires_at: 2,
		show_titles: false,
		facts_seq: 0,
		organization_version: 0,
	};
	expect(NotificationNotice.parse(notice)).toEqual(notice);
	for (const invalid of [
		{ title: "private" },
		{ expires_at: 1 },
		{ kind: "test" },
		{ facts_seq: -1 },
		{ date: "2026-02-30" },
		{ binding: "" },
	]) {
		expect(
			NotificationNotice.safeParse({ ...notice, ...invalid }).success
		).toBe(false);
	}
});
