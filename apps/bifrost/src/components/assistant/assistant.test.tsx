// @vitest-environment jsdom
import { ASSISTANT_NAME, ASSISTANT_TITLE } from "@workspace/shared/constants";
import { featureFlags } from "@workspace/shared/feature-flags";
import { DAY_MS } from "@workspace/shared/time";
import { getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Answer, renderAnswerText } from "./answer";
import { AssistantPage } from "./assistant-page";
import { AssistantProvider, useAssistant } from "./assistant-provider";
import { BUTTON_HIDDEN_KEY } from "./button-visibility";
import { CORNER_KEY } from "./corner";
import { AssistantLauncher } from "./launcher";
import { PENDING_KEY } from "./pending-question";
import { SIZE_KEY } from "./size";

const { ask, readFile, refresh, preload, open, mutate, data } = vi.hoisted(() => ({
	ask: vi.fn(),
	readFile: vi.fn(),
	refresh: vi.fn(),
	preload: vi.fn(),
	open: vi.fn(),
	mutate: vi.fn(),
	data: {
		progress: null as object | null,
		saved: [] as object[],
		reports: [] as object[],
		path: "/events",
		reads: 0,
		isAdmin: false,
		isAuthenticated: true,
		userId: "user-1",
		suggestions: [] as string[] | Error,
	},
}));
const convex = {
	prewarmQuery: preload,
	query: async (reference: never, args: object) => {
		const name = getFunctionName(reference);
		if (name !== "assistant/suggestions:list") return await open(reference, args);
		if (data.suggestions instanceof Error) throw data.suggestions;
		return data.suggestions;
	},
};
vi.mock("@workspace/auth/convex", () => ({
	useConvexAuth: () => ({ isAuthenticated: data.isAuthenticated }),
}));
vi.mock("@workspace/auth/client", () => ({ useAuth: () => ({ userId: data.userId }) }));
vi.mock("next/navigation", () => ({ usePathname: () => data.path }));
vi.mock("convex/react", () => ({
	useAction: (reference: never) =>
		({ "assistant/fileReader:add": readFile, "assistant/suggestions:refresh": refresh })[
			getFunctionName(reference) as string
		] ?? ask,
	useConvex: () => convex,
	useMutation: (reference: never) => (args: object) =>
		mutate(getFunctionName(reference).split(":")[1], args),
	useQuery: (reference: never) => {
		const [module, name] = getFunctionName(reference).split(":");
		if (name === "listByConversation") {
			data.reads += 1;
			return data.reports;
		}
		if (name === "countLookups") return { answers: 0, lookups: [] };
		if (module === "assistant/reports") return { reports: [], hasMore: false };
		return name === "current" ? data.progress : data.saved;
	},
}));

const answer = {
	text: "Straffepils er **vedtatt** [1].",
	sources: [
		{ title: "24.11", url: "https://docs.google.com/document/d/a/edit", detail: "Styremøter" },
	],
};

const question = "Hvordan holder jeg en bedpres?";
const released = featureFlags.assistant.uiEnabled;
const conversationId = "c1";
const reply = (given: object = answer) => ({ conversationId, turnId: "t1", answer: given });

const container = document.body;
let page: HTMLDivElement;
let root: Root;

const findButton = (name: string) => {
	const button = [...document.querySelectorAll("button")].find(
		(candidate) => candidate.textContent === name || candidate.ariaLabel === name,
	);
	if (!button) throw new Error(`No button ${name}`);
	return button;
};
const click = (name: string) => act(async () => findButton(name).click());
const findDialog = () => document.querySelector<HTMLElement>("dialog, [role=dialog]");
const findTextarea = () => container.querySelector("textarea") as HTMLTextAreaElement;

async function write(text: string, textarea = findTextarea()) {
	await act(async () => {
		const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
		setter?.call(textarea, text);
		textarea.dispatchEvent(new Event("input", { bubbles: true }));
	});
}

const press = (init: KeyboardEventInit) =>
	act(async () => {
		findTextarea().dispatchEvent(
			new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...init }),
		);
	});

const show = () =>
	act(async () =>
		root.render(
			<AssistantProvider isAdmin={data.isAdmin}>
				<AssistantLauncher />
				{data.path === "/assistant" && <AssistantPage />}
			</AssistantProvider>,
		),
	);

