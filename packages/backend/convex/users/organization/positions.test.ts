import { WEBSITE_POSITIONS } from "@workspace/shared/organization/position";
import { beforeEach, describe, expect, it } from "vitest";
import {
	asUser,
	getRefusalMessage,
	grantRole,
	insertInternal,
	insertPosition,
	insertUser,
	setup,
	type TestBackend,
	type TestUser,
} from "../../../test/fixtures";
import { api, internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { MAX_BOARD_POSITIONS } from "./positions";

const { deletions } = api;
const { former, mutations, positions, queries } = api.users.organization;

let t: TestBackend;
let superAdmin: TestUser;
let member: TestUser;
let memberId: Id<"internals">;

beforeEach(async () => {
	({ t } = await setup());
	superAdmin = await insertUser(t, "web@ifinavet.no");
	await grantRole(t, superAdmin._id, "super-admin");
	member = await insertUser(t, "per@ifinavet.no");
	await grantRole(t, member._id, "internal");
	memberId = await insertInternal(t, member._id, "Intern");
});

const save = (name: string, email = "", positionId?: Id<"boardPositions">) =>
	asUser(t, superAdmin).mutation(positions.save, { positionId, name, email });
const remove = (positionId: Id<"boardPositions">) =>
	asUser(t, superAdmin).mutation(positions.remove, { positionId });
const reorder = (positionIds: Id<"boardPositions">[]) =>
	asUser(t, superAdmin).mutation(positions.reorder, { positionIds });
const undo = (deletionId: Id<"deletions">) =>
	asUser(t, superAdmin).mutation(deletions.mutations.undo, { deletionId });
const loadPositionNames = async () =>
	(await asUser(t, superAdmin).query(positions.list, {})).map(({ name }) => name);
const appoint = (position: string) =>
	asUser(t, superAdmin).mutation(mutations.upsertBoardMember, {
		id: memberId,
		userId: member._id,
		position,
		group: "",
		role: "internal",
	});
const loadBoardEmails = async () =>
	(await t.query(queries.getTheBoard, {})).map(({ position, positionEmail }) => [
		position,
		positionEmail,
	]);

describe("access", () => {
	it.each(["admin", "editor", "internal"] as const)("is closed to %s", async (role) => {
		const positionId = await insertPosition(t, "Leder");
		const caller = await insertUser(t, `${role}@example.test`);
		await grantRole(t, caller._id, role);
		const client = asUser(t, caller);
		const calls = [
			client.query(positions.list, {}),
			client.mutation(positions.save, { name: "Nestleder", email: "" }),
			client.mutation(positions.save, { positionId, name: "Sjef", email: "" }),
			client.mutation(positions.reorder, { positionIds: [positionId] }),
			client.mutation(positions.remove, { positionId }),
		];
		for (const call of calls) expect(await getRefusalMessage(call)).toContain("Unauthorized");
		expect(await loadPositionNames()).toEqual(["Leder"]);
	});

	it("is closed without a login", async () => {
		await expect(t.query(positions.list, {})).rejects.toThrow();
		await expect(t.mutation(positions.save, { name: "Leder", email: "" })).rejects.toThrow();
	});
});

describe("names", () => {
	it("gives internals the names in order, but not students", async () => {
		await save("Nestleder");
		await save("Webansvarlig");
		const shown = await asUser(t, member).query(positions.names, {});
		expect(shown.filter((name) => name !== "Intern")).toEqual(["Nestleder", "Webansvarlig"]);
		const student = asUser(t, await insertUser(t, "student@example.com"));
		expect(await getRefusalMessage(student.query(positions.names, {}))).toContain("Unauthorized");
	});
});

describe("save", () => {
	it("adds positions last and trims them", async () => {
		await save("Leder");
		await save("  Økonomiansvarlig ", " okonomi@ifinavet.no ");
		expect(await asUser(t, superAdmin).query(positions.list, {})).toMatchObject([
			{ name: "Leder", rank: 1 },
			{ name: "Økonomiansvarlig", email: "okonomi@ifinavet.no", rank: 2 },
		]);
	});

	it.each([
		["an empty name", " ", "", "Skriv hva vervet heter."],
		["a long name", "x".repeat(101), "", "Høyst 100 tegn."],
		["the word for no position", "intern", "", "«Intern» er ikke et verv."],
		["a bad address", "Leder", "leder", "Skriv en gyldig e-postadresse."],
		["a taken name", "Nestleder", "", "Vervet «Nestleder» finnes allerede."],
	])("refuses %s", async (_what, name, email, message) => {
		await insertPosition(t, "Nestleder");
		expect(await getRefusalMessage(save(name, email))).toBe(message);
		expect(await loadPositionNames()).toEqual(["Nestleder"]);
	});

	it("refuses more than the limit", async () => {
		await t.run(async (ctx) => {
			for (let rank = 1; rank <= MAX_BOARD_POSITIONS; rank++)
				await ctx.db.insert("boardPositions", { name: `Verv ${rank}`, rank });
		});
		expect(await getRefusalMessage(save("Leder"))).toBe("Maksimalt antall verv er nådd.");
	});

	it("follows the holder", async () => {
		const positionId = await save("Promoansvarlig", "promo@ifinavet.no");
		await appoint("Promoansvarlig");
		await save("Promoteringsansvarlig", "", positionId);
		expect(await loadBoardEmails()).toEqual([["Promoteringsansvarlig", undefined]]);
	});

	it("refuses a deleted position", async () => {
		const positionId = await save("Leder");
		await remove(positionId);
		expect(await getRefusalMessage(save("Sjef", "", positionId))).toBe("Fant ikke vervet.");
	});
});

describe("website positions", () => {
	it.each(Object.values(WEBSITE_POSITIONS))("keeps the name of %s", async (name) => {
		const positionId = await save(name);
		expect(await getRefusalMessage(save("Noe annet", "", positionId))).toContain("ifinavet.no");
		expect(await getRefusalMessage(remove(positionId))).toContain("ifinavet.no");
		await save(name, "ny@ifinavet.no", positionId);
		await appoint(name);
		expect(await t.query(queries.getBoardMemberByPosition, { position: name })).toMatchObject({
			position: name,
			positionEmail: "ny@ifinavet.no",
		});
	});
});

describe("reorder", () => {
	it("sorts the board", async () => {
		const leader = await save("Leder");
		const deputy = await save("Nestleder");
		await appoint("Nestleder");
		const secondLeader = await insertUser(t, "ada@ifinavet.no");
		await insertInternal(t, secondLeader._id, "Leder", { positionId: leader });
		expect((await loadBoardEmails()).map(([name]) => name)).toEqual(["Leder", "Nestleder"]);
		await reorder([deputy, leader]);
		expect((await loadBoardEmails()).map(([name]) => name)).toEqual(["Nestleder", "Leder"]);
		expect(await loadPositionNames()).toEqual(["Nestleder", "Leder"]);
	});

	it("refuses a list that misses or repeats a position", async () => {
		const leader = await save("Leder");
		await save("Nestleder");
		for (const ids of [[], [leader], [leader, leader]])
			expect(await getRefusalMessage(reorder(ids))).toContain("nøyaktig én gang");
		expect(await loadPositionNames()).toEqual(["Leder", "Nestleder"]);
	});
});

describe("remove", () => {
	it("is refused while someone holds it", async () => {
		const positionId = await save("Leder");
		await appoint("Leder");
		expect(await getRefusalMessage(remove(positionId))).toContain("Fjern eller overfør");
		await asUser(t, superAdmin).mutation(mutations.vacatePosition, { id: memberId });
		await remove(positionId);
		expect(await loadPositionNames()).toEqual([]);
		expect(await remove(positionId)).toBeNull();
	});

	it("can be undone unless the name is taken", async () => {
		const receipt = await remove(await save("Leder"));
		if (!receipt) throw new Error("Expected the position to be deleted.");
		const newId = await save("Leder");
		expect(await getRefusalMessage(undo(receipt.deletionId))).toBe(
			"Vervet «Leder» finnes allerede.",
		);
		await save("Sjef", "", newId);
		await undo(receipt.deletionId);
		expect((await loadPositionNames()).sort()).toEqual(["Leder", "Sjef"]);
	});

	it("is undone before its removed holder comes back", async () => {
		const positionId = await save("Leder");
		await appoint("Leder");
		const removed = await asUser(t, superAdmin).mutation(mutations.removeInternal, {
			id: memberId,
		});
		const receipt = await remove(positionId);
		if (!receipt) throw new Error("Expected the position to be deleted.");
		expect(await getRefusalMessage(undo(removed.deletionId))).toBe(
			"Vervet «Leder» er slettet i mellomtiden. Gjenopprett det først.",
		);
		await undo(receipt.deletionId);
		await undo(removed.deletionId);
		expect(await loadBoardEmails()).toEqual([["Leder", undefined]]);
		expect(await asUser(t, superAdmin).query(former.list, {})).toEqual([]);
	});
});

describe("choosing a position", () => {
	it.each(["leder", "Intern", ""])("refuses «%s»", async (name) => {
		await save("Leder");
		expect(await getRefusalMessage(appoint(name))).toBe(
			`Vervet «${name}» finnes ikke. Legg det til under Verv først.`,
		);
		expect(await loadBoardEmails()).toEqual([]);
	});

	it("keeps address and order for the next holder when a term ends", async () => {
		await save("Leder", "leder@ifinavet.no");
		await appoint("Leder");
		await t.run((ctx) => ctx.db.patch(memberId, { termEndsOn: "2020-01-15" }));
		await t.mutation(internal.users.organization.mutations.vacateEndedTerms, {});
		expect(await loadBoardEmails()).toEqual([]);
		await appoint("Leder");
		expect(await loadBoardEmails()).toEqual([["Leder", "leder@ifinavet.no"]]);
	});
});

it("reserves the address of a vacant position", async () => {
	await save("Leder", "Leder@ifinavet.no");
	const { positionEmails } = await t.query(internal.iam.internal.directory, {});
	expect(positionEmails).toEqual(["leder@ifinavet.no"]);
});
