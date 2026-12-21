import { describe, it, expect } from "vitest";
import {
	setup,
	date,
	user,
	at,
	settings,
} from "../../data/local/testing/projection.ts";
import { notificationPath } from "../../data/push-logic.ts";
import { foregroundNotice } from "./foreground.ts";

async function fixture() {
	const { store, open, newId } = await setup();
	const binding = newId();
	await store.setPushBinding(user, binding);
	const services = {
		local: store,
		now: () => at,
		auth: { getCookie: async () => "session" },
	};
	const message = (extra: Record<string, unknown> = {}, kind = "digest") => ({
		data: {
			kind,
			url: "/day/hoje",
			notice: JSON.stringify({
				v: 1,
				binding,
				kind,
				date,
				generated_at: at - 100,
				expires_at: at + 1000,
				show_titles: true,
				organization_version: 1,
				facts_seq: 5,
				...extra,
			}),
		},
		title: "Habits",
		body: "Private",
	});
	return { services, message, binding, newId, open };
}
describe("foreground notifications", () => {
	it("remembers one toast per kind and day across restarts and registration refreshes", async () => {
		const { services, message, binding, open } = await fixture();
		const receive = () => foregroundNotice(services, message());
		expect(
			(await Promise.all([receive(), receive()])).filter(Boolean)
		).toHaveLength(1);
		await services.local.setPushBinding(user, binding);
		services.local = open();
		expect(await receive()).toBeNull();
		expect(
			await foregroundNotice(services, message({}, "reminder"))
		).toBeTruthy();
		expect(notificationPath(message().data)).toBe("/");
	});
	it("drops unknown, expired, future, stale and foreign notices without consuming today's slot", async () => {
		const { services, message, newId } = await fixture();
		for (const invalid of [
			{ v: 2 },
			{ target: "x" },
			{ date: "2026-12-25" },
			{ expires_at: at },
			{ generated_at: at + 1 },
			{ facts_seq: 4 },
			{ organization_version: 0 },
			{ binding: newId() },
		]) {
			expect(await foregroundNotice(services, message(invalid))).toBeNull();
		}
		expect(await foregroundNotice(services, message())).toMatchObject({
			body: "Private",
		});
	});
	it("invalidates the old installation and rejects stale account writes", async () => {
		const { services, message, binding, newId } = await fixture();
		const next = newId();
		await services.local.setPushBinding(user, next);
		expect(await foregroundNotice(services, message())).toBeNull();
		expect(
			await foregroundNotice(services, message({ binding: next }))
		).toBeTruthy();
		await services.local.ensureUser("other");
		expect(await services.local.readPushBinding("other")).toBeNull();
		expect(await services.local.setPushBinding(user, binding)).toBe(false);
		expect(await foregroundNotice(services, message())).toBeNull();
	});
	it("uses the more restrictive title preference, including unbound legacy summaries", async () => {
		const { services, message } = await fixture();
		expect(
			(await foregroundNotice(services, message({ show_titles: false })))?.body
		).toContain("Hoje");
		await services.local.setSettings({
			...settings,
			show_titles_in_notifications: false,
		});
		expect(
			(await foregroundNotice(services, message({}, "reminder")))?.body
		).toContain("Hoje");
		expect(
			(
				await foregroundNotice(services, {
					data: { kind: "digest" },
					body: "Private",
				})
			)?.body
		).toContain("Hoje");
		expect(
			(await foregroundNotice(services, { data: { kind: "test" }, body: "OK" }))
				?.body
		).toBe("OK");
	});
	it("keeps the standard tap for corrupt or unfamiliar data", async () => {
		const { services } = await fixture();
		const data = { notice: "{", url: "/history" };
		expect(await foregroundNotice(services, { data })).toBeNull();
		expect((await foregroundNotice(services, {}))?.body).toContain("Hoje");
		expect(notificationPath(data)).toBe("/");
	});
});
