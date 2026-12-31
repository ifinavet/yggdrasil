// @vitest-environment jsdom
import type { Doc } from "@workspace/backend/convex/dataModel";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { PublishedEvent } from "@/utils/published-event";
import EditRegistration from "./edit-registration";

vi.mock("convex/react", () => ({ useMutation: () => vi.fn() }));
vi.mock("posthog-js/react", () => ({ usePostHog: () => ({ capture: vi.fn() }) }));

it.each([true, false])(
	"shows the unregister button only while it works (%s)",
	async (canUnregister) => {
		Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
		Element.prototype.scrollIntoView = vi.fn();
		const container = document.body.appendChild(document.createElement("div"));
		const root = createRoot(container);
		await act(async () =>
			root.render(
				<EditRegistration
					registration={{ _id: "registration", note: "" } as Doc<"registrations">}
					canUnregister={canUnregister}
					disabled={false}
					event={{ _id: "event", title: "Kodekveld", eventStart: 0 } as PublishedEvent}
				/>,
			),
		);
		await act(async () => container.querySelector("button")?.click());

		const html = container.innerHTML;
		expect(html.includes("Meld meg av")).toBe(canUnregister);
		expect(html).toContain("Lagre endringer");

		act(() => root.unmount());
		container.remove();
	},
);
