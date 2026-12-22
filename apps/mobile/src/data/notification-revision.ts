// One revision per SQLite mirror. No notification text or account id in memory here.
type Revision = { version: number; listeners: Set<() => void> };
const revisions = new WeakMap<object, Revision>();
function revision(local: object) {
	let current = revisions.get(local);
	if (!current) {
		current = { version: 0, listeners: new Set() };
		revisions.set(local, current);
	}
	return current;
}
export function notificationRevision(local: object) {
	return revision(local).version;
}
export function invalidateNotifications(local: object) {
	const current = revision(local);
	current.version++;
	refreshNotifications(local);
}
// Receiving another push is not a database change. Both kinds may arrive together.
export function refreshNotifications(local: object) {
	for (const listener of revision(local).listeners) listener();
}
export function observeNotifications(local: object, listener: () => void) {
	const { listeners } = revision(local);
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}
