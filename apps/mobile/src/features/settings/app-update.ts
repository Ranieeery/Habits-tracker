import type {
	UpdateCheckResult,
	UpdateFetchResult,
	UseUpdatesReturnType,
} from "expo-updates";

type UpdateClient = {
	checkForUpdateAsync: () => Promise<
		Pick<UpdateCheckResult, "isAvailable" | "isRollBackToEmbedded" | "reason">
	>;
	fetchUpdateAsync: () => Promise<
		Pick<UpdateFetchResult, "isNew" | "isRollBackToEmbedded">
	>;
};

type UpdateResult = "current" | "ready" | "offline" | "failed";
export type ManualUpdateState =
	UpdateResult | "idle" | "checking" | "restarting" | "restartFailed";

/** A manual check may prepare a restart, but must never trigger it. */
export async function prepareUpdate(
	client: UpdateClient,
	network: () => Promise<{
		isConnected?: boolean;
		isInternetReachable?: boolean;
	}>
): Promise<UpdateResult> {
	try {
		const connection = await network();
		if (
			connection.isConnected === false ||
			connection.isInternetReachable === false
		) {
			return "offline";
		}
		const check = await client.checkForUpdateAsync();
		if (!check.isAvailable && !check.isRollBackToEmbedded) {
			return check.reason === "updatePreviouslyFailed" ? "failed" : "current";
		}
		const result = await client.fetchUpdateAsync();
		return result.isNew || result.isRollBackToEmbedded ? "ready" : "failed";
	} catch {
		return "failed";
	}
}

/** Include automatic checks and downloads started by the native launcher. */
export function updatePhase(
	native: Pick<
		UseUpdatesReturnType,
		| "isChecking"
		| "isDownloading"
		| "isRestarting"
		| "isStartupProcedureRunning"
		| "isUpdatePending"
		| "isUpdateAvailable"
	>,
	manual: ManualUpdateState
) {
	if (native.isRestarting || manual === "restarting") return "restarting";
	if (native.isDownloading) return "downloading";
	if (
		native.isChecking ||
		native.isStartupProcedureRunning ||
		manual === "checking"
	)
		return "checking";
	if (manual === "restartFailed") return "restartFailed";
	if (native.isUpdatePending || manual === "ready") return "ready";
	if (native.isUpdateAvailable && manual === "idle") return "available";
	return manual;
}
