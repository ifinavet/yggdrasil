// @vitest-environment jsdom
import type { Id } from "@workspace/backend/convex/dataModel";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import StudentPoints from "./student-points";

const { deletePoint, getPoints } = vi.hoisted(() => ({
	deletePoint: vi.fn(),
	getPoints: vi.fn(),
}));

vi.mock("convex/react", () => ({ useMutation: () => deletePoint, useQuery: getPoints }));
vi.mock("posthog-js/react", () => {
	const posthog = { capture: vi.fn() };
	return { usePostHog: () => posthog };
});
vi.mock("@workspace/ui/hooks/use-undoable-delete", () => {
	const runDelete = async (_message: string, remove: () => Promise<unknown>) => remove();
	return { useUndoableDelete: () => runDelete };
});

const buildPoint = (id: string) => ({ _id: id, severity: 1, reason: id, _creationTime: 0 });
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
	Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			unobserve() {}
			disconnect() {}
		},
	);
	deletePoint.mockReset().mockResolvedValue({ deletionId: "deletion" });
	container = document.body.appendChild(document.createElement("div"));
	root = createRoot(container);
});

afterEach(() => {
	act(() => root.unmount());
	container.remove();
	vi.unstubAllGlobals();
});

const render = (...ids: string[]) => {
	getPoints.mockReturnValue(ids.map(buildPoint));
	return act(async () => root.render(<StudentPoints student_id={"student" as Id<"students">} />));
};
const openLast = () =>
	act(async () =>
		[...document.querySelectorAll<HTMLElement>('[aria-label="Slett prikken"]')].at(-1)?.click(),
	);
const confirm = () =>
	act(async () =>
		[...document.querySelectorAll("button")]
			.find(({ textContent }) => textContent === "Slett")
			?.click(),
	);

describe("StudentPoints", () => {
	it("live update: keeps the confirmation on its own row", async () => {
		await render("first", "second");
		await openLast();
		await render("new", "first", "second");
		await confirm();
		expect(deletePoint).toHaveBeenCalledExactlyOnceWith({ id: "second" });
	});

	it("row removed elsewhere: closes the confirmation", async () => {
		await render("first", "second");
		await openLast();
		await render("first");
		expect(document.querySelector('[role="alertdialog"]')).toBeNull();
	});
});
