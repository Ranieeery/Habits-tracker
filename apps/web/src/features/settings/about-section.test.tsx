import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import {
	AppUpdates,
	checkForUpdate,
	type UpdateStatus,
} from "@/lib/app-updates.ts";
import { version } from "../../../package.json";
import { AboutSection } from "./about-section.tsx";

function registration() {
	const worker = Object.assign(new EventTarget(), { state: "installing" });
	const registration = {
		update: vi.fn<ServiceWorkerRegistration["update"]>(),
		waiting: null as ServiceWorker | null,
		installing: null as ServiceWorker | null,
	};
	return { worker, registration };
}

it("shows the loaded version without claiming that an unsupported browser is up to date", () => {
	render(<AboutSection />);
	expect(screen.getByText(version)).toBeVisible();
	expect(
		screen.getByRole("button", { name: "Verificar atualizações" })
	).toBeDisabled();
	expect(screen.getByRole("status")).toHaveTextContent("indisponível");
});

it("checks on demand and only applies an update on a separate explicit action", async () => {
	const user = userEvent.setup();
	const check = vi.fn(),
		apply = vi.fn();
	const view = (status: UpdateStatus) => (
		<AppUpdates value={{ status, check, apply }}>
			<AboutSection />
		</AppUpdates>
	);
	const { rerender } = render(view("idle"));
	await user.click(
		screen.getByRole("button", { name: "Verificar atualizações" })
	);
	expect(check).toHaveBeenCalledOnce();
	rerender(view("checking"));
	expect(screen.getByRole("button")).toBeDisabled();
	rerender(view("ready"));
	expect(screen.getByRole("status")).toHaveTextContent(
		"Nova versão disponível"
	);
	expect(apply).not.toHaveBeenCalled();
	await user.click(
		screen.getByRole("button", { name: "Atualizar e recarregar" })
	);
	expect(apply).toHaveBeenCalledOnce();
});

it("distinguishes offline, failed checks and successful checks without an update", async () => {
	const { registration: reg } = registration();
	const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
	expect(await checkForUpdate(reg)).toBe("offline");
	expect(reg.update).not.toHaveBeenCalled();
	online.mockReturnValue(true);
	reg.update.mockRejectedValueOnce(new Error("Unavailable"));
	expect(await checkForUpdate(reg)).toBe("failed");
	expect(await checkForUpdate(reg)).toBe("current");
});

it("uses the ongoing installation and recognizes an already waiting update offline", async () => {
	const { registration: reg, worker } = registration();
	reg.installing = worker as ServiceWorker;
	const result = checkForUpdate(reg);
	reg.waiting = reg.installing;
	reg.installing = null;
	worker.state = "installed";
	worker.dispatchEvent(new Event("statechange"));
	expect(await result).toBe("ready");
	vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
	expect(await checkForUpdate(reg)).toBe("ready");
	expect(reg.update).not.toHaveBeenCalled();
});

it("reports a failed install instead of announcing the latest version", async () => {
	const { registration: reg, worker } = registration();
	reg.installing = worker as ServiceWorker;
	const result = checkForUpdate(reg);
	worker.state = "redundant";
	worker.dispatchEvent(new Event("statechange"));
	expect(await result).toBe("failed");
});
