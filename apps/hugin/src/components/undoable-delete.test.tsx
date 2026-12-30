import type { Id } from "@workspace/backend/convex/dataModel";
import { UNDO_WINDOW_MS } from "@workspace/shared/constants";
import { Toaster } from "@workspace/ui/components/sonner";
import { useUndoableDelete } from "@workspace/ui/hooks/use-undoable-delete";
import { ConvexError } from "convex/values";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { undo, timeLeftToUndo } = vi.hoisted(() => ({
	undo: vi.fn(async (_args: { deletionId: string }): Promise<unknown> => null),
	timeLeftToUndo: vi.fn(async (_args: { deletionId: string }) => 0),
}));
vi.mock("convex/react", async () => {
	const { getFunctionName } = await import("convex/server");
	return {
		useMutation: (reference: Parameters<typeof getFunctionName>[0]) =>
			getFunctionName(reference) === "deletions/mutations:undo" ? undo : timeLeftToUndo,
	};
});

const server = { clockOffset: 0, undoUntil: 0 };
const getServerTime = () => Date.now() + server.clockOffset;
const createReceipt = () => {
	server.undoUntil = getServerTime() + UNDO_WINDOW_MS;
	return { deletionId: "d1" as Id<"deletions">, undoUntil: server.undoUntil };
};
const remove = vi.fn(async (): Promise<ReturnType<typeof createReceipt> | null> => createReceipt());

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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
		server.clockOffset = 0;
		undo.mockReset().mockImplementation(async () => {
			if (getServerTime() >= server.undoUntil) throw new ConvexError("Det er for sent å angre.");
			return null;
		});
		timeLeftToUndo.mockReset().mockImplementation(async () => server.undoUntil - getServerTime());
		remove.mockReset().mockImplementation(async () => createReceipt());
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

	const findButton = (name: string) =>
		[...container.querySelectorAll("button")].find((element) => element.textContent === name);
	const findToastList = () =>
		container.querySelector('[data-x-position="right"][data-y-position="bottom"]');

	async function click(name: string) {
		await act(async () => findButton(name)?.click());
		await wait(50);
	}

	it("says what was deleted in the bottom right corner, with a countdown", async () => {
		await click("Slett");

		expect(findToastList()?.querySelector('[role="status"]')?.textContent).toBe(
			"Annonsen er slettet",
		);
		expect(findToastList()?.textContent).toContain("10");
		await wait(3000);
		expect(findToastList()?.textContent).toContain("7");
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
		expect(findToastList()?.textContent).toContain("Gjenopprettet");
		expect(findButton("Angre")).toBeUndefined();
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

		expect(findToastList()?.textContent).toContain("Det er for sent å angre.");
		expect(container.textContent).not.toContain("Gjenopprettet");
	});

	it("goes away when the time is up", async () => {
		await click("Slett");
		await wait(9000);
		expect(findButton("Angre")).toBeDefined();
		await wait(2000);

		expect(findButton("Angre")).toBeUndefined();
		expect(undo).not.toHaveBeenCalled();
	});

	it("waits for an undo that was clicked just before the time ran out", async () => {
		let finish = (_value: unknown) => {};
		undo.mockReturnValue(new Promise((resolve) => (finish = resolve)));
		await click("Slett");
		await wait(9500);
		await click("Angre");
		await wait(2000);
		expect(findButton("Angre")?.disabled).toBe(true);

		await act(async () => finish(null));
		await wait(50);
		expect(findToastList()?.textContent).toContain("Gjenopprettet");
	});

	it("counts from when the server deleted, not from a slow answer", async () => {
		remove.mockImplementation(async () => {
			const deleted = createReceipt();
			await sleep(4000);
			return deleted;
		});
		await click("Slett");
		await wait(4000);

		expect(findToastList()?.textContent).toContain("6");
	});

	describe.each([
		{ clock: "in step with", clockOffset: 0 },
		{ clock: "five seconds ahead of", clockOffset: -5000 },
		{ clock: "two minutes behind", clockOffset: 120_000 },
	])("when the browser clock is $clock the server", ({ clockOffset }) => {
		beforeEach(async () => {
			server.clockOffset = clockOffset;
			remove.mockImplementation(async () => {
				await sleep(9000);
				const deleted = createReceipt();
				await sleep(3000);
				return deleted;
			});
			await click("Slett");
			await wait(12_000);
		});

		it("offers the seconds the server has left after a slow answer", async () => {
			expect(findToastList()?.textContent).toContain("7");
			await wait(6000);
			await click("Angre");
			expect(findToastList()?.textContent).toContain("Gjenopprettet");
		});

		it("closes when the server's time is up", async () => {
			await wait(7500);
			expect(findButton("Angre")).toBeUndefined();
		});

		it("says it was too late when the attempt reaches the server after the deadline", async () => {
			const answer = undo.getMockImplementation();
			undo.mockImplementation(async (args) => {
				await sleep(2000);
				return await answer?.(args);
			});
			await wait(6000);
			await click("Angre");
			await wait(2000);

			expect(findToastList()?.textContent).toContain("Det er for sent å angre.");
			expect(container.textContent).not.toContain("Gjenopprettet");
		});
	});

	describe("slow time left lookup", () => {
		beforeEach(async () => {
			remove.mockImplementation(async () => {
				await sleep(9000);
				const deleted = createReceipt();
				await sleep(3000);
				return deleted;
			});
			timeLeftToUndo.mockImplementation(async () => {
				await sleep(2000);
				const timeLeft = server.undoUntil - getServerTime();
				await sleep(1000);
				return timeLeft;
			});
			await click("Slett");
			await wait(17_950);
		});

		it("open before server deadline", async () => {
			await click("Angre");
			expect(findToastList()?.textContent).toContain("Gjenopprettet");
		});

		it("refused at server deadline", async () => {
			await wait(1000);
			await click("Angre");
			expect(findToastList()?.textContent).toContain("Det er for sent å angre.");
			expect(container.textContent).not.toContain("Gjenopprettet");
		});
	});

	it("offers undo while the time left is being looked up", async () => {
		timeLeftToUndo.mockReturnValue(new Promise(() => undefined));
		remove.mockImplementation(async () => {
			const deleted = createReceipt();
			await sleep(4000);
			return deleted;
		});
		await click("Slett");
		await wait(4000);
		await click("Angre");

		expect(findToastList()?.textContent).toContain("Gjenopprettet");
	});

	it("does not close before the server when an answer is just under the slow limit", async () => {
		remove.mockImplementation(async () => {
			await sleep(900);
			return createReceipt();
		});
		await click("Slett");
		await wait(10_500);
		await click("Angre");

		expect(findToastList()?.textContent).toContain("Gjenopprettet");
	});

	it("still offers undo when the time left cannot be read", async () => {
		timeLeftToUndo.mockRejectedValue(new Error("offline"));
		remove.mockImplementation(async () => {
			const deleted = createReceipt();
			await sleep(4000);
			return deleted;
		});
		await click("Slett");
		await wait(4000);

		expect(findButton("Angre")).toBeDefined();
	});

	it("does not ask for the time left after a quick answer", async () => {
		await click("Slett");

		expect(timeLeftToUndo).not.toHaveBeenCalled();
	});

	it("offers nothing when there was nothing to delete", async () => {
		remove.mockResolvedValue(null);
		await click("Slett");

		expect(findButton("Angre")).toBeUndefined();
	});
});
