// @vitest-environment jsdom
import { getFunctionName } from "convex/server";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Answer } from "./answer";
import type { ProposalId } from "./proposal-card";

const { mutate, data } = vi.hoisted(() => ({
	mutate: vi.fn(),
	data: { proposal: null as object | null },
}));
vi.mock("convex/react", () => ({
	useMutation: (reference: never) => (args: object) =>
		mutate(getFunctionName(reference).split(":")[1], args),
	useQuery: () => data.proposal,
}));

const proposalId = "p1" as ProposalId;
const card = {
	title: "Flytt styremøte",
	changes: [{ label: "Rom", from: "Awk", to: "Smalltalk" }],
	path: "/meetings/m1",
};

let page: HTMLDivElement;
let root: Root;

const findButton = (name: string) =>
	[...page.querySelectorAll("button")].find(({ textContent }) => textContent === name);
const clickButton = (name: string) => act(async () => findButton(name)?.click());

async function renderCard(proposal: object | null) {
	data.proposal = proposal;
	await act(async () =>
		root.render(
			<Answer answer={{ text: "Jeg foreslår dette.", sources: [], proposals: [proposalId] }} />,
		),
	);
}

beforeEach(() => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	mutate.mockReset().mockResolvedValue(null);
	page = document.body.appendChild(document.createElement("div"));
	root = createRoot(page);
});
afterEach(async () => {
	await act(async () => root.unmount());
	page.remove();
	vi.unstubAllGlobals();
});

describe("a suggested change", () => {
	it("shows what changes, and saves only when it is confirmed", async () => {
		await renderCard({ card, status: "open" });
		expect(page.querySelector("del")?.textContent).toBe("Awk");
		expect(page.querySelector("ins")?.textContent).toBe("Smalltalk");
		expect(mutate).not.toHaveBeenCalled();

		await clickButton("Bekreft");
		expect(mutate.mock.calls).toEqual([["confirm", { proposalId }]]);
	});

	it("can be cancelled", async () => {
		await renderCard({ card, status: "open" });
		await clickButton("Avbryt");
		expect(mutate.mock.calls).toEqual([["cancel", { proposalId }]]);
		await renderCard({ card, status: "cancelled" });
		expect(page.textContent).toContain("Avbrutt");
		expect(findButton("Bekreft")).toBeUndefined();
	});

	it("links to the result when it is saved", async () => {
		await renderCard({ card, status: "done" });
		expect(findButton("Bekreft")).toBeUndefined();
		expect(page.querySelector("a")?.getAttribute("href")).toBe(card.path);
	});

	it("says what went wrong, and can be tried again", async () => {
		await renderCard({ card, status: "open" });
		mutate.mockRejectedValueOnce(new Error("offline"));
		await clickButton("Bekreft");
		expect(page.querySelector("[role=alert]")?.textContent).toBe("Noe gikk galt. Prøv igjen.");
		await clickButton("Bekreft");
		expect(page.querySelector("[role=alert]")).toBeNull();
	});

	it("asks for a new look when it is isOutdated, and shows nothing when it is erased", async () => {
		await renderCard({ card, status: "open", isOutdated: true });
		expect(page.textContent).toContain("Se over på nytt");
		await renderCard(null);
		expect(page.querySelector("section")).toBeNull();
	});
});
