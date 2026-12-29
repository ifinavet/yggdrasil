import { CONTACT_FIELDS, type ContactField } from "@workspace/shared/organization/contact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	getRefusalMessage,
	grantRole,
	HOUR_IN_MS,
	insertInternal,
	insertPosition,
	insertUser,
	runLive,
	setup,
	type TestBackend,
	type TestUser,
} from "../../../test/fixtures";
import { api } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import type { AccessRole } from "../../auth/accessRights";

const { contact, queries } = api.users.organization;

let t: TestBackend;
let member: TestUser;
let memberId: Id<"internals">;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(new Date("2027-02-01T12:00:00Z"));
	({ t } = await setup());
	member = await insertUser(t, "per@ifinavet.no", { firstName: "Per", lastName: "Hansen" });
	await grantRole(t, member._id, "internal");
	memberId = await insertInternal(t, member._id, "Intern");
});

afterEach(() => vi.useRealTimers());

async function insertColleague(role: AccessRole) {
	const user = await insertUser(t, `${role}@ifinavet.no`);
	await grantRole(t, user._id, role);
	await insertInternal(t, user._id, "Intern");
	return user;
}

const save = (caller: TestUser, field: ContactField, value: string) =>
	asUser(t, caller).mutation(contact.save, { memberId, field, value });

const loadSavedContact = async () => (await runLive(t, (ctx) => ctx.db.get(memberId)))?.contact;

describe("contact.save", () => {
	it.each([
		["phone", "412 34 567", "+4741234567"],
		["phone", "+47 41234567", "+4741234567"],
		["phone", "0046 70 123 45 67", "+46701234567"],
		["birthDate", "2002-02-28", "2002-02-28"],
		["privateEmail", " Per@Privat.Example ", "per@privat.example"],
		["cardNumber", " UBO 0000013 ", "UBO 0000013"],
		["cardNumber", "000000.01.0000013", "000000010000013"],
		["cardNumber", ". UBO 0000013 .", "UBO 0000013"],
	] as const)("stores %s %j as %j", async (field, value, expected) => {
		await save(member, field, value);
		expect(await loadSavedContact()).toEqual({ [field]: expected });
	});

	it.each([
		["phone", "1234567"],
		["phone", "ring meg"],
		["phone", "4741234567"],
		["birthDate", "2002-02-30"],
		["birthDate", "2027-02-02"],
		["birthDate", "1899-12-31"],
		["birthDate", "28.02.2002"],
		["privateEmail", "per@"],
		["cardNumber", "12"],
		["cardNumber", "1.2.3."],
		["cardNumber", ".    ."],
		["cardNumber", "<script>"],
	] as const)("refuses %s %j", async (field, value) => {
		await expect(save(member, field, value)).rejects.toThrow();
		expect(await loadSavedContact()).toBeUndefined();
	});

	it("changes one field at a time and clears it with a blank value", async () => {
		await save(member, "phone", "41234567");
		await save(member, "birthDate", "2002-02-28");
		await save(member, "phone", " ");
		expect(await loadSavedContact()).toEqual({ birthDate: "2002-02-28" });
	});

	it.each(["admin", "super-admin"] as const)("lets %s edit others", async (role) => {
		await save(await insertColleague(role), "phone", "41234567");
		expect(await loadSavedContact()).toEqual({ phone: "+4741234567" });
	});

	it.each(["internal", "editor"] as const)("stops %s from editing others", async (role) => {
		const caller = await insertColleague(role);
		for (const field of CONTACT_FIELDS) {
			expect(await getRefusalMessage(save(caller, field, ""))).toContain("Unauthorized");
		}
	});

	it("stops outsiders", async () => {
		const student = await insertUser(t, "student@uio.no");
		expect(await getRefusalMessage(save(student, "phone", "41234567"))).toContain("Unauthorized");
		await expect(
			t.mutation(contact.save, { memberId, field: "phone", value: "41234567" }),
		).rejects.toThrow();
		expect(await loadSavedContact()).toBeUndefined();
	});

	it("lets a member edit through their linked UiO login", async () => {
		const student = await insertUser(t, "perha@uio.no");
		await t.run((ctx) =>
			ctx.db.insert("memberAccounts", {
				workspaceEmail: "per@ifinavet.no",
				uioEmail: "perha@uio.no",
				firstName: "Per",
				lastName: "Hansen",
				stage: "active",
				google: "existing",
				userId: member._id,
				updatedAt: 0,
			}),
		);
		await save(student, "phone", "41234567");
		expect(await loadSavedContact()).toEqual({ phone: "+4741234567" });
		const list = await asUser(t, student).query(queries.getAllInternals, {});
		expect(list.map(({ isSelf }) => isSelf)).toEqual([true]);
	});
});

