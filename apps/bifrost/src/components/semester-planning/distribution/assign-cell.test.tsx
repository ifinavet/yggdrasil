import type { Doc } from "@workspace/backend/convex/dataModel";
import { ConvexError } from "convex/values";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AssignCell } from "./assign-cell";

const { assignDate, buttons } = vi.hoisted(() => ({
	assignDate: vi.fn(),
	buttons: new Map<string, () => void>(),
}));

vi.mock("convex/react", () => ({ useMutation: () => assignDate }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/products/product-name", () => ({ useEventProducts: () => [] }));
vi.mock("@workspace/ui/components/popover", () => {
	const Slot = ({ children }: { children: ReactNode }) => children;
	return { Popover: Slot, PopoverTrigger: Slot, PopoverContent: Slot };
});
vi.mock("@workspace/ui/components/button", () => ({
	Button: ({ children, onClick }: ButtonHTMLAttributes<HTMLButtonElement>) => {
		buttons.set(String(children), onClick as unknown as () => void);
		return children;
	},
}));

const DATE = "2027-02-09";

const application = {
	_id: "application",
	status: "applied",
	registry: { name: "Solvik AS" },
	availableDates: [DATE],
	minStudents: 30,
	maxStudents: 40,
} as unknown as Doc<"companyApplications">;

async function submit(kind: "got" | "can") {
	const onOpenChange = vi.fn();
	renderToStaticMarkup(
		<AssignCell
			application={application}
			date={DATE}
			kind={kind}
			open
			onOpenChange={onOpenChange}
			drag={null}
			onDragChange={vi.fn()}
		/>,
	);
	buttons.get(kind === "got" ? "Fjern" : "Velg")?.();
	await new Promise((resolve) => setImmediate(resolve));
	return onOpenChange;
}

describe("AssignCell", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		buttons.clear();
	});

	it.each([
		["can", false, DATE, "success", "Solvik AS har fått tir 9. feb."],
		[
			"can",
			true,
			DATE,
			"warning",
			"Solvik AS har ikke krysset av tir 9. feb. Datoen er valgt likevel.",
		],
		["got", false, null, "success", "Datoen er fjernet."],
	] as const)(
		"saves a %s cell (outside the ticked dates: %s) and closes",
		async (kind, outsideAvailable, date, level, message) => {
			assignDate.mockResolvedValue({ outsideAvailable });

			const onOpenChange = await submit(kind);

			expect(assignDate).toHaveBeenCalledExactlyOnceWith({ applicationId: "application", date });
			expect(toast[level]).toHaveBeenCalledExactlyOnceWith(message);
			expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
		},
	);

	it.each([
		[new ConvexError("Datoen er tatt."), "Datoen er tatt."],
		[new Error("network"), "Kunne ikke endre datoen. Prøv igjen."],
	])("stays open and shows why when saving fails with %s", async (error, message) => {
		assignDate.mockRejectedValue(error);

		const onOpenChange = await submit("can");

		expect(toast.error).toHaveBeenCalledExactlyOnceWith(message);
		expect(onOpenChange).not.toHaveBeenCalled();
	});
});
