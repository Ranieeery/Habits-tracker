import { describe, it, expect, vi } from "vitest";
import type { ExportData } from "@habits/contracts";
import { DataError } from "./errors.ts";
import { createAccountExport } from "./account-export.ts";
const selection = { format: "json" } as const;
const data: ExportData = {
	selection,
	today: "2026-12-11",
	generated_at: 1,
	timezone: "UTC",
	reuses: [],
	metadata: { groups: [], classifications: {}, placements: {} },
	facts: {
		habits: [],
		completions: [],
		reschedules: [],
		merges: [],
		goalStates: [],
		goalEntries: [],
		weeklyRoutines: [],
		weeklyEntries: [],
	},
};
function setup() {
	const destination = {
		reserve: vi.fn(() => "ticket"),
		save: vi.fn(async () => true),
		cancel: vi.fn(),
	};
	const deps = {
		destination,
		read: vi.fn(async () => data),
		sync: vi.fn(async () => "synced"),
		counts: vi.fn(async () => ({ pending: 0, failed: 0 })),
		currentUser: vi.fn(async () => "one"),
		expire: vi.fn(),
	};
	return { ...deps, ...createAccountExport(deps) };
}
describe("Android account export", () => {
	it("blocks outstanding edits, conflicts and offline attempts", async () => {
		const job = setup();
		job.counts
			.mockResolvedValueOnce({ pending: 1, failed: 0 })
			.mockResolvedValueOnce({ pending: 0, failed: 1 });
		await job.generate(selection);
		expect(job.getState().stage).toBe("error");
		await job.generate(selection);
		expect(job.getState().stage).toBe("conflict");
		job.sync.mockResolvedValueOnce("offline");
		await job.generate(selection);
		expect(job.read).not.toHaveBeenCalled();
	});
	it("expires the session on 401 and hides raw errors", async () => {
		const job = setup();
		job.read.mockRejectedValue(new DataError("unauthorized", "secret"));
		await job.generate(selection);
		expect(job.expire).toHaveBeenCalledOnce();
		expect(job.getState().ready).toBeNull();
	});
	it("discards an old account before showing the picker", async () => {
		const job = setup();
		await job.generate(selection);
		expect(job.getState().stage).toBe("ready");
		job.currentUser.mockResolvedValue("two");
		await job.save();
		expect(job.destination.reserve).not.toHaveBeenCalled();
		expect(job.getState().ready).toBeNull();
	});
	it("retains the file on dismissal and write failure, releases on success", async () => {
		const job = setup();
		await Promise.all([job.generate(selection), job.generate(selection)]);
		expect(job.read).toHaveBeenCalledOnce();
		job.destination.save
			.mockResolvedValueOnce(false)
			.mockRejectedValueOnce(Error("private"));
		await job.save();
		expect(job.getState()).toMatchObject({ stage: "ready", error: null });
		await job.save();
		expect(job.getState().error).not.toContain("private");
		await Promise.all([job.save(), job.save()]);
		expect(job.destination.save).toHaveBeenCalledTimes(3);
		expect(job.getState()).toMatchObject({ stage: "saved", ready: null });
	});
	it("ignores late completions after cancellation during read or native save", async () => {
		const job = setup();
		job.read.mockImplementationOnce(async () => {
			job.cancel();
			return data;
		});
		await job.generate(selection);
		expect(job.getState().stage).toBe("idle");
		await job.generate(selection);
		job.destination.save.mockImplementationOnce(async () => {
			job.cancel();
			return true;
		});
		await job.save();
		expect(job.destination.cancel).toHaveBeenCalledOnce();
		expect(job.getState()).toMatchObject({ stage: "idle", ready: null });
	});
});
