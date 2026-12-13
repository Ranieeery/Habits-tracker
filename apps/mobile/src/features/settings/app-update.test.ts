import { describe, expect, it, vi } from "vitest";
import { prepareUpdate, updatePhase } from "./app-update.ts";

const online = async () => ({ isConnected: true });
const native = {
	isUpdatePending: false,
	isStartupProcedureRunning: false,
	isRestarting: false,
	isDownloading: false,
	isChecking: false,
	isUpdateAvailable: false,
};

function client() {
	return {
		checkForUpdateAsync: vi.fn().mockResolvedValue({ isAvailable: true }),
		fetchUpdateAsync: vi.fn().mockResolvedValue({ isNew: true }),
		reloadAsync: vi.fn(),
	};
}

describe("Android updates", () => {
	it("can prepare an update without restarting", async () => {
		const updates = client();
		expect(await prepareUpdate(updates, online)).toBe("ready");
		expect(updates.fetchUpdateAsync).toHaveBeenCalledOnce();
		expect(updates.reloadAsync).not.toHaveBeenCalled();
	});

	it("honors a rollback directive even when no new manifest is available", async () => {
		const updates = client();
		updates.checkForUpdateAsync.mockResolvedValue({
			isAvailable: false,
			isRollBackToEmbedded: true,
		});
		updates.fetchUpdateAsync.mockResolvedValue({
			isNew: false,
			isRollBackToEmbedded: true,
		});
		expect(await prepareUpdate(updates, online)).toBe("ready");
	});

	it("reports no compatible update only after a successful check", async () => {
		const updates = client();
		updates.checkForUpdateAsync.mockResolvedValue({ isAvailable: false });
		expect(await prepareUpdate(updates, online)).toBe("current");
		updates.checkForUpdateAsync.mockResolvedValue({
			isAvailable: false,
			reason: "updatePreviouslyFailed",
		});
		expect(await prepareUpdate(updates, online)).toBe("failed");
		expect(updates.fetchUpdateAsync).not.toHaveBeenCalled();
	});

	it("does not check offline", async () => {
		const updates = client();
		expect(
			await prepareUpdate(updates, async () => ({ isInternetReachable: false }))
		).toBe("offline");
		expect(updates.checkForUpdateAsync).not.toHaveBeenCalled();
	});

	it("never suggests restarting after an unavailable download or network error", async () => {
		const updates = client();
		updates.fetchUpdateAsync.mockResolvedValue({ isNew: false });
		expect(await prepareUpdate(updates, online)).toBe("failed");
		updates.fetchUpdateAsync.mockRejectedValue(new Error());
		expect(await prepareUpdate(updates, online)).toBe("failed");
		updates.checkForUpdateAsync.mockRejectedValue(new Error());
		expect(await prepareUpdate(updates, online)).toBe("failed");
	});

	it("respects startup activity and automatically downloaded updates", () => {
		expect(
			updatePhase({ ...native, isStartupProcedureRunning: true }, "idle")
		).toBe("checking");
		expect(updatePhase({ ...native, isUpdateAvailable: true }, "idle")).toBe(
			"available"
		);
		expect(updatePhase({ ...native, isDownloading: true }, "checking")).toBe(
			"downloading"
		);
		const pending = { ...native, isUpdatePending: true };
		expect(updatePhase(pending, "current")).toBe("ready");
		expect(updatePhase(pending, "restartFailed")).toBe("restartFailed");
		expect(updatePhase(pending, "restarting")).toBe("restarting");
	});
});
