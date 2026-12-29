// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Answer, renderAnswerText } from "./answer";
import { Assistant } from "./assistant";

const { ask, data } = vi.hoisted(() => ({
	ask: vi.fn(),
	data: { progress: null as object | null },
}));
vi.mock("convex/react", () => ({
	useAction: () => ask,
	useQuery: (_: unknown, args: object) =>
		"questionId" in args ? data.progress : Date.parse("2026-12-29T01:30:00Z"),
}));

const answer = {
	text: "Straffepils er **vedtatt** [1].",
	sources: [
		{ title: "24.11", url: "https://docs.google.com/document/d/a/edit", detail: "Styremøter" },
	],
};

let container: HTMLDivElement;
let root: Root;

const button = (name: string) => {
	const found = [...document.querySelectorAll("button")].find(
		(candidate) => candidate.textContent === name || candidate.ariaLabel === name,
	);
	if (!found) throw new Error(`No button ${name}`);
	return found;
};
const click = (name: string) => act(async () => button(name).click());
const textarea = () => container.querySelector("textarea") as HTMLTextAreaElement;

async function write(text: string) {
	await act(async () => {
		const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
		setter?.call(textarea(), text);
		textarea().dispatchEvent(new Event("input", { bubbles: true }));
	});
}

const press = (init: KeyboardEventInit) =>
	act(async () => {
		textarea().dispatchEvent(
			new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...init }),
		);
	});

const render = () => act(async () => root.render(<Assistant />));

