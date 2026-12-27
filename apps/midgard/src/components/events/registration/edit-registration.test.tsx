import type { Doc } from "@workspace/backend/convex/dataModel";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { PublishedEvent } from "@/utils/published-event";
import EditRegistration from "./edit-registration";

const { passThrough } = vi.hoisted(() => ({
	passThrough: ({ children }: { children?: ReactNode }) => children,
}));

vi.mock("convex/react", () => ({ useMutation: () => vi.fn() }));
vi.mock("posthog-js/react", () => ({ usePostHog: () => ({ capture: vi.fn() }) }));
vi.mock("@workspace/ui/components/dialog", () => ({
	Dialog: passThrough,
	DialogContent: passThrough,
	DialogFooter: passThrough,
	DialogHeader: passThrough,
	DialogTitle: passThrough,
	DialogTrigger: passThrough,
}));

it.each([true, false])("shows the unregister button only while it works (%s)", (canUnregister) => {
	const html = renderToStaticMarkup(
		<EditRegistration
			registration={{ _id: "registration", note: "" } as Doc<"registrations">}
			canUnregister={canUnregister}
			disabled={false}
			event={{ _id: "event", title: "Kodekveld", eventStart: 0 } as PublishedEvent}
		/>,
	);

	expect(html.includes("Meld meg av")).toBe(canUnregister);
	expect(html).toContain("Lagre endringer");
});
