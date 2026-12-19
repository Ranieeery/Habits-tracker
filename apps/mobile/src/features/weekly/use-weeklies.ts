import { useQuery } from "@tanstack/react-query";
import { useServices } from "@/data/services.ts";
import { useWeeklyRange } from "@/data/hooks.ts";
import { queryKeys } from "@/data/query-keys.ts";

export function useWeeklyUser() {
	const { local } = useServices();
	return (
		useQuery({
			queryKey: [...queryKeys.goals, "weekly-user"],
			networkMode: "always",
			queryFn: async () => (await local.getMeta("user_id")) ?? "",
		}).data ?? ""
	);
}
export function useWeeklies() {
	return useWeeklyRange(useWeeklyUser(), "1900-01-07", "9999-12-25").data;
}
export type Weeks = NonNullable<ReturnType<typeof useWeeklies>>;
