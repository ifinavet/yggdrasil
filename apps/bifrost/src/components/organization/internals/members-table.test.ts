import type { Id } from "@workspace/backend/convex/dataModel";
import { describe, expect, it } from "vitest";
import type { ActiveMember } from "./members";
import { buildMembersTable } from "./members-table";

const createMember = (fullName: string, fields: Partial<ActiveMember> = {}): ActiveMember => ({
	_id: fullName as Id<"internals">,
	userId: fullName as Id<"users">,
	pending: false,
	position: "Intern",
	group: "Web",
	positionEmail: undefined,
	rank: undefined,
	termStartsOn: undefined,
	termEndsOn: undefined,
	contact: {},
	fullName,
	email: "navn@ifinavet.no",
	uioEmail: undefined,
	studyProgram: undefined,
	image: undefined,
	isSelf: false,
	...fields,
});

const splitTableRows = (members: readonly ActiveMember[]) =>
	buildMembersTable(members)
		.split("\n")
		.map((row) => row.split("\t"));

describe("buildMembersTable", () => {
	it("has the columns and blocks of the sheet", () => {
		const headings = [
			"Navn",
			"Linje",
			"TLF",
			"UiO-epost",
			"Privat epost",
			"Navet-epost",
			"Fødselsdato",
			"UiO kortnummer",
		];
		expect(
			splitTableRows([
				createMember("Per"),
				createMember("Ada", {
					position: "Leder",
					group: "Styret",
					uioEmail: "ada@uio.no",
					studyProgram: "Digital økonomi",
					contact: {
						phone: "+4741234567",
						birthDate: "2002-02-28",
						privateEmail: "ada@privat.example",
						cardNumber: "UBO 0000013",
					},
				}),
				createMember("Bo", { group: "Bedrift" }),
			]),
		).toEqual([
			["", ...headings],
			[
				"Leder",
				"Ada",
				"Digital økonomi",
				"412 34 567",
				"ada@uio.no",
				"ada@privat.example",
				"navn@ifinavet.no",
				"28.02.2002",
				"UBO 0000013",
			],
			[""],
			["Arbeidsgruppe", ...headings],
			["Bedrift", "Bo", "", "", "", "", "navn@ifinavet.no", "", ""],
			[""],
			["Web", "Per", "", "", "", "", "navn@ifinavet.no", "", ""],
		]);
	});

	it.each([
		["leading zeros", "0012345", "'0012345"],
		["a formula", '=IMPORTXML("x")', `'=IMPORTXML("x")`],
		["tabs and line breaks", "UBO\t1\n2", "UBO 1 2"],
		["a plain number", "1234567", "1234567"],
	])("keeps %s in one text cell", (_case, cardNumber, expected) => {
		expect(splitTableRows([createMember("Per", { contact: { cardNumber } })])[1]?.at(-1)).toBe(
			expected,
		);
	});

	it("keeps the plus of a foreign number", () => {
		expect(
			splitTableRows([createMember("Per", { contact: { phone: "+46701234567" } })])[1]?.[3],
		).toMatch(/^'\+46/);
	});

	it("is empty without members", () => {
		expect(buildMembersTable([])).toBe("");
	});
});
