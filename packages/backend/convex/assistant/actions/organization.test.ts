import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setupMember } from "../../../test/assistant";
import { runLive, setup } from "../../../test/fixtures";
import { internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";

const PHONE = "41234567";
const OLD_PHONE = "+4798765432";

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime("2026-12-29T10:00:00Z");
});
afterEach(() => vi.useRealTimers());

async function setupOrganization() {
	const { t } = await setup();
	const leader = await setupMember(t, {
		position: "Leder",
		role: "super-admin",
		firstName: "Lea",
	});
	const admin = await setupMember(t, { role: "admin", firstName: "Ada" });
	const kari = await setupMember(t, { firstName: "Kari" });
	const getMember = (userId: Id<"users">) =>
		runLive(t, async (ctx) => {
			const member = await ctx.db
				.query("internals")
				.withIndex("by_userId", (q) => q.eq("userId", userId))
				.unique();
			const position = member?.positionId && (await ctx.db.get(member.positionId));
			const rights = await ctx.db
				.query("accessRights")
				.withIndex("by_userId", (q) => q.eq("userId", userId))
				.first();
			return {
				contact: member?.contact,
				position: position ? position.name : "Intern",
				group: member?.groupId && (await ctx.db.get(member.groupId))?.name,
				role: rights?.role,
			};
		});
	const listGroups = () => runLive(t, (ctx) => ctx.db.query("internalGroups").collect());
	const listPositions = async () =>
		(await runLive(t, (ctx) => ctx.db.query("boardPositions").collect())).map(({ name }) => name);
	return { t, leader, admin, kari, getMember, listGroups, listPositions };
}

describe("contact information", () => {
	it("is changed by the person, without showing the old value", async () => {
		const { t, kari, getMember } = await setupOrganization();
		await t.run(async (ctx) => {
			const member = await ctx.db
				.query("internals")
				.withIndex("by_userId", (q) => q.eq("userId", kari._id))
				.unique();
			if (member) await ctx.db.patch(member._id, { contact: { phone: OLD_PHONE } });
		});
		const { card } = await kari.runAction("organization.updateContact", {
			field: "phone",
			value: PHONE,
		});
		expect(card?.changes).toEqual([{ label: "Telefon", to: PHONE }]);
		expect((await getMember(kari._id)).contact?.phone).toBe(`+47${PHONE}`);
	});

	it("is changed for others by an administrator only", async () => {
		const { admin, kari, leader, getMember } = await setupOrganization();
		const input = { person: "Kari", field: "privateEmail", value: "kari@example.test" };
		await admin.runAction("organization.updateContact", input);
		expect((await getMember(kari._id)).contact?.privateEmail).toBe("kari@example.test");
		expect(
			await kari.getProblem("organization.updateContact", { ...input, person: "Lea" }),
		).not.toBeNull();
		expect((await getMember(leader._id)).contact).toBeUndefined();
	});

	it("is refused when it is wrong, and in a channel", async () => {
		const { kari, getMember } = await setupOrganization();
		for (const input of [
			{ field: "phone", value: "12" },
			{ field: "birthDate", value: "2027-01-01" },
			{ field: "role", value: "admin" },
		])
			expect(await kari.getProblem("organization.updateContact", input)).not.toBeNull();
		expect(
			await kari.caller.mutation(internal.assistant.proposalDrafts.propose, {
				action: "organization.updateContact",
				input: { field: "phone", value: PHONE },
				isChannel: true,
			}),
		).toEqual({ problem: expect.stringContaining("direktemelding") });
		expect((await getMember(kari._id)).contact).toBeUndefined();
	});
});

describe("groups", () => {
	it("are created, given members and a leader, changed and removed", async () => {
		const { admin, kari, getMember, listGroups } = await setupOrganization();
		await admin.runAction("organization.createGroup", {
			name: "Kodegruppen",
			description: "Lager Bifrost",
			email: "kode@ifinavet.no",
			leader: "Ada",
		});
		await admin.runAction("organization.setGroup", { person: "Kari", group: "Kodegruppen" });
		expect(await getMember(kari._id)).toMatchObject({ group: "Kodegruppen" });
		expect(await admin.getProblem("organization.removeGroup", { group: "Kode" })).not.toBeNull();

		const { card } = await admin.runAction("organization.updateGroup", {
			group: "Kode",
			description: "",
			leader: "",
		});
		expect(card?.changes).toEqual([
			{ label: "Beskrivelse", from: "Lager Bifrost", to: "Ingen" },
			expect.objectContaining({ label: "Leder", to: "Ingen leder" }),
		]);
		expect(await listGroups()).toMatchObject([
			{ name: "Kodegruppen", description: "", email: "kode@ifinavet.no" },
		]);
		expect((await listGroups())[0]?.leader).toBeUndefined();

		await admin.runAction("organization.setGroup", { person: "Kari" });
		expect((await getMember(kari._id)).group).toBeUndefined();
		const { proposalId } = await admin.runAction("organization.removeGroup", { group: "Kode" });
		expect(await listGroups()).toEqual([]);
		await admin.undo(proposalId);
		expect(await listGroups()).toHaveLength(1);
	});

	it("can lose a description that says the same as an empty one", async () => {
		const { leader, listGroups } = await setupOrganization();
		await leader.runAction("organization.createGroup", { name: "Drift", description: "Ingen" });
		await leader.runAction("organization.updateGroup", { group: "Drift", description: "" });
		const group = (await listGroups()).find(({ name }) => name === "Drift");
		expect(group?.description || "").toBe("");
	});

	it.each([
		["organization.setGroup", { person: "Kari" }],
		["organization.createGroup", { name: "Ny" }],
		["organization.updateGroup", { group: "Ny" }],
		["organization.removeGroup", { group: "Ny" }],
	])("refuse %s from a regular internal", async (action, input) => {
		const { kari } = await setupOrganization();
		expect(await kari.getProblem(action, input)).toContain("ikke tilgang");
	});
});

