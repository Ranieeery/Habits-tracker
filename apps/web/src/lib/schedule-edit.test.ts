import { expect, it } from "vitest";
import { fakeServices, habit, TODAY } from "@/test/harness.tsx";
import { scheduleEdit } from "@habits/core";
import { updateHabit } from "./queries.ts";
import { ScheduleHistoryUnavailable } from "./errors.ts";
it("never sends a schedule PATCH to a legacy server", async () => {
	const { services, requests } = fakeServices();
	const original = habit({
		id: "0199c9a0-0000-7000-8000-000000000005",
		name: "Ler",
	});
	await expect(
		updateHabit(services.api, original.id, {
			schedule: { type: "weekdays", days: [3] },
			schedule_edit: scheduleEdit(original, TODAY),
		})
	).rejects.toBeInstanceOf(ScheduleHistoryUnavailable);
	expect(requests.map((r) => r.method)).toEqual(["GET"]);
});
