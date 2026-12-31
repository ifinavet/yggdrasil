import type { Id } from "@workspace/backend/convex/dataModel";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Registration } from "@/components/events/registrations/columns";
import { Registrations } from "./events/[slug]/registrations/registrations";
import EditPageForm from "./pages/[slug]/edit-page-form";
import EditResourceForm from "./resources/[slug]/edit/edit-resource-form";

type Save = (values: object) => Promise<void>;
type FormProps = Readonly<{ onPrimarySubmitAction: Save }>;
type RegistrationHandlers = [
	(registration: Partial<Registration>) => Promise<void>,
	(id: Id<"registrations">, status: string) => Promise<void>,
];

const { captureException, form, createColumns, saveError } = vi.hoisted(() => ({
	captureException: vi.fn(),
	form: { save: undefined as Save | undefined },
	createColumns: vi.fn((..._handlers: RegistrationHandlers) => []),
	saveError: new Error("Server Error"),
}));

const registrationId = "registration1" as Id<"registrations">;

vi.mock("posthog-js/react", () => ({
	usePostHog: () => ({ capture: vi.fn(), captureException }),
}));
vi.mock("convex/react", () => ({
	useMutation: () => vi.fn().mockRejectedValue(saveError),
	useQuery: () => ({ title: "Reisebrev", content: "Tekst", excerpt: "Kort" }),
	usePreloadedQuery: () => ({ _id: "page1", registered: [], waitlist: [] }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@workspace/auth/convex", () => ({ useConvexAuth: () => ({ isAuthenticated: true }) }));
vi.mock("@workspace/ui/hooks/use-undoable-delete", () => ({
	useUndoableDelete: () => (_message: string, remove: () => Promise<unknown>) => remove(),
}));
vi.mock("@/components/events/registrations/columns", () => ({ createColumns }));
vi.mock("@/components/common/tables/table", () => ({ DataTable: () => null }));
vi.mock("@/components/events/guide", () => ({ EventGuideHint: () => null }));
vi.mock("@/components/events/registration-scanner/qr-scanner-dialog", () => ({
	default: () => null,
}));
vi.mock("@/components/pages/page-form", () => ({
	default: ({ onPrimarySubmitAction }: FormProps) => {
		form.save = onPrimarySubmitAction;
		return null;
	},
}));
vi.mock("@/components/resources/resource-form", () => ({
	default: ({ onPrimarySubmitAction }: FormProps) => {
		form.save = onPrimarySubmitAction;
		return null;
	},
}));

const values = { title: "Reisebrev", content: "Skrevet av Ada Lov", owner: "ada@ifinavet.no" };
const registrations = <Registrations preloadedRegistrations={{} as never} />;

beforeEach(() => {
	vi.clearAllMocks();
	vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("PostHog error reports", () => {
	it.each<{
		name: string;
		page: ReactElement;
		fail: () => unknown;
		details?: object;
	}>([
		{
			name: "bifrost-page_update_error",
			page: <EditPageForm preloadedPage={{} as never} />,
			fail: () => form.save?.(values),
		},
		{
			name: "bifrost-resource_update_error",
			page: <EditResourceForm id={"resource1" as Id<"resources">} />,
			fail: () => form.save?.(values),
		},
		{
			name: "bifrost-registration_delete_error",
			page: registrations,
			fail: () => createColumns.mock.lastCall?.[0]({ registrationId, userName: "Ada Lov" }),
			details: { registrationId },
		},
		{
			name: "bifrost-registration_update_error",
			page: registrations,
			fail: () => createColumns.mock.lastCall?.[1](registrationId, "late"),
			details: { registrationId, newStatus: "late" },
		},
	])("sends the thrown error for $name", async ({ name, page, fail, details }) => {
		renderToStaticMarkup(page);
		await fail();
		await vi.waitFor(() => expect(captureException).toHaveBeenCalledOnce());

		const [error, properties] = captureException.mock.lastCall ?? [];
		expect(error).toBe(saveError);
		expect(properties).toStrictEqual({ site: "bifrost", error_name: name, ...details });
	});
});
