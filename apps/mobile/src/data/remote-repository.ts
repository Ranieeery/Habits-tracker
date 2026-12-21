// Online-only HTTP endpoints (settings, desktop organization, task merges,
// archived-task reuse, and push registration), plus the authenticated `fetch`.
// With `sync/transport.ts`, the only modules that talk to `@habits/api-client`.
import {
	type ApiClient,
	createApiClient,
	readExport,
	unwrap,
} from "@habits/api-client";
import {
	DesktopOrganizationSchema,
	HistoryArchive,
	PushSubscriptionResponse,
} from "@habits/contracts";
import { toDataError } from "./errors.ts";
import type {
	NotificationsRepository,
	RemoteRepository,
} from "./repository.ts";

/** Runs a request and turns any failure into a `DataError`. */
async function call<T>(request: () => Promise<T>): Promise<T> {
	try {
		return await request();
	} catch (error) {
		throw toDataError(error);
	}
}

export function createRemoteRepository(api: ApiClient): RemoteRepository {
	return {
		readExport: (options) => call(() => readExport(api, options)),
		getHistoryArchive: () =>
			call(async () =>
				HistoryArchive.parse(await unwrap(api.v1["history-archive"].$get()))
			),
		updateHistoryArchive: (json) =>
			call(async () =>
				HistoryArchive.parse(
					await unwrap(api.v1["history-archive"].$put({ json }))
				)
			),
		getSettings: () =>
			call(async () => (await unwrap(api.v1.settings.$get())).settings),
		updateSettings: (changes) =>
			call(
				async () =>
					(await unwrap(api.v1.settings.$patch({ json: changes }))).settings
			),
		getDesktopOrganization: () =>
			call(async () =>
				DesktopOrganizationSchema.parse(
					await unwrap(api.v1["desktop-organization"].$get())
				)
			),
		updateDesktopOrganization: (organization) =>
			call(async () =>
				DesktopOrganizationSchema.parse(
					await unwrap(
						api.v1["desktop-organization"].$put({ json: organization })
					)
				)
			),
		previewTaskMerge: (selection) =>
			call(() =>
				unwrap(
					api.v1["desktop-organization"]["merge-preview"].$post({
						json: selection,
					})
				)
			),
		confirmTaskMerge: (request) =>
			call(async () =>
				DesktopOrganizationSchema.parse(
					await unwrap(
						api.v1["desktop-organization"].merges.$post({ json: request })
					)
				)
			),
		undoTaskMerge: (mergeId, version) =>
			call(async () =>
				DesktopOrganizationSchema.parse(
					await unwrap(
						api.v1["desktop-organization"].merges[":merge_id"].$delete({
							param: { merge_id: mergeId },
							query: { version: String(version) },
						})
					)
				)
			),
		listArchivedTasks: () =>
			call(
				async () => (await unwrap(api.v1.habits["archived-tasks"].$get())).tasks
			),
		reuseArchivedTask: (body) =>
			call(() => unwrap(api.v1.habits["archived-tasks"].$post({ json: body }))),
	};
}

export function createRemoteNotifications(
	api: ApiClient
): NotificationsRepository {
	return {
		registerDevice: (token, label, signal) =>
			call(
				async () =>
					PushSubscriptionResponse.parse(
						await unwrap(
							api.v1.push.subscriptions.$post(
								{
									json: {
										kind: "expo",
										notification_version: 1,
										token,
										...(label ? { device_label: label } : {}),
									},
								},
								{ init: { signal } }
							)
						)
					).subscription
			),
		unregisterDevice: (deviceId) =>
			call(async () => {
				await unwrap(
					api.v1.push.subscriptions[":subscription_id"].$delete({
						param: { subscription_id: deviceId },
					})
				);
			}),
		sendTest: () => call(() => unwrap(api.v1.push.test.$post())),
	};
}

/**
 * `fetch` that authenticates with the Better Auth session cookie kept in
 * SecureStore. `credentials: "omit"` keeps the native cookie jar out of it,
 * as the Better Auth Expo docs recommend.
 */
export function authenticatedFetch(
	getCookie: () => Promise<string>
): typeof fetch {
	return async (input, init) => {
		const headers = new Headers(init?.headers);
		const cookie = await getCookie();
		if (cookie) headers.set("cookie", cookie);
		return fetch(input, { ...init, headers, credentials: "omit" });
	};
}

export function createAuthenticatedApiClient(
	baseUrl: string,
	fetcher: typeof fetch
): ApiClient {
	return createApiClient({ baseUrl, fetch: fetcher });
}
