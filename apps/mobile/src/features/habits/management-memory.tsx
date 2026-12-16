import { createContext, useContext, useState, type ReactNode } from "react";
import { useSession } from "@/data/hooks.ts";
import { createManagementMemory } from "./management-snapshot.ts";
const SessionMemory = createContext<ReturnType<
	typeof createManagementMemory
> | null>(null);

// The authenticated stack owns this transient view. Searching never writes names
// to persistent storage or navigation params.
export function ManagementMemoryProvider({
	children,
}: {
	children: ReactNode;
}) {
	const { data } = useSession();
	return (
		<AccountMemory key={data?.status === "signed_in" ? data.user?.id : ""}>
			{children}
		</AccountMemory>
	);
}

function AccountMemory({ children }: { children: ReactNode }) {
	const [value] = useState(createManagementMemory);
	return (
		<SessionMemory.Provider value={value}>{children}</SessionMemory.Provider>
	);
}

export function useManagementMemory() {
	const value = useContext(SessionMemory);
	if (!value) throw new Error("Missing management memory");
	return value;
}
