// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import QRScannerDialog from "./qr-scanner-dialog";

const { capture, captureException, updateAttendance } = vi.hoisted(() => ({
	capture: vi.fn(),
	captureException: vi.fn(),
	updateAttendance: vi.fn(),
}));

vi.mock("posthog-js/react", () => ({ usePostHog: () => ({ capture, captureException }) }));
vi.mock("convex/react", () => ({
	useMutation: () => updateAttendance,
	useQuery: () => ({ firstName: "Ada", lastName: "Lov" }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("next/dynamic", () => ({
	default:
		() =>
		({ onDecodedAction }: Readonly<{ onDecodedAction: (text: string) => void }>) => (
			<button type="button" onClick={() => onDecodedAction("registration1")}>
				Skann
			</button>
		),
}));

let root: Root;

const press = (text: string) =>
	act(async () =>
		[...document.querySelectorAll("button")]
			.find(({ textContent }) => textContent?.trim() === text)
			?.click(),
	);

beforeEach(async () => {
	Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
	vi.clearAllMocks();
	root = createRoot(document.body.appendChild(document.createElement("div")));
	await act(async () => root.render(<QRScannerDialog />));
	await press("Skann QR-kode");
	await press("Skann");
});

afterEach(() => {
	act(() => root.unmount());
	document.body.replaceChildren();
});

describe("QRScannerDialog", () => {
	it("names its close button in Norwegian", () => {
		expect(document.querySelector('[data-slot="dialog-close"]')?.textContent).toBe("Lukk");
	});

	it("confirms a saved attendance", async () => {
		updateAttendance.mockResolvedValue(null);
		await press("Oppmøtt");

		expect(updateAttendance).toHaveBeenCalledWith({ id: "registration1", newStatus: "confirmed" });
		expect(vi.mocked(toast.success).mock.lastCall?.[0]).toBe("Oppmøtet er registrert");
		expect(captureException).not.toHaveBeenCalled();
	});

	it("sends the thrown error to PostHog and explains what to do", async () => {
		const saveError = new Error("Server Error");
		updateAttendance.mockRejectedValue(saveError);
		await press("Møtt sent");

		expect(captureException.mock.calls).toStrictEqual([
			[
				saveError,
				{
					site: "bifrost",
					error_name: "bifrost-registration_by_qr_code_error",
					registrationId: "registration1",
					newStatus: "late",
				},
			],
		]);
		expect(vi.mocked(toast.error).mock.lastCall).toStrictEqual([
			"Kunne ikke registrere oppmøtet. Prøv igjen, eller registrer det manuelt.",
			{ description: "Kontakt webansvarlig hvis feilen vedvarer. Feilen er logget." },
		]);
	});
});
