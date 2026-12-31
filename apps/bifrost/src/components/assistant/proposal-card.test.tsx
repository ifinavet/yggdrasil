// @vitest-environment jsdom
import { UNDO_WINDOW_MS } from "@workspace/shared/constants";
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

vi.mock("@paper-design/shaders-react", () => ({
	LiquidMetal: () => null,
	PulsingBorder: () => null,
}));
vi.mock("canvas-confetti", () => ({ default: vi.fn() }));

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

	it.each([
		{ destructiveLabel: undefined, label: "Bekreft", color: "bg-primary" },
		{ destructiveLabel: "Slett", label: "Slett", color: "bg-destructive" },
	])("has a $color button named $label after the cancel button", async (button) => {
		await renderCard({ card, status: "open", destructiveLabel: button.destructiveLabel });
		const buttons = [...page.querySelectorAll("section button")];
		expect(buttons.map(({ textContent }) => textContent)).toEqual(["Avbryt", button.label]);
		expect(buttons[1]?.classList.contains(button.color)).toBe(true);
	});

	it("shows that it is saving, and takes no other answer meanwhile", async () => {
		await renderCard({ card, status: "open", destructiveLabel: "Slett" });
		mutate.mockReturnValueOnce(new Promise(() => undefined));
		await clickButton("Slett");
		expect(findButton("Jobber …")?.disabled).toBe(true);
		expect(findButton("Avbryt")?.disabled).toBe(true);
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

	it("can undo a deletion until the deadline, also after a reload", async () => {
		vi.useFakeTimers();
		const deleted = { card, status: "done", undoDeadline: Date.now() + UNDO_WINDOW_MS };
		await renderCard(deleted);
		expect(page.querySelector("[role=status]")?.textContent).toContain(`${UNDO_WINDOW_MS / 1000}`);
		expect(findButton("Angre")?.querySelector("svg.lucide-undo-2")).not.toBeNull();
		await clickButton("Angre");
		expect(mutate.mock.calls).toEqual([["undo", { proposalId }]]);

		await act(async () => vi.advanceTimersByTime(UNDO_WINDOW_MS));
		expect(findButton("Angre")).toBeUndefined();
		vi.useRealTimers();
	});

	it("offers undo after confirming on a computer with a fast clock", async () => {
		await renderCard({ card, status: "open" });
		await clickButton("Bekreft");
		await renderCard({ card, status: "done", undoDeadline: Date.now() - 60_000 });
		expect(findButton("Angre")).toBeDefined();
	});

	it("offers no undo after the deadline", async () => {
		await renderCard({ card, status: "done", undoDeadline: Date.now() - 1 });
		expect(findButton("Angre")).toBeUndefined();
	});

	it("offers no undo for what was not deleted", async () => {
		await renderCard({ card, status: "open" });
		await clickButton("Bekreft");
		await renderCard({ card, status: "done" });
		expect(findButton("Angre")).toBeUndefined();
	});

	it("asks for a new look when it is isOutdated, and shows nothing when it is erased", async () => {
		await renderCard({ card, status: "open", isOutdated: true });
		expect(page.textContent).toContain("Se over på nytt");
		await renderCard(null);
		expect(page.querySelector("section")).toBeNull();
	});
});