async function render() {
	await show();
	await click(ASSISTANT_TITLE);
}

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
	featureFlags.assistant.uiEnabled = true;
	data.progress = null;
	data.saved = [];
	data.reports = [];
	data.isAdmin = false;
	data.isAuthenticated = true;
	data.userId = "user-1";
	data.suggestions = [question, "Hva gjenstår før «Bedpres»?"];
	data.path = "/events";
	localStorage.clear();
	sessionStorage.clear();
	ask.mockReset().mockResolvedValue(reply());
	readFile.mockReset();
	refresh.mockReset().mockResolvedValue(null);
	preload.mockReset();
	open.mockReset();
	mutate.mockReset().mockResolvedValue(null);
	page = document.body.appendChild(document.createElement("div"));
	root = createRoot(page);
});
afterEach(() => {
	act(() => root.unmount());
	page.remove();
	featureFlags.assistant.uiEnabled = released;
	vi.unstubAllGlobals();
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe("assistant", () => {
	it.each([
		["success", [question], 1],
		["empty", [], 0],
		["error", new Error("Unauthorized"), 0],
	])("suggestions: %s", async (_name, suggestions, buttons) => {
		data.suggestions = suggestions;
		await render();
		expect(container.textContent).toContain("Hva lurer du på?");
		expect(document.querySelectorAll("[data-slot=skeleton]")).toHaveLength(0);
		expect(
			[...document.querySelectorAll("button")].filter(
				({ textContent }) => textContent === question,
			),
		).toHaveLength(buttons);
		await write("Hva er FIF?");
		await press({});
		expect(ask).toHaveBeenCalledTimes(1);
	});

	it("suggestions: background write", async () => {
		let finish = () => {};
		refresh.mockReturnValue(
			new Promise<void>((resolve) => {
				finish = resolve;
			}),
		);
		await render();
		expect(findButton(question)).toBeTruthy();
		data.suggestions = ["Hva er nytt?"];
		await act(async () => finish());
		expect(findButton(question)).toBeTruthy();
		expect(() => findButton("Hva er nytt?")).toThrow();
		await click("Lukk");
		await click(ASSISTANT_TITLE);
		expect(findButton("Hva er nytt?")).toBeTruthy();
		expect(() => findButton(question)).toThrow();
	});

	it.each([
		["never answers", () => new Promise(() => {})],
		["fails", () => Promise.reject(new Error("offline"))],
	])("suggestions: write %s", async (_name, write) => {
		refresh.mockImplementation(write);
		await render();
		expect(findButton(question)).toBeTruthy();
		expect(document.querySelectorAll("[data-slot=skeleton]")).toHaveLength(0);
	});

	it.each([
		["pointer", "pointerover", true, 1],
		["keyboard", "focusin", true, 1],
		["signed out", "pointerover", false, 0],
	])("suggestions: preload by %s", async (_name, type, isAuthenticated, preloads) => {
		data.isAuthenticated = isAuthenticated;
		await show();
		expect(preload).not.toHaveBeenCalled();
		await act(async () =>
			findButton(ASSISTANT_TITLE).dispatchEvent(new Event(type, { bubbles: true })),
		);
		expect(preload).toHaveBeenCalledTimes(preloads);
		expect(refresh).not.toHaveBeenCalled();
	});

	it("suggestions: signed out", async () => {
		data.isAuthenticated = false;
		await render();
		expect(refresh).not.toHaveBeenCalled();
	});

	it("suggestions: new conversation", async () => {
		await render();
		await click(question);
		await click("Ny samtale");
		expect(refresh).toHaveBeenCalledTimes(2);
	});

	it("asks a suggestion and shows the answer with its source", async () => {
		await render();
		await click(question);
		expect(ask).toHaveBeenCalledWith({
			conversationId: undefined,
			question,
			questionId: expect.any(String),
		});
		expect(container.querySelector("strong")?.textContent).toBe("vedtatt");
		expect([...container.querySelectorAll("sup a")].map(({ textContent }) => textContent)).toEqual([
			"1",
		]);
		expect(document.body.textContent).not.toContain("24.11");
		await act(async () => {
			findButton("1 kilde").dispatchEvent(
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
		expect(findTextarea().value).toBe("");
	});

	it("continues the same conversation, and leaves it in a new one", async () => {
		await render();
		await write("Første");
		await click("Send");
		await write("Andre");
		await click("Send");
		expect(ask).toHaveBeenLastCalledWith({
			conversationId,
			question: "Andre",
			questionId: expect.any(String),
		});
		await click("Ny samtale");
		expect(container.textContent).toContain("Hva lurer du på?");
		await write("Tredje");
		await click("Send");
		expect(ask).toHaveBeenLastCalledWith({
			conversationId: undefined,
			question: "Tredje",
			questionId: expect.any(String),
		});
	});

	it("waits for the answer before the next question, and drops it in a new conversation", async () => {
		let finish: (value: ReturnType<typeof reply>) => void = () => undefined;
		ask.mockReturnValue(new Promise((resolve) => (finish = resolve)));
		await render();
		await write("Første");
		await click("Send");
		expect(container.textContent).toContain("Tenker");
		await write("Andre");
		await press({});
		expect(ask).toHaveBeenCalledTimes(1);
		expect(findTextarea().value).toBe("Andre");
		await click("Ny samtale");
		await act(async () => finish(reply()));
		expect(container.textContent).not.toContain("Straffepils");
	});

	it("stops the answer at once, and can ask again", async () => {
		let refuse: (error: Error) => void = () => undefined;
		ask.mockReturnValueOnce(new Promise((_, reject) => (refuse = reject)));
		await render();
		await write("Første");
		await click("Send");
		await write("Andre");
		await click("Stopp svaret");
		expect(mutate).toHaveBeenCalledWith("stop", { questionId: ask.mock.lastCall?.[0].questionId });
		expect(container.textContent).toContain("Du stoppet svaret.");
		expect(container.textContent).not.toContain("Tenker");
		expect(findTextarea().value).toBe("Andre");
		await act(async () => refuse(new ConvexError("Svaret er stoppet.")));
		expect(container.textContent).toContain("Du stoppet svaret.");
		expect(container.textContent).not.toContain("Noe gikk galt");
		await click("Prøv igjen");
		expect(ask).toHaveBeenLastCalledWith(expect.objectContaining({ question: "Første" }));
		expect(container.textContent).toContain("Straffepils");
		expect(container.textContent).not.toContain("Du stoppet svaret.");
	});

	it("keeps waiting for the answer when it cannot be stopped", async () => {
		ask.mockReturnValueOnce(new Promise(() => undefined));
		mutate.mockRejectedValueOnce(new Error("Server Error"));
		await render();
		await write("Første");
		await click("Send");
		await click("Stopp svaret");
		expect(container.textContent).not.toContain("Du stoppet svaret.");
		expect(findButton("Stopp svaret")).toBeDefined();
	});

	it("shows an answer that was saved just before it was stopped", async () => {
		let finish: (value: ReturnType<typeof reply>) => void = () => undefined;
		ask.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
		await render();
		await write("Første");
		await click("Send");
		await click("Stopp svaret");
		await act(async () => finish(reply()));
		expect(container.textContent).toContain("Straffepils");
		expect(container.textContent).not.toContain("Du stoppet svaret.");
	});

	it("tells what it is doing, and shows afterwards what it did", async () => {
		let finish: (value: ReturnType<typeof reply>) => void = () => undefined;
		ask.mockReturnValue(new Promise((resolve) => (finish = resolve)));
		await render();
		await write("Første");
		await click("Send");
		const createLink = (title: string) => ({ title, url: `https://ifinavet.no/${title}` });
		const toolCalls = [
			{
				id: "1",
				name: "search_documents",
				detail: "bedpres",
				links: [createLink("Bedpresguide"), createLink("Matguide")],
				hiddenLinks: 3,
			},
			{
				id: "2",
				name: "read_document",
				detail: "Bedpresguide",
				links: [createLink("Bedpresguide")],
			},
			{ id: "3", name: "search_web", detail: "Bekk", outcome: "empty" as const },
			{ id: "4", name: "propose_action", detail: "Fjelltopp", outcome: "failed" as const },
		];
		for (const [count, label] of [
			[1, "Søker i dokumentene: bedpres"],
			[2, "Leser Bedpresguide"],
			[4, "Lager et forslag: Fjelltopp"],
		] as const) {
			data.progress = { draft: { text: "", sources: [], toolCalls: toolCalls.slice(0, count) } };
			await show();
			expect(container.querySelector(".shimmer-text")?.textContent).toBe(label);
		}
		const { answer: finished, ...rest } = reply();
		await act(async () => finish({ ...rest, answer: { ...finished, toolCalls } }));
		expect(container.querySelector(".shimmer-text")).toBeNull();
		expect(container.querySelector("summary")?.textContent).toBe("4 steg");
		const steps = [...container.querySelectorAll("details ol > li")];
		expect(steps.map(({ textContent }) => textContent)).toEqual([
			"Søkte i dokumentene: bedpresBedpresguideMatguideog 3 til",
			"Leste Bedpresguide",
			"Søkte på nettet: BekkFant ingenting",
			"Klarte ikke å lage et forslag: Fjelltopp",
		]);
		expect(steps.map((step) => step.querySelectorAll("a").length)).toEqual([2, 1, 0, 0]);
	});

	it("shows the answer while it is written, and its sources when it is finished", async () => {
		let finish: (value: ReturnType<typeof reply>) => void = () => undefined;
		ask.mockReturnValue(new Promise((resolve) => (finish = resolve)));
		await render();
		await write("Første");
		await click("Send");
		data.progress = { draft: { ...answer, text: "Straffepils er **ved**" } };
		await show();
		expect(container.querySelector("strong")?.textContent).toBe("ved");
		expect(container.textContent).not.toMatch(/Tenker|1 kilde/);
		data.progress = null;
		await show();
		expect(container.querySelector("strong")?.textContent).toBe("ved");
		await act(async () => finish(reply()));
		expect(container.querySelector("strong")?.textContent).toBe("vedtatt");
		expect(container.textContent).toContain("1 kilde");
	});

	it("shows an email with its own copy buttons and marks what to fill in", async () => {
		const writeText = vi.fn().mockResolvedValue(undefined);
		vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
		const mail = {
			text: "Send denne:\n\n```\nEmne: Bedpres\n\nHei!\n\nDere kommer [DATO].\n```\n\nHusk kopi [1].",
			sources: answer.sources,
		};
		ask.mockResolvedValue(reply(mail));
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

	describe("attached files", () => {
		const createFile = (name: string, size = 3) => new File([new Uint8Array(size)], name);
		const findChips = () =>
			[...document.querySelectorAll("[aria-label='Vedlagte filer'] li")].map(
				({ textContent }) => textContent,
			);
		const choose = (...files: File[]) =>
			act(async () => {
				const input = document.querySelector<HTMLInputElement>("input[type=file]");
				if (!input) throw new Error("No file input");
				Object.defineProperty(input, "files", { value: files, configurable: true });
				input.dispatchEvent(new Event("change", { bubbles: true }));
			});
		const paste = (files: File[], text = "") =>
			act(async () => {
				const event = new Event("paste", { bubbles: true, cancelable: true });
				Object.assign(event, { clipboardData: { files, getData: () => text } });
				findTextarea().dispatchEvent(event);
			});
		const upload = vi.fn();

		beforeEach(() => {
			upload.mockReset().mockImplementation(async () => Response.json({ storageId: "s1" }));
			vi.stubGlobal("fetch", upload);
			mutate.mockResolvedValue("https://upload.test");
			readFile.mockImplementation(async ({ name }: { name: string }) => ({
				fileId: `id-${name}`,
				name,
			}));
		});

		it("are uploaded, sent with the question and shown with it", async () => {
			await render();
			await choose(createFile("plan.pdf"), createFile("logo.png"));
			expect(findChips()).toEqual(["plan.pdf", "logo.png"]);
			await click("Fjern logo.png");
			await press({});
			expect(ask).not.toHaveBeenCalled();
			await write("Hva står her?");
			await press({});
			expect(readFile).toHaveBeenCalledWith({ storageId: "s1", name: "plan.pdf" });
			expect(ask).toHaveBeenCalledExactlyOnceWith(
				expect.objectContaining({ question: "Hva står her?", fileIds: ["id-plan.pdf"] }),
			);
			expect(ask.mock.lastCall?.[0]).not.toHaveProperty("files");
			expect(findChips()).toEqual([]);
			expect(container.textContent).toContain("plan.pdf");
			await write("Og nå?");
			await press({});
			expect(ask.mock.lastCall?.[0].fileIds).toBeUndefined();
		});

		it("wait for the upload before the question is sent", async () => {
			let finish: (response: Response) => void = () => undefined;
			upload.mockReturnValue(new Promise((resolve) => (finish = resolve)));
			await render();
			await write("Hva står her?");
			await choose(createFile("plan.pdf"));
			await press({});
			expect(ask).not.toHaveBeenCalled();
			expect(findButton("Send").disabled).toBe(true);
			expect(findTextarea().value).toBe("Hva står her?");
			await act(async () => finish(Response.json({ storageId: "s1" })));
			await press({});
			expect(ask).toHaveBeenCalledTimes(1);
		});

		it("follow the question when it is asked again", async () => {
			ask.mockRejectedValueOnce(new ConvexError("Assistenten svarer ikke akkurat nå."));
			await render();
			await choose(createFile("plan.pdf"));
			await write("Hva står her?");
			await press({});
			await click("Prøv igjen");
			expect(ask).toHaveBeenCalledTimes(2);
			expect(ask.mock.lastCall?.[0].fileIds).toEqual(["id-plan.pdf"]);
		});

		it.each([
			["the wrong type", createFile("film.mp4"), "film.mp4: Filen må være"],
			["empty", createFile("plan.pdf", 0), "plan.pdf: Filen er tom."],
			["too large", createFile("plan.pdf", 10_000_001), "plan.pdf: Filen kan være høyst 10 MB."],
		])("are refused when they are %s", async (_name, file, message) => {
			const showError = vi.spyOn(toast, "error");
			await render();
			await choose(file);
			expect(findChips()).toEqual([]);
			expect(upload).not.toHaveBeenCalled();
			expect(showError).toHaveBeenCalledWith(expect.stringContaining(message));
		});

		it("are removed when they cannot be read, and are at most four", async () => {
			const showError = vi.spyOn(toast, "error");
			readFile.mockRejectedValueOnce(new ConvexError("Fant ingen tekst i filen."));
			await render();
			await choose(createFile("skannet.pdf"));
			expect(findChips()).toEqual([]);
			expect(showError).toHaveBeenCalledWith("skannet.pdf: Fant ingen tekst i filen.");
			await choose(...["a", "b", "c", "d", "e"].map((name) => createFile(`${name}.pdf`)));
			expect(findChips()).toEqual(["a.pdf", "b.pdf", "c.pdf", "d.pdf"]);
			expect(showError).toHaveBeenCalledWith("Du kan legge ved høyst 4 filer.");
		});

		it("can be pasted, but text from a document is still pasted as text", async () => {
			await render();
			await paste([createFile("image.png")], "Tekst fra Word");
			expect(findChips()).toEqual([]);
			await paste([createFile("image.png")]);
			expect(findChips()).toEqual(["image.png"]);
		});
	});

	it("shows what went wrong and can try again", async () => {
		ask.mockRejectedValueOnce(new ConvexError("Assistenten svarer ikke akkurat nå."));
		await render();
		await write("Hva er FIF?");
		await click("Send");
		expect(container.querySelector("[role=alert]")?.textContent).toContain(
			"svarer ikke akkurat nå",
		);
		await click("Prøv igjen");
		expect(ask).toHaveBeenCalledTimes(2);
		expect(container.querySelector("[role=alert]")).toBeNull();
		expect(container.textContent).toContain("Straffepils");
	});

	it("shows on the button that an answer is on its way and ready after the panel is closed", async () => {
		let finish: (value: ReturnType<typeof reply>) => void = () => undefined;
		ask.mockReturnValue(new Promise((resolve) => (finish = resolve)));
		await render();
		await write("Første");
		await click("Send");
		await click("Lukk");
		expect(findDialog()).toBeNull();
		const working = findButton(`${ASSISTANT_TITLE}Jobber med svaret`);
		expect(document.activeElement).toBe(working);
		expect(working.querySelector("canvas")).not.toBeNull();
		await act(async () => finish(reply()));
		expect(findButton(`${ASSISTANT_TITLE}Svaret er klart`).querySelector("canvas")).toBeNull();
		await click(`${ASSISTANT_TITLE}Svaret er klart`);
		expect(container.querySelector("strong")?.textContent).toBe("vedtatt");
		await click("Lukk");
		expect(findButton(ASSISTANT_TITLE)).toBeDefined();
	});

	it("shows the same conversation on its own page, without the button and the panel", async () => {
		await render();
		await write("Første");
		await click("Send");
		data.path = "/assistant";
		await show();
		expect(findDialog()).toBeNull();
		expect(container.textContent).toContain("Straffepils");
		expect(() => findButton(ASSISTANT_TITLE)).toThrow();
		data.path = "/companies";
		await show();
		expect(findDialog()?.textContent).toContain("Straffepils");
	});

	it.each(["/events", "/assistant"])("shows reported answers to admins on %s", async (path) => {
		data.path = path;
		data.isAdmin = true;
		await show();
		if (path === "/events") await click(ASSISTANT_TITLE);
		await click("Meldte feil");
		expect(container.textContent).toContain("Ingen åpne meldinger.");
		expect(findTextarea()).toBeNull();
		expect(findButton("Meldte feil").ariaPressed).toBe("true");
		await click("Tidligere samtaler");
		expect(container.textContent).not.toContain("Ingen åpne meldinger.");
		await click("Meldte feil");
		await click("Meldte feil");
		expect(findTextarea()).not.toBeNull();
		await click("Meldte feil");
		await click("Ny samtale");
		expect(findTextarea()).not.toBeNull();
	});

	it("hides reported answers from others", async () => {
		await render();
		expect(findButton("Tidligere samtaler")).toBeDefined();
		expect(() => findButton("Meldte feil")).toThrow();
	});

	it("closes with Escape only from inside the panel", async () => {
		await render();
		expect(document.activeElement).toBe(findTextarea());
		const pressEscape = (target: Element) =>
			act(async () => {
				target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
			});
		await pressEscape(document.body);
		expect(findDialog()).not.toBeNull();
		await pressEscape(findTextarea());
		expect(findDialog()).toBeNull();
		expect(document.activeElement).toBe(findButton(ASSISTANT_TITLE));
	});

	it("is hidden until the feature is released", async () => {
		featureFlags.assistant.uiEnabled = false;
		await show();
		expect(document.querySelector("button")).toBeNull();
	});
});

describe("lost connection", () => {
	const LOST = new Error("Connection lost while action was in flight");
	const pendingQuestion = {
		questionId: "q1",
		question: "Hva er FIF?",
		askedAt: Date.now(),
		userId: "user-1",
	};
	const findAlert = () => container.querySelector("[role=alert]");
	const store = (fields: object) =>
		sessionStorage.setItem(PENDING_KEY, JSON.stringify({ ...pendingQuestion, ...fields }));
	const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

	async function askQuestion() {
		await render();
		await write("Hva er FIF?");
		vi.useFakeTimers();
		await click("Send");
	}

	it("several times", async () => {
		ask.mockRejectedValueOnce(LOST).mockRejectedValueOnce(LOST);
		await askQuestion();
		expect(findAlert()).toBeNull();
		expect(container.textContent).toContain("Tenker");
		await wait(3000);
		expect(container.textContent).toContain("Straffepils");
		expect(ask).toHaveBeenCalledTimes(3);
		expect(new Set(ask.mock.calls.map(([{ questionId }]) => questionId)).size).toBe(1);
		expect(sessionStorage.getItem(PENDING_KEY)).toBeNull();
	});

	it("without end", async () => {
		ask.mockRejectedValue(LOST);
		await askQuestion();
		await wait(15_000);
		expect(ask).toHaveBeenCalledTimes(6);
		expect(findAlert()?.textContent).toContain("Sjekk at du er på nett");
		expect(sessionStorage.getItem(PENDING_KEY)).toBeNull();
		ask.mockResolvedValue(reply());
		await click("Prøv igjen");
		expect(container.textContent).toContain("Straffepils");
		expect(new Set(ask.mock.calls.map(([{ questionId }]) => questionId)).size).toBe(1);
	});

	it("reload while the answer is made", async () => {
		let finish: (value: ReturnType<typeof reply>) => void = () => undefined;
		ask.mockReturnValue(new Promise((resolve) => (finish = resolve)));
		open.mockResolvedValue([
			{ turnId: "t0", question: "Hva er FIF?", answer: { text: "Gammelt.", sources: [] } },
		]);
		store({ conversationId, lastTurnId: "t0" });
		data.isAuthenticated = false;
		await render();
		expect(ask).not.toHaveBeenCalled();
		data.isAuthenticated = true;
		await show();
		expect(ask).toHaveBeenCalledWith({ questionId: "q1", question: "Hva er FIF?", conversationId });
		expect(container.textContent).toContain("Gammelt.");
		await act(async () => finish(reply()));
		expect(container.querySelectorAll("strong")).toHaveLength(1);
		expect(container.textContent).toContain("Gammelt.");
		expect(sessionStorage.getItem(PENDING_KEY)).toBeNull();
	});

	it("reload after the answer is saved", async () => {
		open.mockResolvedValue([{ turnId: "t1", question: "Hva er FIF?", answer }]);
		ask.mockRejectedValue(LOST);
		store({ conversationId });
		await show();
		await click(`${ASSISTANT_TITLE}Svaret er klart`);
		expect(ask).not.toHaveBeenCalled();
		expect(container.querySelectorAll("strong")).toHaveLength(1);
		expect(findAlert()).toBeNull();
		expect(sessionStorage.getItem(PENDING_KEY)).toBeNull();
	});

	it("reload when the history fails", async () => {
		const turns = [{ turnId: "t0", question: "Første", answer: { text: "Gammelt.", sources: [] } }];
		open.mockRejectedValueOnce(LOST).mockResolvedValue(turns);
		store({ conversationId, lastTurnId: "t0" });
		vi.useFakeTimers();
		await show();
		await wait(1000);
		await click(`${ASSISTANT_TITLE}Svaret er klart`);
		expect(container.textContent).toContain("Gammelt.");
		expect(container.textContent).toContain("Straffepils");
	});

	it("reload when the history fails every time", async () => {
		open.mockRejectedValue(LOST);
		store({ conversationId });
		vi.useFakeTimers();
		await render();
		await wait(5000);
		expect(open).toHaveBeenCalledTimes(3);
		expect(ask).not.toHaveBeenCalled();
		expect(container.textContent).toContain("Hva lurer du på?");
		expect(sessionStorage.getItem(PENDING_KEY)).toContain("q1");
	});

	it("other user before the next try", async () => {
		ask.mockRejectedValue(LOST);
		await askQuestion();
		data.userId = "user-2";
		await show();
		await wait(15_000);
		expect(ask).toHaveBeenCalledTimes(1);
	});

	it("reload when the conversation cannot be loaded", async () => {
		open.mockRejectedValue(new ConvexError("Samtalen er slettet. Start en ny samtale."));
		ask.mockRejectedValue(new ConvexError("Samtalen er slettet. Start en ny samtale."));
		store({ conversationId });
		await show();
		await click(`${ASSISTANT_TITLE}Fikk ikke svar`);
		expect(findAlert()?.textContent).toContain("Samtalen er slettet");
	});

	it.each([
		["old question", { askedAt: Date.now() - DAY_MS }],
		["broken question", { question: 1 }],
		["question from someone else", { userId: "user-2" }],
	])("reload with an %s", async (_name, fields) => {
		store(fields);
		await render();
		expect(ask).not.toHaveBeenCalled();
		expect(container.textContent).toContain("Hva lurer du på?");
	});

	it("reload after a new conversation", async () => {
		ask.mockReturnValue(new Promise(() => undefined));
		await render();
		await write("Første");
		await click("Send");
		expect(sessionStorage.getItem(PENDING_KEY)).toContain("Første");
		await click("Ny samtale");
		expect(sessionStorage.getItem(PENDING_KEY)).toBeNull();
	});

	it("new question while the old one is loaded", async () => {
		let load: (turns: object[]) => void = () => undefined;
		open.mockReturnValue(new Promise((resolve) => (load = resolve)));
		store({ conversationId });
		await render();
		await write("Ny");
		await click("Send");
		await act(async () => load([]));
		expect(ask).toHaveBeenCalledTimes(1);
		expect(ask).toHaveBeenCalledWith(expect.objectContaining({ question: "Ny" }));
	});

	it("blocked storage", async () => {
		vi.stubGlobal("sessionStorage", undefined);
		await render();
		await write("Hva er FIF?");
		await click("Send");
		expect(container.textContent).toContain("Straffepils");
	});
});

describe("moving the panel", () => {
	const findDialogCorner = () =>
		findDialog()?.className.match(
			/(?:top|left)-(?:4|\[calc\(100%-var\(--panel-(?:width|height)\)-1rem\)\])/g,
		);
	const findHeader = () => findDialog()?.querySelector("header") as HTMLElement;
	const dispatchPointer = (
		type: string,
		clientX: number,
		clientY: number,
		target: Element = findHeader(),
	) =>
		act(async () => {
			target.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX, clientY }));
		});

	beforeEach(() => {
		HTMLElement.prototype.setPointerCapture = vi.fn();
		vi.spyOn(HTMLElement.prototype, "offsetParent", "get").mockReturnValue(document.body);
		vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
			this: Element,
		) {
			return this === document.body
				? new DOMRect(200, 0, 800, 700)
				: new DOMRect(584, 104, 400, 580);
		});
	});

	it("follows the pointer inside the window, and lands in the nearest corner", async () => {
		await render();
		expect(findDialogCorner()).toEqual([
			"top-[calc(100%-var(--panel-height)-1rem)]",
			"left-[calc(100%-var(--panel-width)-1rem)]",
		]);
		await dispatchPointer("pointerdown", 700, 110);
		await dispatchPointer("pointermove", 100, -900);
		expect(findDialog()?.style.translate).toBe("-584px -104px");
		await dispatchPointer("pointermove", 400, 10);
		await dispatchPointer("pointerup", 400, 10);
		expect(findDialogCorner()).toEqual(["top-4", "left-4"]);
		expect(findDialog()?.style.translate).toBe("0px");
		expect(localStorage.getItem(CORNER_KEY)).toBe("top-left");
	});

	it("does not move from a button in the header, or when the drag is cancelled", async () => {
		await render();
		await dispatchPointer("pointerdown", 700, 110, findButton("Lukk"));
		await dispatchPointer("pointermove", 100, 10);
		expect(findDialog()?.style.translate).toBe("0px");
		await dispatchPointer("pointerdown", 700, 110);
		await dispatchPointer("pointermove", 100, 10);
		await dispatchPointer("pointercancel", 100, 10);
		expect(findDialogCorner()).toEqual([
			"top-[calc(100%-var(--panel-height)-1rem)]",
			"left-[calc(100%-var(--panel-width)-1rem)]",
		]);
	});

	it("moves by dragging the button while it is closed, and still opens on a click", async () => {
		await show();
		const opener = findButton(ASSISTANT_TITLE);
		await dispatchPointer("pointerdown", 700, 110, opener);
		await dispatchPointer("pointermove", 400, 10, opener);
		await dispatchPointer("pointerup", 400, 10, opener);
		await act(async () => opener.click());
		expect(findDialog()).toBeNull();
		expect(localStorage.getItem(CORNER_KEY)).toBe("top-left");
		await dispatchPointer("pointerdown", 700, 110, opener);
		await dispatchPointer("pointermove", 702, 111, opener);
		await dispatchPointer("pointerup", 702, 111, opener);
		await act(async () => opener.click());
		expect(findDialogCorner()).toEqual(["top-4", "left-4"]);
	});

	it("opens on the first click after a drag that was cancelled", async () => {
		await show();
		const opener = findButton(ASSISTANT_TITLE);
		await dispatchPointer("pointerdown", 700, 110, opener);
		await dispatchPointer("pointermove", 400, 10, opener);
		await dispatchPointer("pointercancel", 400, 10, opener);
		await act(async () => opener.click());
		expect(findDialog()).not.toBeNull();
	});

	it("can be moved from a menu", async () => {
		await render();
		await act(async () => {
			findButton("Flytt eller endre størrelse").dispatchEvent(
				new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
			);
		});
		const choices = [...document.querySelectorAll<HTMLElement>("[role=menuitemradio]")];
		expect(choices.map(({ ariaChecked, textContent }) => [textContent, ariaChecked])).toEqual([
			["Øverst til venstre", "false"],
			["Øverst til høyre", "false"],
			["Nederst til venstre", "false"],
			["Nederst til høyre", "true"],
		]);
		await act(async () => choices[0]?.click());
		expect(findDialogCorner()).toEqual(["top-4", "left-4"]);
		expect(localStorage.getItem(CORNER_KEY)).toBe("top-left");
	});

	it.each([
		["top-left", ["top-4", "left-4"]],
		[
			"tull",
			["top-[calc(100%-var(--panel-height)-1rem)]", "left-[calc(100%-var(--panel-width)-1rem)]"],
		],
	])("remembers the corner, and handles %s in storage", async (stored, expected) => {
		localStorage.setItem(CORNER_KEY, stored);
		await render();
		expect(findDialogCorner()).toEqual(expected);
	});
});

describe("hiding the button", () => {
	const findOpener = () => document.querySelector("[data-assistant-button]");
	const visit = async (path: string) => {
		data.path = path;
		await show();
	};
	const openMenu = () =>
		act(async () => {
			findButton(ASSISTANT_TITLE).dispatchEvent(
				new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 }),
			);
		});
	const hideButton = async () => {
		await openMenu();
		const choices = [...document.querySelectorAll<HTMLElement>("[role=menuitem]")];
		expect(choices.map(({ textContent }) => textContent)).toEqual([`Skjul ${ASSISTANT_NAME}`]);
		await act(async () => choices[0]?.click());
	};

	it("right click", async () => {
		await show();
		await openMenu();
		expect(findOpener()).not.toBeNull();
		expect(findDialog()).toBeNull();
		expect(localStorage.getItem(BUTTON_HIDDEN_KEY)).toBeNull();
	});

	it("click while menu is open", async () => {
		await show();
		await openMenu();
		await act(async () => (findOpener() as HTMLButtonElement).click());
		expect(document.querySelector("dialog")).toBeNull();
		expect(document.querySelector("[role=menuitem]")).not.toBeNull();
	});

	it("other pages and reload", async () => {
		await show();
		await hideButton();
		expect(findOpener()).toBeNull();
		await visit("/members");
		expect(findOpener()).toBeNull();
		act(() => root.unmount());
		root = createRoot(page);
		await show();
		expect(findOpener()).toBeNull();
	});

	it("chat visit", async () => {
		await show();
		await hideButton();
		await visit("/assistant");
		expect(findOpener()).toBeNull();
		await visit("/events");
		expect(findOpener()).not.toBeNull();
		await click(ASSISTANT_TITLE);
		expect(findDialog()).not.toBeNull();
	});

	it("chat visit after hiding in another tab", async () => {
		await show();
		localStorage.setItem(BUTTON_HIDDEN_KEY, "true");
		await visit("/assistant");
		expect(localStorage.getItem(BUTTON_HIDDEN_KEY)).toBe("false");
	});

	it("reload on chat page", async () => {
		localStorage.setItem(BUTTON_HIDDEN_KEY, "true");
		await visit("/assistant");
		expect(localStorage.getItem(BUTTON_HIDDEN_KEY)).toBe("false");
		await visit("/events");
		expect(findOpener()).not.toBeNull();
	});

	it("invalid storage", async () => {
		localStorage.setItem(BUTTON_HIDDEN_KEY, "tull");
		await show();
		expect(findOpener()).not.toBeNull();
	});
});

