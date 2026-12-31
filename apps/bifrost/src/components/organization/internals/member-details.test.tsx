// @vitest-environment jsdom
import type { Id } from "@workspace/backend/convex/dataModel";
import { useMutation, useQuery } from "convex/react";
import { getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Viewer } from "./member-details";
import { MemberList } from "./member-list";
import type { ActiveMember, Member } from "./members";

vi.mock("convex/react", () => ({ useMutation: vi.fn(), useQuery: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const { captureException } = vi.hoisted(() => ({ captureException: vi.fn() }));

vi.mock("posthog-js/react", () => ({
	usePostHog: () => ({ capture: vi.fn(), captureException }),
}));

const MEMBER: Viewer = { isAdmin: false, isSuperAdmin: false };
const ADMIN: Viewer = { isAdmin: true, isSuperAdmin: false };
const SUPER_ADMIN: Viewer = { isAdmin: true, isSuperAdmin: true };

const per: ActiveMember = {
	_id: "internal1" as Id<"internals">,
	userId: "user1" as Id<"users">,
	pending: false,
	position: "Intern",
	group: "Web",
	positionEmail: undefined,
	rank: undefined,
	termStartsOn: undefined,
	termEndsOn: undefined,
	contact: { phone: "+4741234567", birthDate: "2002-02-28" },
	fullName: "Per Hansen",
	email: "per@ifinavet.no",
	uioEmail: "perha@uio.no",
	studyProgram: undefined,
	image: undefined,
	isSelf: false,
};

const onOpenChange = vi.fn();
const mutate = vi.fn(async (_name: string, _args: unknown): Promise<unknown> => null);
const writeText = vi.fn(async (_text: string) => undefined);

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
	Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
	vi.clearAllMocks();
	globalThis.ResizeObserver = class {
		observe() {}
		unobserve() {}
		disconnect() {}
	};
	window.matchMedia = vi.fn(() => ({
		addEventListener: vi.fn(),
		removeEventListener: vi.fn(),
	})) as never;
	Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
	vi.mocked(useMutation).mockImplementation(
		((reference: never) => (args: unknown) => mutate(getFunctionName(reference), args)) as never,
	);
	container = document.body.appendChild(document.createElement("div"));
	root = createRoot(container);
});

afterEach(() => {
	act(() => root.unmount());
	container.remove();
});

const show = (viewer: Viewer, member: Member) =>
	act(async () =>
		root.render(
			<MemberList
				members={[member]}
				openId={member._id}
				onOpenChange={onOpenChange}
				viewer={viewer}
			/>,
		),
	);

const open = (viewer: Viewer, overrides: Partial<ActiveMember> = {}) =>
	show(viewer, { ...per, ...overrides });

const listButtonLabels = (prefix: string) =>
	[...document.querySelectorAll("button")]
		.map(({ ariaLabel, textContent }) => ariaLabel ?? textContent ?? "")
		.filter((label) => label.startsWith(prefix));

const click = (label: string) =>
	act(async () => document.querySelector<HTMLElement>(`button[aria-label="${label}"]`)?.click());

const press = (text: string) =>
	act(async () =>
		[...document.querySelectorAll("button")]
			.find(({ textContent }) => textContent === text)
			?.click(),
	);

async function choose(label: string, option?: string) {
	const trigger = document.querySelector(`button[role="combobox"][aria-label="${label}"]`);
	await act(async () => {
		trigger?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
	});
	const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
	const selectedOption = options.find(({ textContent }) => textContent === option);
	await act(async () => {
		selectedOption?.focus();
		selectedOption?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
	});
	return options.map(({ textContent }) => textContent);
}

async function type(label: string, value: string) {
	const input = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
	if (!input) throw new Error(`Expected an input for ${label}.`);
	await act(async () => {
		Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
		input.dispatchEvent(new Event("input", { bubbles: true }));
	});
}

const CONTACT_EDITS = [
	"Rediger telefon",
	"Rediger fødselsdato",
	"Rediger privat e-post",
	"Rediger uio-kortnummer",
];

describe("MemberDetails", () => {
	it.each([
		["a member on others", MEMBER, {}, []],
		["a member on themselves", MEMBER, { isSelf: true }, CONTACT_EDITS],
		["an admin on others", ADMIN, { role: "internal" }, [...CONTACT_EDITS, "Rediger gruppe"]],
		[
			"a super-admin on the board",
			SUPER_ADMIN,
			{ role: "admin", position: "Leder", group: "Styret" },
			[
				"Rediger telefon",
				"Rediger fødselsdato",
				"Rediger privat e-post",
				"Rediger uio-kortnummer",
				"Rediger verv",
				"Rediger verv til",
				"Rediger gruppe",
				"Rediger tilgangsrolle",
			],
		],
	] as const)("offers the right edits to %s", async (_name, viewer, overrides, expected) => {
		await open(viewer, overrides);
		expect(listButtonLabels("Rediger")).toEqual(expected);
	});

	it.each([
		["a member", MEMBER, {}, false],
		["an admin", ADMIN, { role: "internal" }, true],
		["an admin on another admin", ADMIN, { role: "admin" }, false],
		["a super-admin on an admin", SUPER_ADMIN, { role: "admin" }, true],
		["a super-admin on the board", SUPER_ADMIN, { role: "admin", position: "Leder" }, false],
		["a super-admin on themselves", SUPER_ADMIN, { role: "super-admin", isSelf: true }, false],
	] as const)("lets %s remove: %#", async (_name, viewer, overrides, expected) => {
		await open(viewer, overrides);
		expect(listButtonLabels("Fjern medlem").length > 0).toBe(expected);
	});

	it("only edits contact details before the first sign-in", async () => {
		const pending: Member = {
			_id: "account1" as Id<"memberAccounts">,
			pending: true,
			position: "Intern",
			group: "Web",
			contact: {},
			fullName: "Kari Ny",
			email: "kari@ifinavet.no",
			uioEmail: undefined,
			studyProgram: undefined,
		};
		await show(SUPER_ADMIN, pending);
		expect(listButtonLabels("Rediger")).toEqual(CONTACT_EDITS);
		expect(listButtonLabels("Fjern medlem")).toEqual([]);
		expect(container.textContent).toContain("Har ikke logget inn ennå");

		await show(MEMBER, pending);
		expect(listButtonLabels("Rediger")).toEqual([]);
	});

	it("shows changes and puts an old value back", async () => {
		vi.mocked(useQuery).mockReturnValue([
			{
				field: "phone",
				before: "+4790000000",
				after: "+4741234567",
				changedBy: "Ada",
				changedAt: 0,
			},
		]);
		await open(ADMIN, { role: "internal" });
		await press("Endringer");
		await click("Hent tilbake telefon 900 00 000");
		expect(mutate.mock.calls).toEqual([
			[
				"users/organization/contact:save",
				{ memberId: "internal1", field: "phone", value: "+4790000000" },
			],
		]);
	});

	it.each([
		["joined", undefined, "true", "Lagt til i Bifrost"],
		["group", "Web", undefined, "Gruppe: Web Uten gruppe"],
		["position", "Intern", "Leder", "Fikk vervet Leder"],
		["position", "Leder", "Intern", "Er ikke lenger Leder"],
		["position", "Leder", "Nestleder", "Verv: Leder Nestleder"],
		["termEndsOn", undefined, "2028-01-15", "Verv til: Uten sluttdato 15.01.2028"],
		["positionEmail", undefined, "leder@ifinavet.no", "Verv-e-post: Mangler leder@ifinavet.no"],
		["role", undefined, "admin", "Tilgangsrolle: Ingen administrator"],
		["semesterPlanAccess", undefined, "true", "Tilgang til semesterplanen: Nei Ja"],
		["uioEmail", undefined, "perha@uio.no", "UiO-e-post: Mangler perha@uio.no"],
	] as const)("describes a %s change", async (field, before, after, expected) => {
		vi.mocked(useQuery).mockReturnValue([{ field, before, after, changedBy: "Ada", changedAt: 0 }]);
		await open(ADMIN, { role: "internal" });
		await press("Endringer");
		expect(container.querySelector("ul ul li p, ul div ul li p")?.textContent).toBe(expected);
	});

	it.each([
		["a known", "2027-01-15", true],
		["an unknown", undefined, false],
	] as const)("handles %s start date", async (_name, startDate, expected) => {
		await open(SUPER_ADMIN, { position: "Leder", termStartsOn: startDate });
		expect(container.textContent?.includes("Verv fra15.01.2027")).toBe(expected);
		expect(listButtonLabels("Rediger verv fra")).toEqual([]);
	});

	it("shows one entry for changes made together", async () => {
		const together = { changedBy: "Ada", changedAt: 0 };
		vi.mocked(useQuery).mockReturnValue([
			{ ...together, field: "role", before: "internal", after: "admin" },
			{ ...together, field: "group", before: "Web", after: "Styret" },
			{ ...together, field: "position", before: "Intern", after: "Leder" },
			{ field: "joined", after: "true", changedAt: -1 },
		]);
		await open(SUPER_ADMIN, { position: "Leder" });
		await press("Endringer");
		const entries = [...container.querySelectorAll("ul ul li, ul div ul li")].map((entry) =>
			[...entry.querySelectorAll("p")].map(({ textContent }) => textContent),
		);
		expect(entries).toEqual([
			[
				"Fikk vervet Leder",
				"Gruppe: Web Styret",
				"Tilgangsrolle: intern administrator",
				"Ada, 1. jan. 1970",
			],
			["Lagt til i Bifrost", "1. jan. 1970"],
		]);
		expect(listButtonLabels("Hent tilbake")).toEqual([]);
	});

	it.each([
		["an admin", ADMIN, {}, true],
		["an admin on the board", ADMIN, { position: "Leder" }, false],
		["a super-admin on the board", SUPER_ADMIN, { position: "Leder" }, true],
		["a member on themselves", MEMBER, { isSelf: true }, false],
	] as const)("lets %s put an old group back: %#", async (_name, viewer, overrides, expected) => {
		vi.mocked(useQuery).mockReturnValue([
			{ field: "group", before: "Bedrift", after: "Web", changedBy: "Ada", changedAt: 0 },
		]);
		await open(viewer, overrides);
		await press("Endringer");
		await click("Hent tilbake gruppe Bedrift");
		expect(mutate.mock.calls).toEqual(
			expected
				? [["users/organization/mutations:updateInternal", { id: "internal1", group: "Bedrift" }]]
				: [],
		);
	});

	it.each([
		["a member on others", MEMBER, {}, false],
		["a member on themselves", MEMBER, { isSelf: true }, true],
		["an admin on others", ADMIN, {}, true],
	] as const)("lets %s see changes: %#", async (_name, viewer, overrides, expected) => {
		await open(viewer, overrides);
		expect(listButtonLabels("Endringer").length > 0).toBe(expected);
	});

	it.each([
		["an admin on a board member", ADMIN, { role: "admin", position: "Leder" }, 1],
		["a member on themselves", MEMBER, { isSelf: true }, 0],
	] as const)("adding a UiO address: %s", async (_case, viewer, overrides, count) => {
		await open(viewer, { ...overrides, uioEmail: undefined });
		expect(listButtonLabels("Rediger uio-e-post")).toHaveLength(count);
	});

	it("hides roles and account status from members", async () => {
		await open(MEMBER);
		const text = container.textContent;
		expect(text).not.toContain("Tilgangsrolle");
		expect(text).not.toContain("Google Workspace");
	});

	it("copies a value and links the number", async () => {
		await open(MEMBER);
		await click("Kopier telefon");
		await click("Kopier fødselsdato");
		expect(writeText.mock.calls).toEqual([["41234567"], ["28.02.2002"]]);
		expect(document.querySelector('a[href="tel:+4741234567"]')?.textContent).toBe("412 34 567");
	});

	it("offers no copy for a missing value", async () => {
		await open(MEMBER);
		expect(listButtonLabels("Kopier privat e-post")).toEqual([]);
	});

	it("edits in place and saves one field", async () => {
		await open(ADMIN, { role: "internal" });
		await click("Rediger telefon");
		expect(document.querySelector<HTMLInputElement>('input[aria-label="Telefon"]')?.value).toBe(
			"412 34 567",
		);
		await type("Telefon", "900 00 000");
		await click("Lagre telefon");

		expect(mutate.mock.calls).toEqual([
			[
				"users/organization/contact:save",
				{ memberId: "internal1", field: "phone", value: "900 00 000" },
			],
		]);
		expect(document.querySelector('input[aria-label="Telefon"]')).toBeNull();
	});

	it("explains a bad value and sends nothing", async () => {
		await open(ADMIN, { role: "internal" });
		await click("Rediger telefon");
		await type("Telefon", "123");
		await click("Lagre telefon");

		expect(document.querySelector('[role="alert"]')?.textContent).toBe(
			"Skriv åtte siffer, eller begynn med + og landkode.",
		);
		expect(mutate).not.toHaveBeenCalled();
	});

	it("clears a field with a blank value", async () => {
		await open(ADMIN, { role: "internal" });
		await click("Rediger fødselsdato");
		await type("Fødselsdato", "");
		await click("Lagre fødselsdato");
		expect(mutate.mock.calls[0]?.[1]).toMatchObject({ field: "birthDate", value: "" });
	});

	it.each([
		["an address", "leder@ifinavet.no", ["Kopier verv-e-post"]],
		["no address", undefined, []],
	])("shows a position with %s and leaves editing to Verv", async (_name, positionEmail, copy) => {
		await open(SUPER_ADMIN, { position: "Leder", positionEmail });
		expect(listButtonLabels("Kopier verv-e-post")).toEqual(copy);
		expect(listButtonLabels("Rediger verv-e-post")).toEqual([]);
	});

	it("edits one part of a position and keeps the rest", async () => {
		Element.prototype.scrollIntoView = vi.fn();
		vi.mocked(useQuery).mockReturnValue([{ name: "Leder" }, { name: "Nestleder" }]);
		await open(SUPER_ADMIN, { role: "editor", position: "Leder", group: "Styret" });
		await click("Rediger verv");
		expect(document.querySelector('input[aria-label="Verv"]')).toBeNull();
		expect(await choose("Verv", "Nestleder")).toEqual(["Leder", "Nestleder"]);
		await click("Lagre verv");
		expect(mutate.mock.calls).toEqual([
			[
				"users/organization/mutations:upsertBoardMember",
				{
					id: "internal1",
					userId: "user1",
					position: "Nestleder",
					group: "Styret",
					role: "editor",
				},
			],
		]);
	});

	describe("choosing a group", () => {
		beforeEach(() => {
			Element.prototype.scrollIntoView = vi.fn();
			vi.mocked(useQuery).mockReturnValue([{ name: "Bedrift" }, { name: "Web" }]);
		});

		it.each([
			["another group", "Bedrift", "Bedrift"],
			["no group", "Uten gruppe", ""],
		])("saves %s for a member", async (_name, option, group) => {
			await open(ADMIN, { role: "internal" });
			await click("Rediger gruppe");
			expect(document.querySelector('input[aria-label="Gruppe"]')).toBeNull();
			expect(await choose("Gruppe", option)).toEqual(["Uten gruppe", "Bedrift", "Web"]);
			await click("Lagre gruppe");
			expect(mutate.mock.calls).toEqual([
				["users/organization/mutations:updateInternal", { id: "internal1", group }],
			]);
		});

		it("keeps the position when a board member changes group", async () => {
			await open(SUPER_ADMIN, { role: "admin", position: "Leder", group: "Ledergruppen" });
			await click("Rediger gruppe");
			expect(await choose("Gruppe", "Web")).toEqual(["Bedrift", "Web"]);
			await click("Lagre gruppe");
			expect(mutate.mock.calls[0]?.[1]).toMatchObject({ position: "Leder", group: "Web" });
		});

		it("says where to add the first group", async () => {
			vi.mocked(useQuery).mockReturnValue([]);
			await open(SUPER_ADMIN, { role: "admin", position: "Leder" });
			await click("Rediger gruppe");
			await choose("Gruppe");
			expect(document.body.textContent).toContain("Legg til en arbeidsgruppe under Grupper først.");
		});
	});

	it("extends a term and refuses a past date", async () => {
		await open(SUPER_ADMIN, {
			role: "admin",
			position: "Leder",
			group: "Styret",
			termEndsOn: "2999-01-15",
		});
		expect(container.textContent).toContain("15.01.2999");
		await click("Rediger verv til");
		await type("Verv til", "2020-01-15");
		await click("Lagre verv til");
		expect(document.querySelector('[role="alert"]')?.textContent).toBe("Velg en dato frem i tid.");
		expect(mutate).not.toHaveBeenCalled();

		await type("Verv til", "2999-06-15");
		await click("Lagre verv til");
		expect(mutate.mock.calls[0]?.[1]).toMatchObject({
			id: "internal1",
			userId: "user1",
			position: "Leder",
			termEndsOn: "2999-06-15",
		});
	});

	it.each([
		["an admin on the board", ADMIN, "Leder", true],
		["an admin on others", ADMIN, "Intern", false],
		["a member on the board", MEMBER, "Leder", false],
	] as const)("shows %s the end date: %#", async (_name, viewer, position, expected) => {
		await open(viewer, { position });
		expect(container.textContent?.includes("Uten sluttdato")).toBe(expected);
		expect(listButtonLabels("Rediger verv til")).toEqual([]);
	});

	it.each([
		["a super-admin on the board", SUPER_ADMIN, "Leder", true],
		["a super-admin on others", SUPER_ADMIN, "Intern", false],
		["an admin on the board", ADMIN, "Leder", false],
	] as const)("lets %s transfer a position: %#", async (_name, viewer, position, expected) => {
		await open(viewer, { role: "admin", position });
		expect(listButtonLabels("Overfør vervet").length > 0).toBe(expected);
	});

	it.each([
		["the field", 'input[aria-label="Telefon"]'],
		["the save button", 'button[aria-label="Lagre telefon"]'],
		["the cancel button", 'button[aria-label="Avbryt"]'],
	])("closes only the editor on Escape in %s", async (_where, selector) => {
		await open(ADMIN, { role: "internal" });
		await click("Rediger telefon");
		await act(async () => {
			document
				.querySelector(selector)
				?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		});

		expect(document.querySelector('input[aria-label="Telefon"]')).toBeNull();
		expect(onOpenChange).not.toHaveBeenCalled();
		expect(mutate).not.toHaveBeenCalled();
	});

	it("opens and closes from the row", async () => {
		await open(MEMBER);
		const toggle = () => document.querySelector<HTMLButtonElement>("button[aria-expanded]");
		expect(toggle()?.getAttribute("aria-expanded")).toBe("true");
		await act(async () => toggle()?.click());
		expect(onOpenChange).toHaveBeenLastCalledWith(undefined);

		await act(async () =>
			root.render(
				<MemberList
					members={[per]}
					openId={undefined}
					onOpenChange={onOpenChange}
					viewer={MEMBER}
				/>,
			),
		);
		expect(toggle()?.getAttribute("aria-expanded")).toBe("false");
		expect(listButtonLabels("Kopier")).toEqual([]);
		await act(async () => toggle()?.click());
		expect(onOpenChange).toHaveBeenLastCalledWith("internal1");
	});

	it.each([
		["Overfør vervet", true],
		["Fjern fra styret", false],
	])("explains the default term in %s", async (trigger, expected) => {
		await open(SUPER_ADMIN, { role: "admin", position: "Leder", group: "Styret" });
		await press(trigger);
		expect(container.textContent).toContain("Per Hansen blir vanlig medlem uten gruppe.");
		expect(
			container.textContent?.includes(
				"Dette er bare standardperioden, omtrent ett år (2 semestre). Den kan gjøres kortere eller lengre under «Verv til» etterpå.",
			),
		).toBe(expected);
	});

	it.each([
		["Overfør vervet", "Velg et medlem..."],
		["Fjern fra styret", "Avbryt"],
	])("moves focus into %s and back", async (trigger, first) => {
		await open(SUPER_ADMIN, { role: "admin", position: "Leder", group: "Styret" });
		await press(trigger);
		expect(document.activeElement?.textContent).toBe(first);
		await press("Avbryt");
		expect(document.activeElement?.textContent).toBe(trigger);
	});

	it("keeps the editor open when saving fails", async () => {
		mutate.mockRejectedValueOnce(new ConvexError("Fant ikke det interne medlemmet."));
		await open(ADMIN, { role: "internal" });
		await click("Rediger telefon");
		await type("Telefon", "900 00 000");
		await click("Lagre telefon");

		expect(toast.error).toHaveBeenCalledWith("Kunne ikke lagre telefon", {
			description: "Fant ikke det interne medlemmet.",
		});
		expect(document.querySelector('input[aria-label="Telefon"]')).not.toBeNull();
	});

	it("sends the thrown error to PostHog without personal details when removal fails", async () => {
		const removalError = new ConvexError("Fant ikke det interne medlemmet.");
		mutate.mockRejectedValueOnce(removalError);
		await open(ADMIN, { role: "internal" });
		await press("Fjern medlem");
		await press("Fjern");

		const [error, properties] = captureException.mock.lastCall ?? [];
		expect(error).toBe(removalError);
		expect(properties).toStrictEqual({
			site: "bifrost",
			error_name: "delete-internal-member-error",
			internalId: "internal1",
		});
	});

	it.each([
		["super-admin", "superadministrator"],
		["admin", "administrator"],
		["editor", "redaktør"],
		["internal", "intern"],
	] as const)("shows the role %s as %s", async (role, label) => {
		await open(SUPER_ADMIN, { role });
		expect(container.textContent).toContain(`Tilgangsrolle${label}`);
	});

	it("saves the role behind a Norwegian label", async () => {
		await open(SUPER_ADMIN, { role: "internal" });
		await click("Rediger tilgangsrolle");
		expect(await choose("Tilgangsrolle", "redaktør")).toEqual([
			"superadministrator",
			"administrator",
			"redaktør",
			"intern",
		]);
		await click("Lagre tilgangsrolle");
		expect(mutate.mock.lastCall?.[1]).toMatchObject({ role: "editor" });
	});
});
