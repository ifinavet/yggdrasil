import type { Id } from "@workspace/backend/convex/dataModel";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { Registration } from "@/components/events/registrations/columns";
import { Registrations } from "./registrations";

const { capture, createColumns } = vi.hoisted(() => ({
	capture: vi.fn(),
	createColumns: vi.fn((_onDelete: (registration: Partial<Registration>) => Promise<void>) => []),
}));

const NOTE = "Alvorlig nøtteallergi";
const eventId = "event1" as Id<"events">;
const registrationId = "registration1" as Id<"registrations">;

vi.mock("posthog-js/react", () => ({
	usePostHog: () => ({ capture, captureException: vi.fn() }),
}));
vi.mock("convex/react", () => ({
	useMutation: () => vi.fn(),
	usePreloadedQuery: () => ({ registered: [], waitlist: [] }),
}));
vi.mock("@workspace/ui/hooks/use-undoable-delete", () => ({
	useUndoableDelete: () => async () => ({
		deletionId: "deletion1",
		undoUntil: 0,
		registrationId,
		eventId,
		status: "waitlist",
		note: NOTE,
		deletedRegistration: { _id: registrationId, note: NOTE },
	}),
}));
vi.mock("@/components/events/registrations/columns", () => ({ createColumns }));
vi.mock("@/components/common/tables/table", () => ({ DataTable: () => null }));
vi.mock("@/components/events/guide", () => ({ EventGuideHint: () => null }));
vi.mock("@/components/events/registration-scanner/qr-scanner-dialog", () => ({
	default: () => null,
}));

it("sends only ids and status to PostHog when a registration is deleted", async () => {
	renderToStaticMarkup(<Registrations preloadedRegistrations={{} as never} />);
	await createColumns.mock.lastCall?.[0]({ registrationId, userName: "Ada Lov" });

	expect(capture.mock.calls).toStrictEqual([
		["bifrost-registration_deleted", { eventId, registrationId, status: "waitlist" }],
	]);
});
