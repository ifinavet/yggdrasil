// @vitest-environment jsdom
import type { Id } from "@workspace/backend/convex/dataModel";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventPlanningDialog } from "./event-planning-dialog";

vi.mock("convex/react", () => ({ useAction: vi.fn(), useMutation: vi.fn(), useQuery: vi.fn() }));
vi.mock("next/navigation", () => ({
	usePathname: () => "/events/event",
	useRouter: () => ({ replace: vi.fn() }),
	useSearchParams: () => new URLSearchParams("planning=review"),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/products/product-name", () => ({ useEventProducts: () => [] }));
vi.mock("./food/food-item-select", () => ({ FoodItemSelect: () => null }));
vi.mock("@workspace/ui/components/event-planning-form", () => ({
	EventPlanningForm: ({ onSubmit }: { onSubmit: (answers: object) => void }) => (
		<button type="button" onClick={() => onSubmit({})}>
			Lagre og forhåndsvis
		</button>
	),
}));

const EVENT_START = Date.parse("2027-02-10T16:00:00Z");
const planningData = {
	event: { eventStart: EVENT_START, registrationOpens: EVENT_START, foodItem: "food" },
	company: { companyName: "Fjordkode" },
	submission: {
		_id: "submission",
		status: "ready",
		revision: 1,
		baseEvent: "snapshot",
		draft: { title: "Bedpres", teaser: "", description: "", ageRestriction: "none" },
	},
	snapshot: "snapshot",
	initial: {},
	emails: [],
	slackErrors: [],
};

describe("approval of the company's answers", () => {
	const mutate = vi.fn();
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
		vi.clearAllMocks();
		vi.mocked(useMutation).mockReturnValue(mutate as never);
		vi.mocked(useQuery).mockReturnValue(planningData);
		container = document.body.appendChild(document.createElement("div"));
		root = createRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	const click = (name: string) =>
		act(async () =>
			[...document.querySelectorAll("button")]
				.find(({ textContent }) => textContent === name)
				?.click(),
		);

	it.each([
		{
			name: "refusal from the server",
			approve: async () => ({ ok: false, error: "Publiseringen feilet. Utkastet er bevart." }),
			message: "Publiseringen feilet. Utkastet er bevart.",
		},
		{
			name: "known error",
			approve: async () => {
				throw new ConvexError("Arrangementet er endret.");
			},
			message: "Arrangementet er endret.",
		},
		{
			name: "unknown error",
			approve: async () => {
				throw new Error("Server Error");
			},
			message: "Handlingen feilet. Prøv igjen.",
		},
	])("$name", async ({ approve, message }) => {
		act(() => root.render(<EventPlanningDialog eventId={"event" as Id<"events">} />));
		mutate.mockResolvedValueOnce(null);
		await click("Lagre og forhåndsvis");
		mutate.mockImplementationOnce(approve);
		await click("Godkjenn og publiser");

		expect(toast.error).toHaveBeenCalledExactlyOnceWith(message);
		expect(toast.success).not.toHaveBeenCalled();
	});
});
