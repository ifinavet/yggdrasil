// @vitest-environment jsdom
import type { Id } from "@workspace/backend/convex/dataModel";
import { CONTACT_FIELDS, type ContactField } from "@workspace/shared/organization/contact";
import { DAY_MS } from "@workspace/shared/time";
import { useMutation, useQuery } from "convex/react";
import { getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ContactPrompt } from "./contact-prompt";

const auth = vi.hoisted(() => ({ isAuthenticated: true }));

vi.mock("@workspace/auth/convex", () => ({ useConvexAuth: () => auth }));
vi.mock("convex/react", () => ({ useMutation: vi.fn(), useQuery: vi.fn() }));
vi.mock("sonner", () => ({
	toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

const SAVE = "users/organization/contact:save";
const SKIP = "users/organization/contactPrompt:skip";
const NOW = Date.parse("2027-02-01T12:00:00Z");
const memberId = "internal1" as Id<"internals">;
const mutate = vi.fn(async (_name: string, _args: unknown): Promise<unknown> => null);

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
	Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
	vi.clearAllMocks();
	vi.spyOn(Date, "now").mockReturnValue(NOW);
	auth.isAuthenticated = true;
	vi.mocked(useMutation).mockImplementation(((reference: never) => {
		const call = (args: unknown) => mutate(getFunctionName(reference), args);
		return Object.assign(call, { withOptimisticUpdate: () => call });
	}) as never);
	container = document.body.appendChild(document.createElement("div"));
	root = createRoot(container);
});

afterEach(() => {
	act(() => root.unmount());
	container.remove();
	vi.restoreAllMocks();
});

const buildPrompt = (fields: ContactField[], skippedAt?: number) => ({
	memberId,
	fields,
	skippedAt,
});

const show = (
	initial: ReturnType<typeof buildPrompt> | null,
	live: ReturnType<typeof buildPrompt> | null | undefined = initial,
) => {
	vi.mocked(useQuery).mockReturnValue(live);
	return act(async () => root.render(<ContactPrompt initialMissingContact={initial} />));
};

const listLabels = () =>
	[...container.querySelectorAll("label")].map(({ textContent }) => textContent);

const listAlerts = () =>
	[...container.querySelectorAll('[role="alert"]')].map(({ textContent }) => textContent);

const findInput = (name: ContactField) => {
	const element = container.querySelector<HTMLInputElement>(`input[name="${name}"]`);
	if (!element) throw new Error(`Expected an input for ${name}.`);
	return element;
};

const type = (name: ContactField, value: string) =>
	act(async () => {
		const element = findInput(name);
		Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(element, value);
		element.dispatchEvent(new Event("input", { bubbles: true }));
	});

const press = (text: string) =>
	act(async () =>
		[...container.querySelectorAll("button")]
			.find(({ textContent }) => textContent === text)
			?.click(),
	);

describe("ContactPrompt", () => {
	it.each([
		[
			"all fields",
			[...CONTACT_FIELDS],
			["Telefon", "Fødselsdato", "Privat e-post", "UiO-kortnummer"],
		],
		["two fields", ["birthDate", "cardNumber"], ["Fødselsdato", "UiO-kortnummer"]],
	] as [string, ContactField[], string[]][])("asks for %s", async (_case, fields, expected) => {
		await show(buildPrompt(fields));
		expect(listLabels()).toEqual(expected);
	});

	it.each([
		["nothing missing", null, false],
		["never skipped", buildPrompt(["phone"]), true],
		["just skipped", buildPrompt(["phone"], NOW), false],
		["skipped under a week ago", buildPrompt(["phone"], NOW - 7 * DAY_MS + 1), false],
		["skipped a week ago", buildPrompt(["phone"], NOW - 7 * DAY_MS), true],
	])("visibility: %s", async (_case, missing, visible) => {
		await show(missing);
		expect(container.querySelector("form") !== null).toBe(visible);
	});

	it("keeps server result until sign-in reaches Convex", async () => {
		auth.isAuthenticated = false;
		await show(buildPrompt(["phone"]), undefined);
		expect(vi.mocked(useQuery).mock.lastCall?.[1]).toBe("skip");
		expect(listLabels()).toEqual(["Telefon"]);
	});

	it("hides once live result is complete", async () => {
		await show(buildPrompt(["phone"]));
		await show(buildPrompt(["phone"]), null);
		expect(container.innerHTML).toBe("");
	});

	it("saves only filled fields and skips the rest", async () => {
		await show(buildPrompt([...CONTACT_FIELDS]));
		await type("phone", "412 34 567");
		await type("privateEmail", "   ");
		await press("Lagre");
		expect(mutate.mock.calls).toEqual([
			[SAVE, { memberId, field: "phone", value: "412 34 567" }],
			[SKIP, {}],
		]);
	});

	it("saves every field without skipping", async () => {
		await show(buildPrompt(["phone", "birthDate"]));
		await type("phone", "41234567");
		await type("birthDate", "2002-02-28");
		await press("Lagre");
		expect(mutate.mock.calls.map(([name]) => name)).toEqual([SAVE, SAVE]);
		expect(toast.success).toHaveBeenCalledWith("Takk! Kontaktinfoen din er komplett.");
	});

	it("explains a bad value, sends nothing, then accepts a correction", async () => {
		await show(buildPrompt(["phone", "privateEmail"]));
		await type("phone", "123");
		await type("privateEmail", "per@privat.example");
		await press("Lagre");
		expect(listAlerts()).toEqual(["Skriv åtte siffer, eller begynn med + og landkode."]);
		expect(mutate).not.toHaveBeenCalled();
		await type("phone", "41234567");
		await press("Lagre");
		expect(listAlerts()).toEqual([]);
		expect(mutate).toHaveBeenCalledTimes(2);
	});

	it("explains an empty submit, then accepts one field", async () => {
		await show(buildPrompt(["phone", "birthDate"]));
		await press("Lagre");
		expect(listAlerts()).toEqual(["Fyll inn minst ett felt, eller velg «Ikke nå»."]);
		expect(mutate).not.toHaveBeenCalled();
		await type("phone", "41234567");
		await press("Lagre");
		expect(listAlerts()).toEqual([]);
		expect(mutate).toHaveBeenCalledTimes(2);
	});

	it("opens folded fields and focuses the first", async () => {
		await show(buildPrompt(["birthDate", "cardNumber"]));
		await press("Fyll inn");
		expect(document.activeElement).toBe(findInput("birthDate"));
		expect([...container.querySelectorAll("button")].map(({ textContent }) => textContent)).toEqual(
			["Lagre", "Ikke nå"],
		);
		expect(mutate).not.toHaveBeenCalled();
	});

	it("skips without saving typed text", async () => {
		await show(buildPrompt(["phone"]));
		await type("phone", "41234567");
		await press("Ikke nå");
		expect(mutate.mock.calls).toEqual([[SKIP, {}]]);
	});

	it("keeps text and does not skip when saving fails", async () => {
		mutate.mockRejectedValueOnce(new ConvexError("Fant ikke det interne medlemmet."));
		await show(buildPrompt(["phone", "birthDate"]));
		await type("phone", "41234567");
		await press("Lagre");
		expect(toast.error).toHaveBeenCalledWith("Kunne ikke lagre alt", {
			description: "Fant ikke det interne medlemmet.",
		});
		expect(findInput("phone").value).toBe("41234567");
		expect(mutate).toHaveBeenCalledTimes(1);
	});
});