describe("positions", () => {
	it("are given with access as administrator, and taken away with it", async () => {
		const { leader, kari, getMember } = await setupOrganization();
		await leader.runAction("organization.createPosition", { name: "Økonomiansvarlig" });
		const { card } = await leader.runAction("organization.assignPosition", {
			person: "Kari",
			position: "Økonomi",
		});
		expect(card?.changes).toEqual(
			expect.arrayContaining([
				{ label: "Verv", from: "Intern", to: "Økonomiansvarlig" },
				{ label: "Tilgang", to: "Blir administrator i Bifrost" },
			]),
		);
		expect(await getMember(kari._id)).toMatchObject({
			position: "Økonomiansvarlig",
			role: "admin",
		});
		expect(
			await leader.getProblem("organization.assignPosition", {
				person: "Kari",
				position: "Økonomi",
			}),
		).toContain("allerede er");
		await leader.runAction("organization.vacatePosition", { person: "Kari" });
		expect(await getMember(kari._id)).toMatchObject({ position: "Intern", role: "internal" });
	});

	it("are handed over, and the one who leaves loses the access", async () => {
		const { t, leader, kari, getMember } = await setupOrganization();
		const ola = await setupMember(t, { position: "Nestleder", role: "admin", firstName: "Ola" });
		const { card } = await leader.runAction("organization.assignPosition", {
			person: "Kari",
			position: "Nestleder",
			replaces: "Ola",
			termEndsOn: "2027-06-30",
		});
		expect(card?.changes).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ label: "Går av", to: expect.stringContaining("Ola") }),
				{ label: "Varer til", to: "onsdag 30. juni 2027" },
			]),
		);
		expect(await getMember(kari._id)).toMatchObject({ position: "Nestleder", role: "admin" });
		expect(await getMember(ola._id)).toMatchObject({ position: "Intern", role: "internal" });
		expect(
			await leader.getProblem("organization.assignPosition", {
				person: "Ola",
				position: "Nestleder",
				replaces: "Ada",
			}),
		).toContain("har ikke det vervet");
	});

	it("say that the user keeps the access when leaving a position", async () => {
		const { leader, kari, getMember } = await setupOrganization();
		const createCard = async (action: string, input: object) =>
			(await leader.get(await leader.createProposal(action, input as never)))?.card;
		const { position } = (await getMember(leader._id)) ?? {};
		const handover = await createCard("organization.assignPosition", {
			person: "Kari",
			position,
			replaces: "Lea",
		});
		expect(handover?.changes).toContainEqual({
			label: "Går av",
			to: expect.stringContaining("beholder tilgangen"),
		});
		const { card } = await leader.runAction("organization.vacatePosition", {
			person: "Lea",
		});
		expect(card?.changes).toContainEqual({
			label: "Etterpå",
			to: expect.stringContaining("samme tilgang"),
		});
		expect(await getMember(leader._id)).toMatchObject({ position: "Intern", role: "super-admin" });
		expect(await getMember(kari._id)).toMatchObject({ position: "Intern" });
	});

	it("keep the access of the person who already has more", async () => {
		const { t, leader, getMember } = await setupOrganization();
		const eva = await setupMember(t, { role: "super-admin", firstName: "Eva" });
		await leader.runAction("organization.createPosition", { name: "Sekretær" });
		await leader.runAction("organization.assignPosition", { person: "Eva", position: "Sekretær" });
		expect(await getMember(eva._id)).toMatchObject({ position: "Sekretær", role: "super-admin" });
	});

	it("are renamed and removed when nobody has them", async () => {
		const { leader, listPositions } = await setupOrganization();
		await leader.runAction("organization.createPosition", {
			name: "Festsjef",
			email: "fest@ifinavet.no",
		});
		const { card } = await leader.runAction("organization.updatePosition", {
			position: "Festsjef",
			name: "Sosialansvarlig",
			email: "",
		});
		expect(card?.changes).toEqual([
			{ label: "Navn", from: "Festsjef", to: "Sosialansvarlig" },
			{ label: "E-post", from: "fest@ifinavet.no", to: "Ingen" },
		]);
		const { proposalId } = await leader.runAction("organization.removePosition", {
			position: "Sosialansvarlig",
		});
		expect(await listPositions()).not.toContain("Sosialansvarlig");
		await leader.undo(proposalId);
		expect(await listPositions()).toContain("Sosialansvarlig");
		expect(
			await leader.getProblem("organization.removePosition", { position: "Leder" }),
		).not.toBeNull();
	});

	it.each([
		["organization.assignPosition", { person: "Kari", position: "Leder" }],
		["organization.vacatePosition", { person: "Lea" }],
		["organization.createPosition", { name: "Sjef" }],
		["organization.updatePosition", { position: "Leder", name: "Sjef" }],
		["organization.removePosition", { position: "Leder" }],
	])("refuse %s from everyone below super administrator", async (action, input) => {
		const { t, admin, kari, leader, getMember } = await setupOrganization();
		const chair = await setupMember(t, { position: "Leder", firstName: "Per" });
		for (const member of [admin, kari, chair])
			expect(await member.getProblem(action, input)).toContain("ikke tilgang");
		expect(await getMember(leader._id)).toMatchObject({ position: "Leder", role: "super-admin" });
	});
});
