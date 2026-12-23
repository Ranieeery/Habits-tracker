// The registration cache belongs to a signed-in session, not just a device.
// SQLite also checks the account inside each binding read/write.
import { invalidateNotifications } from "./notification-revision.ts";
import { isUnauthorized } from "./errors.ts";
import type { Services } from "./services.ts";

type Store = Pick<
	Services["local"],
	"getMeta" | "readPushBinding" | "setPushBinding"
>;
type Deps = {
	local: Store;
	auth: Pick<Services["auth"], "getCookie">;
	pushDevice: Pick<
		Services["pushDevice"],
		"registration" | "storedId" | "storeId"
	>;
	notifications: Pick<
		Services["notifications"],
		"registerDevice" | "unregisterDevice"
	>;
	expireSession: Services["expireSession"];
};

const releases = new WeakMap<Store, (binding: string) => void>();
export function onBindingReleased(
	local: Store,
	listener: (binding: string) => void
) {
	releases.set(local, listener);
	return () => {
		if (releases.get(local) === listener) releases.delete(local);
	};
}
async function clearBinding(
	local: Store,
	owner: string,
	current: Registration
) {
	const listener = releases.get(local);
	const previous = listener
		? await local.readPushBinding(owner).catch(() => null)
		: null;
	if (current !== registrations.get(local)) return;
	if (await local.setPushBinding(owner, null)) {
		invalidateNotifications(local);
		if (previous) listener?.(previous);
	}
}
class Registration {
	controller = new AbortController();
	token: string | null = null;
	flight: Promise<boolean> | null = null;
}
const registrations = new WeakMap<Store, Registration>();

function registration(local: Store) {
	let current = registrations.get(local);
	if (!current) {
		current = new Registration();
		registrations.set(local, current);
	}
	return current;
}

/** Capture before async work and check signal.aborted before acting. */
export function notificationSession(local: Store): AbortSignal {
	return registration(local).controller.signal;
}

export function startNotificationSession(local: Store) {
	if (notificationSession(local).aborted) registrations.delete(local);
}

/** Block immediately, even while sign-out is waiting for sync or offline. */
export async function invalidatePushRegistration(local: Store) {
	const current = registration(local);
	current.controller.abort();
	current.token = null;
	try {
		const owner = await local.getMeta("user_id");
		if (owner && current === registrations.get(local)) {
			await clearBinding(local, owner, current);
		}
	} catch {
		// Never prevent sign-out. The session remains blocked.
	}
}

export async function readNotificationBinding({
	local,
	auth,
}: Pick<Deps, "local" | "auth">): Promise<string | null> {
	const signal = notificationSession(local);
	try {
		if (signal.aborted || !(await auth.getCookie())) return null;
		const owner = await local.getMeta("user_id");
		const binding = owner && (await local.readPushBinding(owner));
		return signal.aborted ? null : binding;
	} catch {
		return null;
	}
}

/** All callers in the same session share the request in flight. */
export function registerThisDevice(deps: Deps): Promise<boolean> {
	const current = registration(deps.local);
	if (current.controller.signal.aborted) return Promise.resolve(false);
	current.flight ??= register(deps, current).finally(() => {
		current.flight = null;
	});
	return current.flight;
}

async function register(
	{ local, pushDevice, notifications, expireSession }: Deps,
	current: Registration
) {
	const { signal } = current.controller;
	const owner = await local.getMeta("user_id");
	if (!owner || signal.aborted) return false;
	const device = await pushDevice.registration();
	if (signal.aborted) return false;
	if (device && device.token === current.token) return true;
	if (!device || current.token) {
		current.token = null;
		await clearBinding(local, owner, current);
	}
	if (!device || (await local.getMeta("user_id")) !== owner || signal.aborted)
		return false;
	try {
		const subscription = await notifications.registerDevice(
			device.token,
			device.label,
			signal
		);
		if (signal.aborted) return false;
		const saved = await local.setPushBinding(
			owner,
			subscription.notification_binding ?? null
		);
		if (!saved || signal.aborted) return false;
		invalidateNotifications(local);
		await pushDevice.storeId(subscription.id);
		if (signal.aborted) return false;
		current.token = device.token;
		return true;
	} catch (error) {
		if (signal.aborted) return false;
		if (isUnauthorized(error)) expireSession();
		throw error;
	}
}

/** Before signing out, while the session still exists. Never throws. */
export async function unregisterThisDevice({
	pushDevice,
	notifications,
}: Deps): Promise<void> {
	try {
		const id = await pushDevice.storedId();
		if (id) await notifications.unregisterDevice(id);
	} catch {
		// Offline or already gone: the token stops working on uninstall and
		// the server removes it on DeviceNotRegistered.
	}
	await pushDevice.storeId(null).catch(() => undefined);
}
