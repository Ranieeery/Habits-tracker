export type Bounds = { y: number; height: number };
export type OrderItem = {
	id: string;
	name: string;
	sort_key?: string | null;
	revision?: number;
	updated_at?: number;
};

export function canMoveItems(daily: number, weekly: number) {
	return daily > 1 || weekly > 1;
}

// A rename can wrap a row onto another line even if its timestamp hasn't
// changed. Never keep dragging against the old row bounds after a sync.
export function orderVersion(items: readonly OrderItem[]) {
	return JSON.stringify(
		items.map(({ id, name, sort_key, revision, updated_at }) => [
			id,
			name,
			sort_key,
			revision,
			updated_at,
		])
	);
}

// Coordinates in scroll content, restricted to the source section. Crossing
// a sibling's midpoint places the marker on its far side.
export function dropIndex(rows: readonly Bounds[], from: number, y: number) {
	const first = rows[0],
		last = rows.at(-1);
	if (!first || !last || !rows[from] || y < first.y || y > last.y + last.height)
		return null;
	let to = 0;
	for (const [i, row] of rows.entries()) {
		if (i !== from && y >= row.y + row.height / 2) to++;
	}
	return to;
}

export function edgeStep(y: number, height: number) {
	if (y < 0 || y > height) return 0;
	const edge = Math.min(64, height / 4);
	if (!edge) return 0;
	const distance = Math.min(y, height - y);
	return distance >= edge
		? 0
		: Math.ceil(12 * (1 - distance / edge)) * (y < edge ? -1 : 1);
}
