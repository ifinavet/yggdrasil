import type { Id } from "@workspace/backend/convex/dataModel";
import { DAY_MS } from "@workspace/shared/time";
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import Register from "@/app/events/[slug]/registration/[slug1]/register";
import Unregister from "./unregister";

const { capture, captureException, clickHandlers, unregister } = vi.hoisted(() => ({
	capture: vi.fn(),
	captureException: vi.fn(),
	unregister: vi.fn(),
	clickHandlers: new Map<string, () => void>(),
}));

const NOTE = "Alvorlig nøtteallergi";
const eventId = "event1" as Id<"events">;
const registrationId = "registration1" as Id<"registrations">;

vi.mock("posthog-js/react", () => ({
	usePostHog: () => ({ capture, captureException }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("convex/react", () => ({ useMutation: () => vi.fn() }));
vi.mock("@workspace/ui/hooks/use-undoable-delete", () => ({
	useUndoableDelete: () => unregister,
}));

const removed = {
	deletionId: "deletion1",
	undoUntil: 0,
	registrationId,
	eventId,
	status: "registered",
	note: NOTE,
	deletedRegistration: { _id: registrationId, note: NOTE },
	event: { _id: eventId, title: "Bedriftspresentasjon" },
	person: { email: "student@example.com" },
};

type ButtonProps = Readonly<{ children?: ReactNode; onClick?: () => void }>;

vi.mock("@workspace/ui/components/button", () => ({
	Button: ({ children, onClick }: ButtonProps) => {
		if (onClick) clickHandlers.set(String(children), onClick);
		return children;
	},
}));
vi.mock("@workspace/ui/components/confirm-button", () => ({
	ConfirmButton: ({
		confirmLabel,
		onConfirm,
	}: Readonly<{ confirmLabel: string; onConfirm: () => void }>) => {
		clickHandlers.set(confirmLabel, onConfirm);
		return null;
	},
}));

beforeEach(() => {
	vi.clearAllMocks();
	unregister.mockResolvedValue(removed);
	clickHandlers.clear();
});

it.each<{ type: string; button: string; page: ReactElement }>([
	{
		type: "Regular unregistration",
		button: "Meld meg av",
		page: <Unregister eventId={eventId} registrationId={registrationId} />,
	},
	{
		type: "Waitlist unregistration",
		button: "Avregistrer deg",
		page: (
			<Register
				eventId={eventId}
				registrationId={registrationId}
				eventStart={Date.now() + DAY_MS}
			/>
		),
	},
])("sends only ids and status to PostHog for: $type", async ({ type, button, page }) => {
	renderToStaticMarkup(page);
	clickHandlers.get(button)?.();
	await vi.waitFor(() => expect(capture).toHaveBeenCalledOnce());

	expect(capture.mock.lastCall).toStrictEqual([
		"midgard-student_unregister",
		{ unregistration_type: type, eventId, registrationId, status: "registered" },
	]);
});

it("sends the thrown error to PostHog when unregistering fails", async () => {
	const unregisterError = new Error("Server Error");
	unregister.mockRejectedValue(unregisterError);
	renderToStaticMarkup(<Unregister eventId={eventId} registrationId={registrationId} />);
	clickHandlers.get("Meld meg av")?.();
	await vi.waitFor(() => expect(captureException).toHaveBeenCalledOnce());

	const [error, properties] = captureException.mock.lastCall ?? [];
	expect(error).toBe(unregisterError);
	expect(properties).toStrictEqual({
		site: "midgard",
		error_name: "midgard-student_unregister_error",
		eventId,
		registrationId,
	});
});