describe("panel size", () => {
	const findPanelSize = () => {
		const dialog = findDialog() as HTMLElement;
		return ["width", "height"].map((side) =>
			Number(dialog.style.getPropertyValue(`--panel-${side}`).match(/max\(([\d.]+)rem/)?.[1]),
		);
	};
	const findHandle = (edge: string) =>
		findDialog()?.querySelector(`[data-resize=${edge}]`) as HTMLElement;
	const dispatchPointer = (type: string, clientX: number, clientY: number, target: Element) =>
		act(async () => {
			target.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX, clientY }));
		});
	const dragHandle = async (edge: string, x: number, y: number) => {
		const handle = findHandle(edge);
		await dispatchPointer("pointerdown", 500, 300, handle);
		await dispatchPointer("pointermove", 500 + x, 300 + y, handle);
		await dispatchPointer("pointerup", 500 + x, 300 + y, handle);
	};
	const openMenu = () =>
		act(async () => {
			findButton("Flytt eller endre størrelse").dispatchEvent(
				new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
			);
		});
	const selectItem = (name: string) =>
		act(async () => {
			const item = [...document.querySelectorAll<HTMLElement>("[role^=menuitem]")].find(
				(candidate) => candidate.textContent === name,
			);
			if (!item) throw new Error(`No item ${name}`);
			item.click();
		});
	const readStoredSize = () => JSON.parse(localStorage.getItem(SIZE_KEY) ?? "null");
	let area: DOMRect;

	beforeEach(() => {
		area = new DOMRect(0, 0, 1200, 900);
		HTMLElement.prototype.setPointerCapture = vi.fn();
		vi.spyOn(HTMLElement.prototype, "offsetParent", "get").mockReturnValue(document.body);
		vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
			this: Element,
		) {
			return this === document.body ? area : new DOMRect(700, 250, 400, 580);
		});
	});

	it.each([
		["top-left", 1, 1, ["-right-1", "-bottom-1", "cursor-nwse-resize"]],
		["top-right", -1, 1, ["-left-1", "-bottom-1", "cursor-nesw-resize"]],
		["bottom-left", 1, -1, ["-right-1", "-top-1", "cursor-nesw-resize"]],
		["bottom-right", -1, -1, ["-left-1", "-top-1", "cursor-nwse-resize"]],
	])("handles in %s", async (corner, signX, signY, classes) => {
		localStorage.setItem(CORNER_KEY, corner);
		await render();
		const [widthHandle, heightHandle, cornerHandle] = ["width", "height", "corner"].map(findHandle);
		expect(widthHandle?.classList).toContain(classes[0]);
		expect(heightHandle?.classList).toContain(classes[1]);
		expect(cornerHandle?.classList).toContain(classes[2]);
		await dragHandle("width", 32 * signX, 90);
		expect(findPanelSize()).toEqual([27, 36.25]);
		await dragHandle("height", 90, 32 * signY);
		expect(findPanelSize()).toEqual([27, 38.25]);
		await dragHandle("corner", 16 * signX, 16 * signY);
		expect(findPanelSize()).toEqual([28, 39.25]);
		expect(readStoredSize()).toEqual({ width: 28, height: 39.25 });
	});

	it.each([
		["minimum", 2000, [20, 28]],
		["maximum", -2000, [73, 54.25]],
	])("%s limit", async (_name, distance, expected) => {
		await render();
		await dragHandle("corner", distance, distance);
		expect(findPanelSize()).toEqual(expected);
	});

	it("cancelled drag and plain click", async () => {
		await render();
		const handle = findHandle("corner");
		await dispatchPointer("pointerdown", 500, 300, handle);
		await dispatchPointer("pointermove", 400, 200, handle);
		expect(findPanelSize()).toEqual([31.25, 42.5]);
		await dispatchPointer("pointercancel", 400, 200, handle);
		expect(findPanelSize()).toEqual([25, 36.25]);
		await dragHandle("corner", 0, 0);
		expect(readStoredSize()).toBeNull();
	});

	it("release before render", async () => {
		await render();
		const handle = findHandle("corner");
		await dispatchPointer("pointerdown", 500, 300, handle);
		await act(async () => {
			for (const type of ["pointermove", "pointerup"]) {
				handle.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: 468, clientY: 268 }));
			}
		});
		expect(findPanelSize()).toEqual([27, 38.25]);
		expect(readStoredSize()).toEqual({ width: 27, height: 38.25 });
	});

	it("conversation renders during drag", async () => {
		await render();
		const handle = findHandle("corner");
		await dispatchPointer("pointerdown", 500, 300, handle);
		data.reads = 0;
		await dispatchPointer("pointermove", 400, 200, handle);
		await dispatchPointer("pointermove", 300, 100, handle);
		const header = findDialog()?.querySelector("header") as HTMLElement;
		await dispatchPointer("pointerup", 300, 100, handle);
		await dispatchPointer("pointerdown", 800, 260, header);
		await dispatchPointer("pointermove", 700, 160, header);
		expect(data.reads).toBe(0);
	});

	it("saved size above window", async () => {
		localStorage.setItem(SIZE_KEY, JSON.stringify({ width: 60, height: 50 }));
		area = new DOMRect(0, 0, 800, 600);
		await render();
		expect(findDialog()?.style.getPropertyValue("--panel-width")).toBe(
			"min(max(60rem, 20rem), 100% - 2rem)",
		);
		await dragHandle("height", 0, 16);
		expect(readStoredSize()).toEqual({ width: 60, height: 34.5 });
		await openMenu();
		await selectItem("Bredere");
		expect(readStoredSize()).toEqual({ width: 60, height: 34.5 });
	});

	it.each([
		["nothing", null, [25, 36.25]],
		["text", "tull", [25, 36.25]],
		["null", "null", [25, 36.25]],
		["a missing side", '{"width":30}', [25, 36.25]],
		["negative sides", '{"width":-3,"height":-3}', [25, 36.25]],
		["small sides", '{"width":1,"height":1}', [1, 1]],
	])("stored %s", async (_name, stored, expected) => {
		if (stored !== null) localStorage.setItem(SIZE_KEY, stored);
		await render();
		expect(findPanelSize()).toEqual(expected);
		expect(findDialog()?.style.getPropertyValue("--panel-width")).toContain(", 20rem)");
	});

	it("blocked storage", async () => {
		vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
			throw new Error("blocked");
		});
		vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
			throw new Error("blocked");
		});
		await render();
		await dragHandle("width", -32, 0);
		expect(findPanelSize()).toEqual([27, 36.25]);
	});

	it("size menu", async () => {
		await render();
		await openMenu();
		await selectItem("Bredere");
		await selectItem("Bredere");
		await selectItem("Høyere");
		expect(findPanelSize()).toEqual([33, 40.25]);
		await selectItem("Smalere");
		await selectItem("Lavere");
		expect(readStoredSize()).toEqual({ width: 29, height: 36.25 });
		await selectItem("Standard størrelse");
		expect(findPanelSize()).toEqual([25, 36.25]);
	});

	it("size after move and reopen", async () => {
		await render();
		await dragHandle("corner", -32, -32);
		await openMenu();
		await selectItem("Øverst til venstre");
		expect(findPanelSize()).toEqual([27, 38.25]);
		await click("Lukk");
		await click(ASSISTANT_TITLE);
		expect(findPanelSize()).toEqual([27, 38.25]);
	});
});

