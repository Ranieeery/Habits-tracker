import { describe, expect, it, vi } from "vitest";
import { DataError } from "./errors.ts";
import {
	invalidatePushRegistration,
	notificationSession,
	readNotificationBinding,
	registerThisDevice,
	startNotificationSession,
} from "./push-registration.ts";
import {
	createAuthenticatedApiClient,
	createRemoteNotifications,
} from "./remote-repository.ts";

function setup() {
	let binding: string | null = "previous";
	const getMeta = vi.fn(async () => "A");
	const local = {
		getMeta,
		readPushBinding: vi.fn(async () => binding),
		setPushBinding: vi.fn(async (owner: string, value: string | null) => {
			if (owner !== (await getMeta())) return false;
			binding = value;
			return true;
		}),
	};
	return {
		local,
		auth: { getCookie: vi.fn(async () => "session") },
		pushDevice: {
			registration: vi.fn<() => Promise<{ token: string; label: null } | null>>(
				async () => ({ token: "token", label: null })
			),
			storeId: vi.fn(async () => {}),
			storedId: vi.fn(async () => null),
		},
		notifications: {
			registerDevice: vi.fn(async () => ({
				id: "device",
				notification_binding: "first",
			})),
			unregisterDevice: vi.fn(async () => {}),
		},
		expireSession: vi.fn(() => void invalidatePushRegistration(local)),
	};
}

describe("Android notification registration", () => {
	it("reads the binding on a cold start only with a session", async () => {
		const deps = setup();
		expect(await readNotificationBinding(deps)).toBe("previous");
		deps.auth.getCookie.mockResolvedValue("");
		expect(await readNotificationBinding(deps)).toBeNull();
		deps.auth.getCookie.mockRejectedValue(new Error());
		expect(await readNotificationBinding(deps)).toBeNull();
	});
	it("discards an in-flight SQLite read when sign-out starts", async () => {
		const deps = setup();
		const response = Promise.withResolvers<string>();
		const started = Promise.withResolvers<void>();
		deps.local.readPushBinding.mockImplementationOnce(() => {
			started.resolve();
			return response.promise;
		});
		const read = readNotificationBinding(deps);
		await started.promise;
		const clearing = invalidatePushRegistration(deps.local);
		response.resolve("previous");
		expect(await read).toBeNull();
		await clearing;
		expect(deps.local.setPushBinding).toHaveBeenCalledWith("A", null);
	});
	it("shares a request, caches its token and forgets the binding on permission loss", async () => {
		const deps = setup();
		await Promise.all([registerThisDevice(deps), registerThisDevice(deps)]);
		expect(await registerThisDevice(deps)).toBe(true);
		expect(deps.notifications.registerDevice).toHaveBeenCalledTimes(1);
		expect(await readNotificationBinding(deps)).toBe("first");
		deps.pushDevice.registration.mockResolvedValueOnce(null);
		expect(await registerThisDevice(deps)).toBe(false);
		expect(await readNotificationBinding(deps)).toBeNull();
	});
	it("ignores late responses after account switches even for the same token", async () => {
		const deps = setup();
		const response = Promise.withResolvers<{
			id: string;
			notification_binding: string;
		}>();
		const started = Promise.withResolvers<void>();
		deps.notifications.registerDevice.mockImplementationOnce(() => {
			started.resolve();
			return response.promise;
		});
		const signal = notificationSession(deps.local);
		const pending = registerThisDevice(deps);
		await started.promise;
		await invalidatePushRegistration(deps.local);
		expect(signal.aborted).toBe(true);
		expect(await registerThisDevice(deps)).toBe(false);
		deps.local.getMeta.mockResolvedValue("B");
		startNotificationSession(deps.local);
		await registerThisDevice(deps);
		response.resolve({ id: "stale", notification_binding: "stale" });
		expect(await pending).toBe(false);
		expect(await readNotificationBinding(deps)).toBe("first");
		expect(deps.pushDevice.storeId).toHaveBeenCalledTimes(1);
		expect(deps.pushDevice.storeId).toHaveBeenCalledWith("device");
	});
	it("preserves offline reception but expires a rejected session", async () => {
		const deps = setup();
		for (const kind of ["offline", "unauthorized"] as const) {
			deps.notifications.registerDevice.mockRejectedValueOnce(
				new DataError(kind, "failed")
			);
			await expect(registerThisDevice(deps)).rejects.toMatchObject({ kind });
			expect(await readNotificationBinding(deps)).toBe(
				kind === "offline" ? "previous" : null
			);
		}
		expect(deps.expireSession).toHaveBeenCalledOnce();
	});
	it("advertises v1 and still registers visible push with an older API", async () => {
		const deps = setup();
		const id = "00000000-0000-4000-8000-000000000001";
		const fetcher: typeof fetch = async (_, init) => {
			expect(JSON.parse(String(init?.body))).toEqual({
				kind: "expo",
				token: "token",
				notification_version: 1,
			});
			return Response.json({
				subscription: {
					id,
					kind: "expo",
					device_label: null,
					last_seen_at: 1,
					created_at: 1,
					updated_at: 1,
				},
			});
		};
		const notifications = createRemoteNotifications(
			createAuthenticatedApiClient("https://example.invalid", fetcher)
		);
		expect(await registerThisDevice({ ...deps, notifications })).toBe(true);
		expect(deps.pushDevice.storeId).toHaveBeenCalledWith(id);
		expect(await readNotificationBinding(deps)).toBeNull();
	});
});
