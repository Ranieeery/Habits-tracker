import { it, expect } from "vitest";
import { createManagementMemory } from "./management-snapshot.ts";
it("keeps the selected history folder, search and scroll offset only in the owning session", () => {
	const first = createManagementMemory(),
		another = createManagementMemory();
	const state = {
		historyOpen: true,
		archived: true,
		expanded: true,
		filters: { kind: "task" as const, status: null, search: "Consulta" },
		offset: 970,
	};
	first.save(state);
	expect(first.read()).toEqual(state);
	expect(another.read()).toBeUndefined();
	first.save({ ...state, offset: 230 });
	expect(first.read()?.offset).toBe(230);
	expect(createManagementMemory().read()).toBeUndefined();
});