describe("on phones", () => {
	it("opens as a sheet that cannot be moved", async () => {
		vi.stubGlobal("innerWidth", 390);
		await render();
		expect(findDialog()?.dataset.slot).toBe("sheet-content");
		expect(() => findButton("Flytt eller endre størrelse")).toThrow();
		expect(document.querySelector("[data-resize]")).toBeNull();
		await write("Første");
		await click("Send");
		await click("Lukk");
		await click(ASSISTANT_TITLE);
		expect(container.textContent).toContain("Straffepils");
	});
});

describe("earlier conversations", () => {
	const buildConversation = (_id: string, title: string) => ({
		_id,
		title,
		updatedAt: Date.parse("2026-12-28T11:00:00Z"),
	});
	const formatTitle = (title: string) => `${title}28. desember kl. 12.00`;

	it("opens one and continues it", async () => {
		data.saved = [buildConversation("c2", "Hva er FIF?")];
		open.mockResolvedValue([{ question: "Hva er FIF?", answer }]);
		await render();
		await click("Tidligere samtaler");
		await click(formatTitle("Hva er FIF?"));
		expect(open).toHaveBeenCalledWith(expect.anything(), { conversationId: "c2" });
		expect(container.querySelector("strong")?.textContent).toBe("vedtatt");
		await write("Hvem leder det?");
		await click("Send");
		expect(ask).toHaveBeenCalledWith(expect.objectContaining({ conversationId: "c2" }));
	});

	it("keeps the question that is being answered when its conversation is opened again", async () => {
		data.saved = [buildConversation(conversationId, "Første")];
		await render();
		await write("Første");
		await click("Send");
		let finish: (value: ReturnType<typeof reply>) => void = () => undefined;
		ask.mockReturnValue(new Promise((resolve) => (finish = resolve)));
		await write("Andre");
		await click("Send");
		await click("Tidligere samtaler");
		await click(formatTitle("Første"));
		expect(container.textContent).toContain("Tenker");
		await act(async () => finish(reply({ text: "Svar to.", sources: [] })));
		expect(container.textContent).toContain("Svar to.");
	});

	it("does not let a slow conversation replace a new one", async () => {
		data.saved = [buildConversation("c2", "Treg")];
		let load: (turns: object[]) => void = () => undefined;
		open.mockReturnValue(new Promise((resolve) => (load = resolve)));
		await render();
		await click("Tidligere samtaler");
		await click(formatTitle("Treg"));
		await click("Ny samtale");
		await write("Ny");
		await click("Send");
		await act(async () => load([{ question: "Treg", answer: { text: "Gammelt.", sources: [] } }]));
		expect(container.textContent).toContain("Straffepils");
		expect(container.textContent).not.toContain("Gammelt.");
	});

	it("does not clear a new conversation when a deletion finishes", async () => {
		data.saved = [buildConversation(conversationId, "Første")];
		let finish: (value: null) => void = () => undefined;
		mutate.mockReturnValue(new Promise((resolve) => (finish = resolve)));
		await render();
		await write("Første");
		await click("Send");
		await click("Tidligere samtaler");
		await click("Slett Første");
		await click("Slett");
		await click("Ny samtale");
		await write("Ny");
		await click("Send");
		await act(async () => finish(null));
		expect(container.textContent).toContain("Straffepils");
	});

	it("keeps the conversation when it cannot be deleted", async () => {
		data.saved = [buildConversation(conversationId, "Første")];
		await render();
		await write("Første");
		await click("Send");
		await click("Tidligere samtaler");
		mutate.mockRejectedValueOnce(new Error("Server Error"));
		await click("Slett Første");
		await click("Slett");
		await click("Tidligere samtaler");
		expect(container.textContent).toContain("Straffepils");
	});

	it("asks before it deletes, and leaves the conversation that is open", async () => {
		data.saved = [buildConversation(conversationId, "Første"), buildConversation("c2", "Andre")];
		await render();
		await write("Første");
		await click("Send");
		await click("Tidligere samtaler");
		await click("Slett Andre");
		expect(mutate).not.toHaveBeenCalled();
		await click("Slett");
		expect(mutate).toHaveBeenLastCalledWith("remove", { conversationId: "c2" });
		await click("Tidligere samtaler");
		expect(container.textContent).toContain("Straffepils");
		await click("Tidligere samtaler");
		await click("Slett Første");
		await click("Slett");
		await click("Tidligere samtaler");
		expect(container.textContent).toContain("Hva lurer du på?");
	});

	it("deletes all of them", async () => {
		data.saved = [buildConversation("c2", "Andre")];
		await render();
		await click("Tidligere samtaler");
		await click("Slett alle samtaler");
		await click("Slett alle");
		expect(mutate).toHaveBeenCalledWith("removeAll", {});
	});
});