beforeEach(() => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			unobserve() {}
			disconnect() {}
		},
	);
	vi.stubGlobal("matchMedia", () => ({
		matches: false,
		addEventListener() {},
		removeEventListener() {},
	}));
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
	Element.prototype.scrollTo = vi.fn() as never;
	data.progress = null;
	ask.mockReset().mockResolvedValue(answer);
	container = document.body.appendChild(document.createElement("div"));
	root = createRoot(container);
});
afterEach(() => {
	act(() => root.unmount());
	container.remove();
	vi.unstubAllGlobals();
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe("assistant", () => {
	it("asks an example and shows the answer with its source", async () => {
		await render();
		await click("Når får en student prikk?");
		expect(ask).toHaveBeenCalledWith({
			messages: [{ role: "user", text: "Når får en student prikk?" }],
			questionId: expect.any(String),
		});
		expect(container.querySelector("strong")?.textContent).toBe("vedtatt");
		expect([...container.querySelectorAll("a")].map(({ textContent }) => textContent)).toEqual([
			"1",
		]);
		expect(document.body.textContent).not.toContain("24.11");
		await act(async () => {
			button("1 kilde").dispatchEvent(
				new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
			);
		});
		const source = document.querySelector<HTMLAnchorElement>("[role=menuitem]");
		expect(source?.textContent).toBe("124.11Styremøter");
		expect(source?.href).toBe(answer.sources[0]?.url);
	});

	it("sends with Enter, but not with Shift+Enter or an empty question", async () => {
		await render();
		await press({});
		await write("Hva er FIF?");
		await press({ shiftKey: true });
		expect(ask).not.toHaveBeenCalled();
		await press({});
		expect(ask).toHaveBeenCalledTimes(1);
		expect(textarea().value).toBe("");
	});

	it("sends the conversation along, and forgets it in a new one", async () => {
		await render();
		await write("Første");
		await click("Send");
		await write("Andre");
		await click("Send");
		expect(ask).toHaveBeenLastCalledWith({
			messages: [
				{ role: "user", text: "Første" },
				{ role: "assistant", text: answer.text },
				{ role: "user", text: "Andre" },
			],
			questionId: expect.any(String),
		});
		await click("Ny samtale");
		expect(container.textContent).toContain("Hva lurer du på?");
		await write("Tredje");
		await click("Send");
		expect(ask).toHaveBeenLastCalledWith({
			messages: [{ role: "user", text: "Tredje" }],
			questionId: expect.any(String),
		});
	});

	it("waits for the answer before the next question, and drops it in a new conversation", async () => {
		let finish: (value: typeof answer) => void = () => undefined;
		ask.mockReturnValue(new Promise((resolve) => (finish = resolve)));
		await render();
		await write("Første");
		await click("Send");
		expect(container.textContent).toContain("Tenker");
		await write("Andre");
		expect(button("Send").disabled).toBe(true);
		await press({});
		expect(ask).toHaveBeenCalledTimes(1);
		expect(textarea().value).toBe("Andre");
		await click("Ny samtale");
		await act(async () => finish(answer));
		expect(container.textContent).not.toContain("Straffepils");
	});

	it("tells what it is doing, and that it decides when that takes a while", async () => {
		vi.useFakeTimers();
		ask.mockReturnValue(new Promise(() => undefined));
		await render();
		await write("Første");
		await click("Send");
		for (const [progress, label] of [
			[{ step: "searching" }, "Leter i dokumentene"],
			[{ step: "reading", title: "Bedpresguide" }, "Leser «Bedpresguide»"],
			[{ step: "checking" }, "Sjekker Bifrost"],
		] as const) {
			data.progress = progress;
			await render();
			expect(container.textContent).toContain(label);
			await act(async () => vi.advanceTimersByTime(7000));
			expect(container.textContent).toContain("Bestemmer hva svaret er");
		}
	});

	it("shows the answer while it is written, and its sources when it is finished", async () => {
		let finish: (value: typeof answer) => void = () => undefined;
		ask.mockReturnValue(new Promise((resolve) => (finish = resolve)));
		await render();
		await write("Første");
		await click("Send");
		data.progress = { step: "deciding", draft: { ...answer, text: "Straffepils er **ved**" } };
		await render();
		expect(container.querySelector("strong")?.textContent).toBe("ved");
		expect(container.textContent).not.toMatch(/Bestemmer|1 kilde/);
		data.progress = null;
		await render();
		expect(container.querySelector("strong")?.textContent).toBe("ved");
		await act(async () => finish(answer));
		expect(container.querySelector("strong")?.textContent).toBe("vedtatt");
		expect(container.textContent).toContain("1 kilde");
	});

	it("shows an email with its own copy buttons and marks what to fill in", async () => {
		const writeText = vi.fn().mockResolvedValue(undefined);
		vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
		ask.mockResolvedValue({
			text: "Send denne:\n\n```\nEmne: Bedpres\n\nHei!\n\nDere kommer [DATO].\n```\n\nHusk kopi [1].",
			sources: answer.sources,
		});
		await render();
		await write("Hvilken mail?");
		await click("Send");
		expect(container.querySelector("pre")).toBeNull();
		expect(container.querySelector("mark")?.textContent).toBe("[DATO]");
		await click("Kopier emne");
		await click("Kopier mail");
		expect(writeText.mock.calls).toEqual([["Bedpres"], ["Hei!\n\nDere kommer [DATO]."]]);
		expect(container.textContent).toContain("Husk kopi");
	});

	it("shows what went wrong and can try again", async () => {
		ask.mockRejectedValueOnce(new Error("Server Error"));
		await render();
		await write("Hva er FIF?");
		await click("Send");
		expect(container.querySelector("[role=alert]")?.textContent).toContain("Noe gikk galt.");
		await click("Prøv igjen");
		expect(ask).toHaveBeenCalledTimes(2);
		expect(container.querySelector("[role=alert]")).toBeNull();
		expect(container.textContent).toContain("Straffepils");
	});

	it("tells when Drive was last checked", async () => {
		await render();
		expect(container.textContent).toContain("Drive ble sist sjekket 29. desember kl. 02.30");
	});
});

describe("answer text", () => {
	it("leaves numbers without a source alone", () => {
		const html = renderAnswerText("Se [1] og [2].", answer.sources);
		expect(html).toContain(">1</a></sup> og [2].");
		expect(html).toContain(`href="${answer.sources[0]?.url}"`);
	});

	it("only takes a code block with a subject for an email, also before it is finished", async () => {
		const show = (text: string) =>
			act(async () => root.render(<Answer answer={{ text, sources: [] }} isDraft />));
		await show("```\n1234 56 78901\n```");
		expect(container.querySelector("[aria-label=Mail]")).toBeNull();
		expect(container.querySelector("pre")?.textContent).toContain("1234 56 78901");
		await show("Send:\n\n```\nEmne: Hei\n\nKjære");
		expect(container.querySelector("[aria-label=Mail]")?.textContent).toContain("Kjære");
	});
});
