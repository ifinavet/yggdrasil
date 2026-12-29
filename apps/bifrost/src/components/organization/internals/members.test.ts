import type { Id } from "@workspace/backend/convex/dataModel";
import { describe, expect, it } from "vitest";
import { type ActiveMember, filterMembers, getMemberTitle, groupMembers } from "./members";

function createMember(fullName: string, overrides: Partial<ActiveMember> = {}): ActiveMember {
	return {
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
		email: `${fullName.toLowerCase().replaceAll(" ", ".")}@ifinavet.no`,
		uioEmail: undefined,
		studyProgram: undefined,
		image: undefined,
		isSelf: false,
		...overrides,
	};
}

const members = [
	createMember("Åse Vik"),
	createMember("Per Hansen", {
		uioEmail: "perha@uio.no",
		contact: { phone: "+4741234567", privateEmail: "per@privat.example" },
	}),
	createMember("Kari Moe", { group: "Bedrift" }),
	createMember("Ida Uten", { group: " " }),
	createMember("Ola Berg", { position: "Nestleder", group: "Styret", rank: 2 }),
	createMember("Liv Dahl", { position: "Leder", group: "Styret", rank: 1 }),
	createMember("Bo Sist", { position: "Webansvarlig", group: "Webgruppen" }),
	createMember("Ann Først", { position: "Revisor", group: "Styret" }),
];

const listMatchingNames = (query: string) =>
	filterMembers(members, query).map(({ fullName }) => fullName);

describe("filterMembers", () => {
	it.each([
		["hansen per", ["Per Hansen"]],
		["KARI@", []],
		["kari.moe@ifinavet", ["Kari Moe"]],
		["perha@uio", ["Per Hansen"]],
		["per@privat", ["Per Hansen"]],
		["412 34 567", ["Per Hansen"]],
		["41234567", ["Per Hansen"]],
		["nestleder", ["Ola Berg"]],
		["bedrift", ["Kari Moe"]],
		["styret", ["Ola Berg", "Liv Dahl", "Bo Sist", "Ann Først"]],
		["Per Hanssen", []],
	])("finds %j", (query, expected) => {
		expect(listMatchingNames(query)).toEqual(expected);
	});

	it("keeps everyone for a blank query", () => {
		expect(listMatchingNames("  ")).toHaveLength(members.length);
	});
});

describe("groupMembers", () => {
	it("puts the board first by rank, then groups and names in Norwegian order", () => {
		const sections = groupMembers(members).map((section) => [
			section.name,
			section.members.map(({ fullName }) => fullName),
		]);
		expect(sections).toEqual([
			["Styret", ["Liv Dahl", "Ola Berg", "Ann Først", "Bo Sist"]],
			["Bedrift", ["Kari Moe"]],
			["Web", ["Per Hansen", "Åse Vik"]],
			["Uten gruppe", ["Ida Uten"]],
		]);
	});
});

describe("getMemberTitle", () => {
	it("is the position on the board and the group elsewhere", () => {
		expect(getMemberTitle({ position: "Leder", group: "Styret" })).toBe("Leder");
		expect(getMemberTitle({ position: "Intern", group: "Web" })).toBe("Web");
	});
});
