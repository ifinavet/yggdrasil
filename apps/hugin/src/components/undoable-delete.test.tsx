import type { Id } from "@workspace/backend/convex/dataModel";
import { UNDO_WINDOW_MS } from "@workspace/shared/constants";
import { Toaster } from "@workspace/ui/components/sonner";
import { useUndoableDelete } from "@workspace/ui/hooks/use-undoable-delete";
import { ConvexError } from "convex/values";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const undo = vi.hoisted(() =>
	vi.fn(async (_args: { deletionId: string }): Promise<unknown> => null),
);
vi.mock("convex/react", () => ({ useMutation: () => undo }));

const receipt = (clockOffset = 0) => ({
	deletionId: "d1" as Id<"deletions">,
	undoUntil: Date.now() + UNDO_WINDOW_MS + clockOffset,
});
const remove = vi.fn(async (): Promise<ReturnType<typeof receipt> | null> => receipt());

const after = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function DeletePage() {
	const undoableDelete = useUndoableDelete();
	return (
		<button type="button" onClick={() => void undoableDelete("Annonsen er slettet", remove)}>
			Slett
		</button>
	);
}

function App({ page }: Readonly<{ page: "delete" | "list" }>) {
	return (
		<>
			{page === "delete" && <DeletePage />}
			<Toaster position="top-center" />
		</>
	);
}

describe("undoable delete", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
		window.matchMedia ??= vi.fn(
			() => ({ matches: false, addEventListener() {}, removeEventListener() {} }) as never,
		);
		vi.useFakeTimers();
		undo.mockReset().mockResolvedValue(null);
		remove.mockReset().mockImplementation(async () => receipt());
		container = document.body.appendChild(document.createElement("div"));
		root = createRoot(container);
		act(() => root.render(<App page="delete" />));
	});

	afterEach(async () => {
		toast.dismiss();
		await wait(1000);
		act(() => root.unmount());
		container.remove();
		vi.useRealTimers();
	});

	async function wait(ms: number) {
		for (let passed = 0; passed < ms; passed += 50) {
			await act(() => vi.advanceTimersByTimeAsync(50));
		}
	}

	const button = (name: string) =>
		[...container.querySelectorAll("button")].find((element) => element.textContent === name);
	const toastList = () =>
		container.querySelector('[data-x-position="right"][data-y-position="bottom"]');

	async function click(name: string) {
		await act(async () => button(name)?.click());
		await wait(50);
	}

	it("says what was deleted in the bottom right corner, with a countdown", async () => {
		await click("Slett");

		expect(toastList()?.querySelector('[role="status"]')?.textContent).toBe("Annonsen er slettet");
		expect(toastList()?.textContent).toContain("10");
		await wait(3000);
		expect(toastList()?.textContent).toContain("7");
	});

	it("keeps the ticking countdown out of what a screen reader announces", async () => {
		await click("Slett");

		const status = container.querySelector('[role="status"]');
		expect(status?.textContent).not.toMatch(/\d/);
		const seconds = [...container.querySelectorAll("span")].find(
			(element) => element.textContent === "10" && element.children.length === 0,
		);
		expect(seconds?.closest("[aria-hidden]")).not.toBeNull();
	});

	it("undoes the deletion and says so", async () => {
		await click("Slett");
		await click("Angre");
		await wait(1000);

		expect(undo).toHaveBeenCalledExactlyOnceWith({ deletionId: "d1" });
		expect(toastList()?.textContent).toContain("Gjenopprettet");
		expect(button("Angre")).toBeUndefined();
	});

	it("survives leaving the page the deletion was made from", async () => {
		await click("Slett");
		act(() => root.render(<App page="list" />));
		await click("Angre");

		expect(undo).toHaveBeenCalledExactlyOnceWith({ deletionId: "d1" });
	});

	it("shows why the server refused to undo", async () => {
		undo.mockRejectedValue(new ConvexError("Det er for sent å angre."));
		await click("Slett");
		await click("Angre");

		expect(toastList()?.textContent).toContain("Det er for sent å angre.");
		expect(container.textContent).not.toContain("Gjenopprettet");
	});

	it("goes away when the time is up", async () => {
		await click("Slett");
		await wait(9000);
		expect(button("Angre")).toBeDefined();
		await wait(2000);

		expect(button("Angre")).toBeUndefined();
		expect(undo).not.toHaveBeenCalled();
	});

	it("waits for an undo that was clicked just before the time ran out", async () => {
		let finish = (_value: unknown) => {};
		undo.mockReturnValue(new Promise((resolve) => (finish = resolve)));
		await click("Slett");
		await wait(9500);
		await click("Angre");
		await wait(2000);
		expect(button("Angre")?.disabled).toBe(true);

		await act(async () => finish(null));
		await wait(50);
		expect(toastList()?.textContent).toContain("Gjenopprettet");
	});

	it("counts from when the server deleted, not from a slow answer", async () => {
		remove.mockImplementation(async () => {
			const deleted = receipt();
			await after(4000);
			return deleted;
		});
		await click("Slett");
		await wait(4000);

		expect(toastList()?.textContent).toContain("6");
	});

	it("can still be undone when a slow request is answered after ten seconds", async () => {
		remove.mockImplementation(async () => {
			await after(8000);
			const deleted = receipt();
			await after(3000);
			return deleted;
		});
		await click("Slett");
		await wait(11_000);

		expect(toastList()?.textContent).toContain("7");
		await click("Angre");
		expect(undo).toHaveBeenCalledExactlyOnceWith({ deletionId: "d1" });
	});

	it.each([
		{ clock: "ahead of", offset: -3_600_000, left: "6" },
		{ clock: "behind", offset: 3_600_000, left: "10" },
	])("keeps a sensible deadline when the browser clock is $clock the server", async (skew) => {
		remove.mockImplementation(async () => {
			const deleted = receipt(skew.offset);
			await after(4000);
			return deleted;
		});
		await click("Slett");
		await wait(4000);

		expect(toastList()?.textContent).toContain(skew.left);
	});

	it("offers nothing when there was nothing to delete", async () => {
		remove.mockResolvedValue(null);
		await click("Slett");

		expect(button("Angre")).toBeUndefined();
	});
});