describe("reporting an answer", () => {
	const buildReport = (overrides: object = {}) => ({
		turnId: "t1",
		isReportable: true,
		isReported: false,
		...overrides,
	});
	const listReportForms = () => [
		...document.querySelectorAll<HTMLFormElement>("form[aria-label='Meld feil i svaret']"),
	];
	const findReportForm = () => listReportForms()[0];
	const findComment = () => findReportForm()?.querySelector("textarea") as HTMLTextAreaElement;
	const findComposer = () =>
		document.querySelector<HTMLTextAreaElement>("[aria-label='Spørsmål']") as HTMLTextAreaElement;
	const readExpanded = () => findButton("Meld feil").getAttribute("aria-expanded");

	async function showAnswer(...reports: object[]) {
		data.reports = reports;
		await render();
		await write("Første");
		await click("Send");
	}

	async function submitReport() {
		await act(async () => findReportForm()?.requestSubmit());
	}

	const pressEscape = (element: HTMLElement) =>
		act(async () => {
			element.dispatchEvent(
				new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
			);
		});

	it("tells what the admins see before anything is sent", async () => {
		await showAnswer(buildReport());
		await click("Meld feil");
		const text = findReportForm()?.textContent;
		expect(text).toContain("får se spørsmålet ditt og dette svaret med kilder");
		expect(text).toContain("også navn som står i teksten");
		expect(text).toContain(
			"Listen viser ikke hvem som meldte fra, men de kan skjønne det av teksten",
		);
		expect(mutate).not.toHaveBeenCalled();
		await click("Avbryt");
		expect(findReportForm()).toBeUndefined();
		expect(mutate).not.toHaveBeenCalled();
	});

	it("sends the turn with the comment and closes", async () => {
		await showAnswer(buildReport());
		await click("Meld feil");
		await write("Prisen er gammel.", findComment());
		await submitReport();
		expect(mutate.mock.calls).toEqual([["submit", { turnId: "t1", comment: "Prisen er gammel." }]]);
		expect(findReportForm()).toBeUndefined();
	});

	it("report form: empty comment", async () => {
		await showAnswer(buildReport());
		await click("Meld feil");
		await submitReport();
		expect(mutate.mock.calls).toEqual([["submit", { turnId: "t1", comment: "" }]]);
		expect(findReportForm()).toBeUndefined();
	});

	it("report form: pending submission", async () => {
		let finish: (value: null) => void = () => undefined;
		mutate.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
		await showAnswer(buildReport());
		await click("Meld feil");
		await submitReport();
		const sendButton = findReportForm()?.querySelector<HTMLButtonElement>("[type=submit]");
		expect(sendButton?.disabled).toBe(true);
		await submitReport();
		expect(mutate).toHaveBeenCalledTimes(1);
		await act(async () => finish(null));
		expect(findReportForm()).toBeUndefined();
	});

	it("keeps the comment when it could not be sent, and when the form is closed", async () => {
		mutate.mockRejectedValueOnce(new Error("Server Error"));
		await showAnswer(buildReport());
		await click("Meld feil");
		await write("Prisen er gammel.", findComment());
		await submitReport();
		expect(findReportForm()?.querySelector("[role=alert]")?.textContent).toContain(
			"Fikk ikke sendt meldingen.",
		);
		await click("Avbryt");
		await click("Meld feil");
		expect(findComment().value).toBe("Prisen er gammel.");
		expect(findReportForm()?.querySelector("[role=alert]")).toBeNull();
		await submitReport();
		expect(mutate).toHaveBeenCalledTimes(2);
		expect(findReportForm()).toBeUndefined();
	});

	it("refuses a comment that is too long", async () => {
		await showAnswer(buildReport());
		await click("Meld feil");
		await write("a".repeat(501), findComment());
		await submitReport();
		expect(findReportForm()?.textContent).toContain("høyst 500 tegn");
		expect(mutate).not.toHaveBeenCalled();
	});

	it("shows a reported answer and can take the report back", async () => {
		await showAnswer(buildReport({ isReported: true }));
		expect(container.textContent).toContain("Du har meldt feil i dette svaret.");
		expect(() => findButton("Meld feil")).toThrow();
		await click("Trekk tilbake");
		expect(mutate).toHaveBeenCalledWith("withdraw", { turnId: "t1" });
	});

	it("report form: focus", async () => {
		await showAnswer(buildReport());
		expect(readExpanded()).toBe("false");
		await click("Meld feil");
		expect(readExpanded()).toBe("true");
		expect(findDialog()?.contains(findComment())).toBe(true);
		expect(document.querySelector("[data-slot=dialog-overlay]")).toBeNull();
		expect(document.activeElement).toBe(findComment());
		await click("Avbryt");
		expect(readExpanded()).toBe("false");
		expect(document.activeElement).toBe(findButton("Meld feil"));
	});

	it.each([
		["window", 1280],
		["sheet", 390],
	])("report form Escape: %s", async (_, width) => {
		vi.stubGlobal("innerWidth", width);
		await showAnswer(buildReport());
		await click("Meld feil");
		await write("Prisen er gammel.", findComment());
		await pressEscape(findComment());
		expect(findReportForm()).toBeUndefined();
		expect(findDialog()).not.toBeNull();
		expect(document.activeElement).toBe(findButton("Meld feil"));
		await click("Meld feil");
		expect(findComment().value).toBe("Prisen er gammel.");
		await pressEscape(findComposer());
		expect(findDialog()).toBeNull();
	});

	it.each([
		["removed form", () => undefined, "Du har meldt feil i dette svaret.Trekk tilbake"],
		["composer", () => findComposer().focus(), ""],
	])("report receipt focus: %s", async (_, moveFocus, focusedText) => {
		await showAnswer(buildReport());
		await click("Meld feil");
		mutate.mockImplementation(async (name: string) => {
			moveFocus();
			data.reports = [buildReport({ isReported: name === "submit" })];
			root.render(
				<AssistantProvider isAdmin={false}>
					<AssistantLauncher />
				</AssistantProvider>,
			);
			return null;
		});
		await submitReport();
		expect(findReportForm()).toBeUndefined();
		expect(document.activeElement?.textContent).toBe(focusedText);
		if (focusedText) {
			await click("Trekk tilbake");
			expect(document.activeElement).toBe(findButton("Meld feil"));
		}
	});

	it("report form: ongoing conversation", async () => {
		let finish: (value: object) => void = () => undefined;
		await showAnswer(buildReport(), buildReport({ turnId: "t2" }));
		await click("Meld feil");
		await write("Prisen er gammel.", findComment());
		ask.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
		await write("Andre", findComposer());
		await act(async () => findComposer().form?.requestSubmit());
		expect(ask).toHaveBeenCalledTimes(2);
		data.progress = { draft: { ...answer, text: "Straffepils er" } };
		await show();
		await act(async () => finish({ ...reply(), turnId: "t2" }));
		const buttons = [...document.querySelectorAll<HTMLButtonElement>("button[aria-expanded]")];
		const reportButtons = buttons.filter(({ textContent }) => textContent === "Meld feil");
		await act(async () => reportButtons.at(-1)?.click());
		expect(listReportForms().map((form) => form.querySelector("textarea")?.value)).toEqual([
			"Prisen er gammel.",
			"",
		]);
		expect(document.activeElement).toBe(listReportForms()[1]?.querySelector("textarea"));
	});

	it("report form: scroll position", async () => {
		await showAnswer(buildReport());
		vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
			this: HTMLElement,
		) {
			const isReportItem = this.firstElementChild === findReportForm();
			return isReportItem ? new DOMRect(0, 600, 360, 300) : new DOMRect();
		});
		await click("Meld feil");
		expect(Element.prototype.scrollTo).toHaveBeenLastCalledWith({ top: 900, behavior: "auto" });
	});

	it("explains once why answers cannot be reported", async () => {
		data.saved = [{ _id: "c2", title: "Styret", updatedAt: Date.parse("2026-12-28T11:00:00Z") }];
		data.reports = ["t1", "t2", "t3"].map((turnId) =>
			buildReport({ turnId, isReportable: turnId === "t1" }),
		);
		open.mockResolvedValue(
			["t1", "t2", "t3"].map((turnId) => ({ turnId, question: turnId, answer })),
		);
		await render();
		await click("Tidligere samtaler");
		await click("Styret28. desember kl. 12.00");
		expect(container.textContent?.match(/Du kan ikke melde feil/g)).toHaveLength(1);
		const buttons = [...container.querySelectorAll("button")];
		expect(buttons.filter(({ textContent }) => textContent === "Meld feil")).toHaveLength(1);
	});

	it("offers nothing while the status is unknown", async () => {
		await showAnswer();
		expect(() => findButton("Meld feil")).toThrow();
		expect(container.textContent).not.toContain("Du kan ikke melde feil");
	});
});

