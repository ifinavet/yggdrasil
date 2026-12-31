import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type CompanyOption, CompanyPicker, companyPickerCopy } from "./company-picker";
import type { SearchState } from "./use-registry-search";

const registry = vi.hoisted(() => ({ search: { status: "idle" } as SearchState }));

vi.mock("./use-registry-search", () => ({
	useRegistrySearch: () => ({ search: registry.search, retry: vi.fn() }),
}));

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
	Element.prototype.scrollIntoView = vi.fn();
	container = document.body.appendChild(document.createElement("div"));
	root = createRoot(container);
});

afterEach(() => {
	act(() => root.unmount());
	container.remove();
	vi.unstubAllGlobals();
});

async function openRegistrySearch(search: SearchState) {
	registry.search = search;
	act(() =>
		root.render(
			<CompanyPicker
				id="company"
				selectedName=""
				companies={[]}
				isInvalid={false}
				contactEmail="kontakt@example.com"
				onChange={vi.fn()}
			/>,
		),
	);
	await act(async () => container.querySelector("button")?.click());
	const newCompany = [...document.querySelectorAll("button")].find(
		(button) => button.textContent === companyPickerCopy.newCompany,
	);
	await act(async () => newCompany?.click());
	expect(document.querySelector("input")?.placeholder).toBe(companyPickerCopy.registrySearch);
}

const COMPANIES = [
	{ _id: "bezzqq1", name: "Norkart" },
	{ _id: "k57ab2", name: "Bekk" },
	{ _id: "k57ab3", name: "Navet x Bekk" },
	{ _id: "k57ab4", name: "Enkel Læring" },
] as unknown as readonly CompanyOption[];

async function searchCompanies(query: string) {
	act(() =>
		root.render(
			<CompanyPicker
				id="company"
				selectedName=""
				companies={COMPANIES}
				isInvalid={false}
				contactEmail="kontakt@example.com"
				onChange={vi.fn()}
			/>,
		),
	);
	await act(async () => container.querySelector("button")?.click());
	const input = document.querySelector("input");
	await act(async () => {
		Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, query);
		input?.dispatchEvent(new Event("input", { bubbles: true }));
	});
	return [...document.querySelectorAll('[role="option"]')].map((option) => option.textContent);
}

it.each([
	["", ["Norkart", "Bekk", "Navet x Bekk", "Enkel Læring"]],
	["be", ["Bekk", "Navet x Bekk"]],
	["bekk navet", ["Navet x Bekk"]],
	["LÆRING", ["Enkel Læring"]],
	["bezzqq", []],
	["k57", []],
])("company names for the search %j", async (query, names) => {
	expect(await searchCompanies(query)).toEqual(names);
	expect(document.body.textContent?.includes(companyPickerCopy.empty)).toBe(names.length === 0);
});

const findEmailLink = () => document.querySelector('a[href="mailto:kontakt@example.com"]');

it("asks companies without a registry hit to send an email", async () => {
	await openRegistrySearch({ status: "done", hits: [] });
	expect(findEmailLink()?.parentElement?.textContent).toBe(
		"Ingen treff i Enhetsregisteret. Har dere ikke norsk organisasjonsnummer? Send en e-post til kontakt@example.com",
	);
});

it("leaves the email out when the registry has a hit", async () => {
	await openRegistrySearch({
		status: "done",
		hits: [{ orgNumber: "923609016", name: "Testbedrift AS", organizationForm: "Aksjeselskap" }],
	});
	expect(document.body.textContent).toContain("Testbedrift AS");
	expect(findEmailLink()).toBeNull();
});