describe("a straffepils", () => {
	const straffepils = { card, isStraffepils: true };
	const sendEvent = (type: string) =>
		act(async () => {
			findButton("Gi straffepils")?.dispatchEvent(
				new MouseEvent(type, { bubbles: true, button: 0, detail: 1 }),
			);
		});
	const passTime = (duration: number) => act(async () => vi.advanceTimersByTime(duration));

	beforeEach(async () => {
		vi.stubGlobal("matchMedia", () => ({ matches: true }));
		await renderCard({ ...straffepils, status: "open" });
		await act(() => vi.waitFor(() => expect(findButton("Gi straffepils")).toBeDefined()));
		await renderCard({ ...straffepils, status: "superseded" });
		vi.useFakeTimers();
		await renderCard({ ...straffepils, status: "open" });
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it("is given once when the button is held long enough", async () => {
		expect(findButton("Bekreft")).toBeUndefined();
		await sendEvent("pointerdown");
		await passTime(1200);
		expect(mutate).not.toHaveBeenCalled();
		await passTime(3000);
		expect(mutate.mock.calls).toEqual([["confirm", { proposalId }]]);
	});

	it("is not given when the button is only tapped", async () => {
		await sendEvent("pointerdown");
		await passTime(800);
		await sendEvent("pointerup");
		await sendEvent("click");
		await passTime(3000);
		expect(mutate).not.toHaveBeenCalled();
	});

	it("can be given with a screen reader", async () => {
		await act(async () => findButton("Gi straffepils")?.click());
		expect(mutate.mock.calls).toEqual([["confirm", { proposalId }]]);
	});

	it("can be undone", async () => {
		await renderCard({ ...straffepils, status: "done" });
		expect(page.textContent).toContain("Straffepils gitt");
		await clickButton("Angre");
		expect(mutate.mock.calls).toEqual([["undo", { proposalId }]]);
	});
});

describe("an email", () => {
	const ownAddress = "kari@ifinavet.no";
	const groupAddress = "web@ifinavet.no";
	const email = {
		draftId: "d1",
		version: 3,
		from: `Kari Moe <${ownAddress}>`,
		replyTo: [ownAddress],
		to: ["kontakt@testbedrift.invented"],
		cc: ["kopi@annet.invented"],
		bcc: ["skjult@annet.invented"],
		subject: "Velkommen",
		text: `Hei!\n\n${"Et langt avsnitt.  ".repeat(200)}\n\nHilsen Kari`,
		senders: [
			{ address: ownAddress, from: `Kari Moe <${ownAddress}>` },
			{ address: groupAddress, from: `Web i Navet <${groupAddress}>` },
		],
	};
	const emailCard = { title: "Send e-post", changes: [], path: "/assistant" };
	const renderEmail = (fields: object = {}, status = "open") =>
		renderCard({ card: emailCard, status, email: { ...email, ...fields } });
	const listParts = () =>
		[...page.querySelectorAll("dl > div")].map((part) => [
			part.querySelector("dt")?.textContent,
			part.querySelector("dd")?.textContent,
		]);

	it("shows everything that is sent, without cutting or hiding any of it", async () => {
		await renderEmail({ senders: email.senders.slice(0, 1) });
		expect(listParts()).toEqual([
			["Fra", email.from],
			["Svar går til", ownAddress],
			["Til", "kontakt@testbedrift.invented"],
			["Kopi", "kopi@annet.invented"],
			["Blindkopi", "skjult@annet.invented"],
			["Emne", "Velkommen"],
			["Tekst", email.text],
		]);
		for (const part of page.querySelectorAll("dd"))
			expect(part.className).not.toMatch(/max-h|overflow|line-clamp|truncate/);
	});

	it("approves the version on the card", async () => {
		await renderEmail();
		expect(findButton("Bekreft")).toBeUndefined();
		await clickButton("Send e-posten");
		expect(mutate.mock.calls).toEqual([["confirm", { proposalId, cardVersion: 3 }]]);
	});

	it("changes the sender, and cannot be sent until the new one is shown", async () => {
		await renderEmail();
		mutate.mockReturnValueOnce(new Promise(() => undefined));
		Element.prototype.scrollIntoView = vi.fn();
		const pressKey = (target: Element | null | undefined, key: string) =>
			act(async () => target?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })));
		await pressKey(page.querySelector('[role="combobox"]'), "Enter");
		const options = [...document.querySelectorAll('[role="option"]')];
		expect(options.map(({ textContent }) => textContent)).toEqual([
			`Kari Moe <${ownAddress}>`,
			`Web i Navet <${groupAddress}>`,
		]);
		await pressKey(options[1], "Enter");
		expect(mutate.mock.calls).toEqual([["chooseSender", { draftId: "d1", address: groupAddress }]]);
		expect(findButton("Send e-posten")?.disabled).toBe(true);
	});

	it.each([
		["queued", { label: "På vei", hasFailed: false }],
		["bounced", { label: "Avvist av mottakeren", hasFailed: true }],
	])("shows the delivery of a %s email, without undo", async (_name, delivery) => {
		await renderEmail({ delivery, senders: [] }, "done");
		expect(page.querySelector("[role=status]")?.textContent).toBe(delivery.label);
		expect(page.querySelectorAll("section button, section a")).toHaveLength(0);
		expect(listParts()).toHaveLength(7);
	});
});
