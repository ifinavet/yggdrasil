// @vitest-environment jsdom
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GiftCardDraw } from "./gift-card-draw";

vi.mock("convex/react", () => ({ useMutation: vi.fn(), useQuery: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const writeText = vi.fn();
const drawWinner = vi.fn();
const candidates = [
	{ userId: "u1", name: "Ada Lov", username: "adalov" },
	{ userId: "u2", name: "Bo Berg", username: "boberg" },
	{ userId: "u3", name: "Åse Vik", username: "guest@example.test" },
];

describe("GiftCardDraw", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
		vi.clearAllMocks();
		vi.useFakeTimers();
		vi.setSystemTime("2027-01-04T10:00:00Z");
		drawWinner.mockReset().mockResolvedValue(null);
		vi.mocked(useMutation).mockReturnValue(drawWinner as never);
		writeText.mockReset().mockResolvedValue(undefined);
		vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
		container = document.body.appendChild(document.createElement("div"));
		root = createRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	const click = (name: string) =>
		act(async () =>
			[...document.querySelectorAll("button")]
				.filter(({ textContent }) => textContent?.trim() === name)
				.at(-1)
				?.click(),
		);

	function render(draw: unknown) {
		vi.mocked(useQuery).mockReturnValue(draw as never);
		act(() => root.render(<GiftCardDraw />));
	}

	it("opens on the semester that just ended", () => {
		render(undefined);
		expect(vi.mocked(useQuery).mock.calls[0]?.[1]).toEqual({ semester: "høst", year: 2026 });
		expect(container.textContent).toContain("Henter deltakere");
	});

	it("draws only after a confirmation", async () => {
		render({ candidates, answeredEvents: 1, winner: null });
		expect(container.textContent).toContain("3 personer fra 1 arrangement");
		await click("Trekk vinner");
		expect(document.body.textContent).toContain("Trekke vinner for Høst 2026?");
		await click("Avbryt");
		expect(drawWinner).not.toHaveBeenCalled();
		await click("Trekk vinner");
		await click("Trekk vinner");
		expect(drawWinner).toHaveBeenCalledExactlyOnceWith({ semester: "høst", year: 2026 });
	});

	it("shows a saved winner without another draw", () => {
		const drawnAt = Date.parse("2026-12-28T15:00:00Z");
		render({
			candidates,
			answeredEvents: 2,
			winner: { ...candidates[1], drawnAt, drawnBy: "Kari Hansen" },
		});
		const winner = container.querySelector("output")?.textContent;
		expect(winner).toContain("Bo Berg");
		expect(winner).toContain("Trukket 28. des. 2026 av Kari Hansen");
		expect(container.textContent).not.toContain("Trekk vinner");
	});

	it("reports a refused draw", async () => {
		drawWinner.mockRejectedValue(new ConvexError("Allerede trukket."));
		render({ candidates, answeredEvents: 2, winner: null });
		await click("Trekk vinner");
		await click("Trekk vinner");
		expect(toast.error).toHaveBeenCalledWith("Allerede trukket.");
	});

	it("copies one username per line", async () => {
		render({ candidates, answeredEvents: 2, winner: null });
		await click("Kopier brukernavn");
		expect(writeText).toHaveBeenCalledWith("adalov\nboberg\nguest@example.test");
		expect(toast.success).toHaveBeenCalled();
	});

	it("reports a blocked clipboard", async () => {
		drawWinner.mockReset().mockResolvedValue(null);
		vi.mocked(useMutation).mockReturnValue(drawWinner as never);
		writeText.mockRejectedValue(new Error("denied"));
		render({ candidates, answeredEvents: 2, winner: null });
		await click("Kopier brukernavn");
		expect(toast.error).toHaveBeenCalled();
		expect(toast.success).not.toHaveBeenCalled();
	});

	it("offers no draw without candidates", () => {
		render({ candidates: [], answeredEvents: 0, winner: null });
		expect(container.textContent).toContain("Ingen kan trekkes");
		expect(container.textContent).not.toContain("Trekk vinner");
	});
});