describe("answer text", () => {
	it("leaves numbers without a source alone", () => {
		const html = renderAnswerText("Se [1] og [2].", answer.sources);
		expect(html).toContain(">1</a></sup> og [2].");
		expect(html).toContain(`href="${answer.sources[0]?.url}"`);
	});

	it("does not put a source inside the address of a link", () => {
		const html = renderAnswerText(
			"[Skjema](https://nettskjema.no/a?side[1]=a) [1]",
			answer.sources,
		);
		expect(html.match(/<sup>/g)).toHaveLength(1);
		expect(html).toMatch(/href="https:\/\/nettskjema\.no\/a\?side(?:\[1\]|%5B1%5D)=a"/);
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

describe("question from another page", () => {
	const AskButton = () => {
		const { ask: askAssistant } = useAssistant();
		return (
			<button type="button" onClick={() => askAssistant("Hva sa studentene?")}>
				Spør
			</button>
		);
	};
	const showButton = () =>
		act(async () =>
			root.render(
				<AssistantProvider isAdmin={false}>
					<AssistantLauncher />
					<AskButton />
				</AssistantProvider>,
			),
		);

	it.each([{ isHidden: false }, { isHidden: true }])(
		"opens Odin in a new conversation, hidden $isHidden",
		async ({ isHidden }) => {
			localStorage.setItem(BUTTON_HIDDEN_KEY, String(isHidden));
			await showButton();
			await click("Spør");
			await click("Spør");
			expect(findDialog()?.textContent).toContain("Hva sa studentene?");
			expect(ask).toHaveBeenCalledTimes(2);
			for (const [request] of ask.mock.calls)
				expect(request).toEqual({
					questionId: expect.any(String),
					question: "Hva sa studentene?",
				});
		},
	);
});
