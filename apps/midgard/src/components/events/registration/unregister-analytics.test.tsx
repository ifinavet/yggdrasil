import type { Id } from "@workspace/backend/convex/dataModel";
import { DAY_MS } from "@workspace/shared/time";
import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import Register from "@/app/events/[slug]/registration/[slug1]/register";
import Unregister from "./unregister";

const { capture, clickHandlers } = vi.hoisted(() => ({
	capture: vi.fn(),
	clickHandlers: new Map<string, () => void>(),
}));

const NOTE = "Alvorlig nøtteallergi";
const eventId = "event1" as Id<"events">;
const registrationId = "registration1" as Id<"registrations">;

vi.mock("posthog-js/react", () => ({
	usePostHog: () => ({ capture, captureException: vi.fn() }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("convex/react", () => ({ useMutation: () => vi.fn() }));
vi.mock("@workspace/ui/hooks/use-undoable-delete", () => ({
	useUndoableDelete: () => async () => ({
		deletionId: "deletion1",
		undoUntil: 0,
		registrationId,
		eventId,
		status: "registered",
		note: NOTE,
		deletedRegistration: { _id: registrationId, note: NOTE },
		event: { _id: eventId, title: "Bedriftspresentasjon" },
		person: { email: "student@example.com" },
	}),
}));

type ButtonProps = Readonly<{ children?: ReactNode; onClick?: () => void }>;

vi.mock("@workspace/ui/components/button", () => ({
	Button: ({ children, onClick }: ButtonProps) => {
		if (onClick) clickHandlers.set(String(children), onClick);
		return children;
	},
}));
vi.mock("@workspace/ui/components/alert-dialog", () => {
	const Children = ({ children }: ButtonProps) => children;
	return {
		AlertDialog: Children,
		AlertDialogAction: ({ children, onClick }: ButtonProps) => {
			if (onClick) clickHandlers.set(String(children), onClick);
			return children;
		},
		AlertDialogCancel: Children,
		AlertDialogContent: Children,
		AlertDialogDescription: Children,
		AlertDialogFooter: Children,
		AlertDialogHeader: Children,
		AlertDialogTitle: Children,
		AlertDialogTrigger: Children,
	};
});

beforeEach(() => {
	capture.mockClear();
	clickHandlers.clear();
});

it.each<{ type: string; button: string; page: ReactElement }>([
	{
		type: "Regular unregistration",
		button: "Jeg er helt sikker, meld meg av.",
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
