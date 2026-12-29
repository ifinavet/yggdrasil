// @vitest-environment jsdom
import { useMutation, usePaginatedQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeletedCompanies } from "./deleted-companies";

vi.mock("convex/react", () => ({ useMutation: vi.fn(), usePaginatedQuery: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));

const restore = vi.fn(async (_args: { deletionId: string }): Promise<unknown> => null);
const loadMore = vi.fn();

const companies = [
	{
		deletionId: "d2",
		name: "Nordlys AS",
		orgNumber: 987654321,
		deletedAt: new Date("2026-12-18T13:05:00Z").getTime(),
		deletedBy: "Kari Hansen",
	},
	{
		deletionId: "d1",
		name: "Solvik AS",
		orgNumber: 912345678,
		deletedAt: new Date("2026-08-03T07:30:00Z").getTime(),
		deletedBy: "Ola Nordmann",
	},
];

describe("DeletedCompanies", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
		vi.clearAllMocks();
		restore.mockReset().mockResolvedValue(null);
		vi.mocked(useMutation).mockReturnValue(restore as never);
		container = document.body.appendChild(document.createElement("div"));
		root = createRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	const findButton = (name: string) =>
		[...document.querySelectorAll("button")].find(
			(element) => (element.ariaLabel ?? element.textContent?.trim()) === name,
		);
	const click = (name: string) => act(async () => findButton(name)?.click());
	const findDialogText = () => document.querySelector('[role="dialog"]')?.textContent;

	async function open(status: string, results: typeof companies = []) {
		vi.mocked(usePaginatedQuery).mockReturnValue({ results, status, loadMore } as never);
		act(() => root.render(<DeletedCompanies />));
		await click("Slettede bedrifter");
	}

	it("asks for nothing until the list is opened", () => {
		act(() => root.render(<DeletedCompanies />));

		expect(usePaginatedQuery).not.toHaveBeenCalled();
		expect(findDialogText()).toBeUndefined();
	});

	it("says that it is loading", async () => {
		await open("LoadingFirstPage");

		expect(document.querySelector("output")?.textContent).toBe("Laster slettede bedrifter");
		expect(findDialogText()).not.toContain("Ingen slettede bedrifter");
	});

	it("says so when no company is deleted", async () => {
		await open("Exhausted");

		expect(findDialogText()).toContain("Ingen slettede bedrifter.");
		expect(findButton("Vis flere")).toBeUndefined();
	});

	it("shows each company with its number, when it was deleted and by whom", async () => {
		await open("Exhausted", companies);

		const rows = [...document.querySelectorAll("li")].map((row) => row.textContent);
		expect(rows).toHaveLength(2);
		expect(rows[0]).toContain("Nordlys AS");
		expect(rows[0]).toContain("987 654 321");
		expect(rows[0]).toContain("Slettet 18. des. 2026, 14:05 av Kari Hansen");
		expect(rows[1]).toContain("Slettet 3. aug. 2026, 09:30 av Ola Nordmann");
	});

	it("loads more when there is more", async () => {
		await open("CanLoadMore", companies);
		await click("Vis flere");

		expect(loadMore).toHaveBeenCalledOnce();
	});

	it("restores the chosen company once and says so", async () => {
		let finish = (_value: unknown) => {};
		restore.mockReturnValue(new Promise((resolve) => (finish = resolve)));
		await open("Exhausted", companies);
		await click("Gjenopprett Solvik AS");
		await click("Gjenopprett Solvik AS");

		expect(restore).toHaveBeenCalledExactlyOnceWith({ deletionId: "d1" });
		expect(findButton("Gjenopprett Solvik AS")?.ariaDisabled).toBe("true");
		expect(findButton("Gjenopprett Nordlys AS")?.ariaDisabled).toBe("false");
		expect(toast.success).not.toHaveBeenCalled();

		await act(async () => finish(null));
		expect(toast.success).toHaveBeenCalledExactlyOnceWith("Solvik AS er gjenopprettet");
	});

	it("shows why a company could not be restored, on its own row, and keeps the focus there", async () => {
		const reason = "Solvik Norge AS er allerede registrert med samme organisasjonsnummer.";
		restore.mockRejectedValue(new ConvexError(reason));
		await open("Exhausted", companies);
		findButton("Gjenopprett Solvik AS")?.focus();
		await click("Gjenopprett Solvik AS");

		const alert = document.querySelector('[role="alert"]');
		expect(alert?.textContent).toBe(reason);
		expect(alert?.closest("li")?.textContent).toContain("Solvik AS");
		expect(toast.success).not.toHaveBeenCalled();
		expect(findButton("Gjenopprett Solvik AS")?.ariaDisabled).toBe("false");
		expect(document.activeElement).toBe(findButton("Gjenopprett Solvik AS"));
	});
});
