// @vitest-environment jsdom
import type { IScannerError, IScannerProps } from "@yudiel/react-qr-scanner";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import QRScanner from "./qr-scanner";

const { scanner } = vi.hoisted(() => ({ scanner: vi.fn((_props: IScannerProps) => null) }));

vi.mock("@yudiel/react-qr-scanner", () => ({ Scanner: scanner }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

let root: Root;

const findButton = () => document.querySelector("button");
const isPaused = () => scanner.mock.lastCall?.[0].paused;

beforeEach(async () => {
	Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
	vi.clearAllMocks();
	root = createRoot(document.body.appendChild(document.createElement("div")));
	await act(async () => root.render(<QRScanner onDecodedAction={vi.fn()} />));
});

afterEach(() => {
	act(() => root.unmount());
	document.body.replaceChildren();
});

describe("QRScanner", () => {
	it("turns the camera off and on", async () => {
		expect([findButton()?.textContent, isPaused()]).toEqual(["Slå av kameraet", false]);
		await act(async () => findButton()?.click());
		expect([findButton()?.textContent, isPaused()]).toEqual(["Slå på kameraet", true]);
		await act(async () => findButton()?.click());
		expect([findButton()?.textContent, isPaused()]).toEqual(["Slå av kameraet", false]);
	});

	it("offers to turn the camera on again after an error", async () => {
		const error = { kind: "permission-denied" } as IScannerError;
		await act(async () => scanner.mock.lastCall?.[0].onError?.(error));

		expect(toast.error).toHaveBeenCalledWith(
			"Kameraet mangler tillatelse. Gi tilgang og prøv igjen.",
		);
		expect([findButton()?.textContent, isPaused()]).toEqual(["Slå på kameraet", true]);
	});
});
