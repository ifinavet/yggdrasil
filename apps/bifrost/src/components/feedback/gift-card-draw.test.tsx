// @vitest-environment jsdom
import { useQuery } from "convex/react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GiftCardDraw } from "./gift-card-draw";

vi.mock("convex/react", () => ({ useQuery: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const writeText = vi.fn();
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
		vi.restoreAllMocks();
	});

	const click = (name: string) =>
		act(async () =>
			[...container.querySelectorAll("button")]
				.find(({ textContent }) => textContent?.trim() === name)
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

	it("draws the candidate at the random index", async () => {
		render({ candidates, answeredEvents: 1 });
		expect(container.textContent).toContain("3 personer fra 1 arrangement");
		const random = vi.spyOn(crypto, "getRandomValues");
		for (const [value, name] of [
			[4, "Bo Berg"],
			[2, "Åse Vik"],
		] as const) {
			random.mockImplementationOnce((values) => {
				(values as unknown as Uint32Array)[0] = value;
				return values;
			});
			await click(value === 4 ? "Trekk vinner" : "Trekk på nytt");
			expect(container.querySelector("output")?.textContent).toContain(name);
		}
	});

	it("copies one username per line", async () => {
		render({ candidates, answeredEvents: 2 });
		await click("Kopier brukernavn");
		expect(writeText).toHaveBeenCalledWith("adalov\nboberg\nguest@example.test");
		expect(toast.success).toHaveBeenCalled();
	});

	it("reports a blocked clipboard", async () => {
		writeText.mockRejectedValue(new Error("denied"));
		render({ candidates, answeredEvents: 2 });
		await click("Kopier brukernavn");
		expect(toast.error).toHaveBeenCalled();
		expect(toast.success).not.toHaveBeenCalled();
	});

	it("offers no draw without candidates", () => {
		render({ candidates: [], answeredEvents: 0 });
		expect(container.textContent).toContain("Ingen kan trekkes");
		expect(container.textContent).not.toContain("Trekk vinner");
	});
});
