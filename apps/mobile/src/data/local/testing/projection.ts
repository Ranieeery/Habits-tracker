import { uuidV7 } from "@habits/core";
import { createLocalStore } from "../store.ts";
import { openNodeDatabase } from "./node-sql.ts";
import { createLocalRepository } from "../local-repository.ts";
export const at = Date.parse("2026-12-27T02:50:00Z");
export const date = "2026-12-26";
export const user = "private-account";
export const settings = {
	timezone: "America/Sao_Paulo",
	reminder_time: null,
	morning_digest_enabled: true,
	show_titles_in_notifications: true,
	created_at: 1,
	updated_at: 1,
};
export async function setup() {
	const db = openNodeDatabase();
	const open = () => createLocalStore(async () => db);
	const store = open();
	await store.ensureUser(user);
	await store.setSettings(settings);
	await store.setMeta("cursor", "c");
	await store.setDesktopOrganization(
		{ version: 1, classifications: {}, merges: [] },
		{ snapshotSeq: 5 }
	);
	await store.applyGoalPullPage(
		user,
		{
			protocol: 1,
			goal_version: 1,
			states: [],
			entries: [],
			cursor: "a",
			has_more: false,
			facts_seq: 5,
		},
		null
	);
	await store.commitWeeklyPull(user, null, [
		{
			protocol: 1,
			weekly_version: 1,
			routines: [],
			entries: [],
			cursor: "a",
			has_more: false,
			facts_seq: 5,
		},
	]);
	await store.setMeta("initial_sync_done", "1");
	let seq = 0;
	const newId = () => {
		const bytes = new Uint8Array(16);
		bytes[15] = ++seq;
		return uuidV7(at, bytes);
	};
	const fail = (): never => {
		throw Error("Unexpected network call");
	};
	const repo = createLocalRepository({
		store,
		now: () => at,
		newId,
		onWrite: () => {},
		remoteSettings: { getSettings: fail, updateSettings: fail },
	});
	return { store, repo, open, newId };
}
