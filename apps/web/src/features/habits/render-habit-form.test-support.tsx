import type { ReactElement } from "react";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ServicesContext } from "@/lib/services.ts";
import { fakeServices } from "@/test/harness.tsx";

export function renderHabitForm(form: ReactElement) {
	const { services } = fakeServices();
	return render(
		<ServicesContext value={services}>
			<QueryClientProvider client={new QueryClient()}>
				{form}
			</QueryClientProvider>
		</ServicesContext>
	);
}