describe("reading contact details", () => {
	it("shows them to every internal, with roles and accounts for admins only", async () => {
		await save(member, "phone", "41234567");
		const admin = await insertColleague("admin");

		const [forMember, forAdmin] = await Promise.all(
			[member, admin].map(async (caller) => {
				const list = await asUser(t, caller).query(queries.getAllInternals, {});
				return list.find(({ _id }) => _id === memberId);
			}),
		);

		expect(forMember).toMatchObject({ contact: { phone: "+4741234567" }, isSelf: true });
		expect(forMember).not.toHaveProperty("role");
		expect(forMember).not.toHaveProperty("connections");
		expect(forAdmin).toMatchObject({
			contact: { phone: "+4741234567" },
			isSelf: false,
			role: "internal",
			connections: null,
		});
	});

	it("stops outsiders", async () => {
		const student = await insertUser(t, "student@uio.no");
		await expect(asUser(t, student).query(queries.getAllInternals, {})).rejects.toThrow();
		await expect(t.query(queries.getAllInternals, {})).rejects.toThrow();
	});

	it.each(["workspace", "uio"] as const)(
		"finds the study programme of the %s user",
		async (kind) => {
			await t.run((ctx) =>
				ctx.db.insert("memberAccounts", {
					workspaceEmail: "per@ifinavet.no",
					uioEmail: "perha@uio.no",
					firstName: "Per",
					lastName: "Hansen",
					stage: "active",
					google: "existing",
					userId: member._id,
					updatedAt: 0,
				}),
			);
			const owner = kind === "uio" ? await insertUser(t, "perha@uio.no") : member;
			await t.run((ctx) =>
				ctx.db.insert("students", {
					userId: owner._id,
					studyProgram: "Digital økonomi og ledelse",
					year: 2,
					degree: "Bachelor",
				}),
			);
			const [row] = await asUser(t, member).query(queries.getAllInternals, {});
			expect(row?.studyProgram).toBe("Digital økonomi og ledelse");
		},
	);

	it("keeps them out of the public board and the member pickers", async () => {
		await save(member, "phone", "41234567");
		const positionId = await insertPosition(t, "Leder");
		await t.run((ctx) => ctx.db.patch(memberId, { positionId }));
		const results = await Promise.all([
			t.query(queries.getTheBoard, {}),
			t.query(queries.getBoardMemberByPosition, { position: "Leder" }),
			asUser(t, member).query(queries.getAll, {}),
		]);
		expect(JSON.stringify(results)).not.toContain("41234567");
	});
});

describe("contact.history", () => {
	beforeEach(() => vi.advanceTimersByTime(HOUR_IN_MS));

	const loadContactHistory = (caller: TestUser) =>
		asUser(t, caller).query(contact.history, { memberId });

	it("lists who changed what, newest first", async () => {
		const admin = await insertColleague("admin");
		await save(member, "phone", "41234567");
		await save(member, "phone", "412 34 567");
		await save(admin, "birthDate", "2002-02-28");
		await save(admin, "phone", "");

		const changes = await loadContactHistory(member);
		expect(changes.map(({ field, before, after }) => [field, before, after])).toEqual([
			["phone", "+4741234567", undefined],
			["birthDate", undefined, "2002-02-28"],
			["phone", undefined, "+4741234567"],
			["joined", undefined, "true"],
		]);
		expect(changes[2]?.changedBy).toBe("Per Hansen");
		expect(changes[0]?.changedBy).not.toBe("Per Hansen");
	});

	it("keeps the newest fifty changes", async () => {
		for (let day = 0; day < 60; day++) {
			await save(member, "cardNumber", `UBO ${1000 + day}`);
		}
		const changes = await loadContactHistory(member);
		expect(changes).toHaveLength(51);
		expect(changes[50]?.field).toBe("joined");
		expect(changes[0]).toMatchObject({ before: "UBO 1058", after: "UBO 1059" });
	});

	it("is closed to other members", async () => {
		const secondEditor = await insertColleague("editor");
		await expect(loadContactHistory(secondEditor)).rejects.toThrow("Unauthorized");
		await expect(t.query(contact.history, { memberId })).rejects.toThrow();
	});

	it("stays out of the member list", async () => {
		await save(member, "phone", "41234567");
		const [row] = await asUser(t, member).query(queries.getAllInternals, {});
		expect(row).not.toHaveProperty("contactHistory");
	});
});
