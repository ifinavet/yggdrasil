import { CONTACT_FIELDS } from "@workspace/shared/organization/contact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	grantRole,
	insertInternal,
	insertUser,
	refusalMessageFrom,
	runLive,
	setup,
	type TestBackend,
	type TestUser,
} from "../../../test/fixtures";
import { api } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";

const { missing, skip } = api.users.organization.contactPrompt;
const { save } = api.users.organization.contact;
const NOW = Date.parse("2027-02-01T12:00:00Z");
const COMPLETE = {
	phone: "+4741234567",
	birthDate: "2002-02-28",
	privateEmail: "per@privat.example",
	cardNumber: "UBO 0000013",
};

let t: TestBackend;
let member: TestUser;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
	({ t } = await setup());
	member = await insertUser(t, "per@ifinavet.no");
	await grantRole(t, member._id, "internal");
});

afterEach(() => vi.useRealTimers());

const addMember = (contact?: Doc<"internals">["contact"]) =>
	insertInternal(t, member._id, "Intern", { contact });

const skippedAt = async (memberId: Id<"internals">) =>
	(await runLive(t, (ctx) => ctx.db.get(memberId)))?.contactSkippedAt;

async function linkUioLogin(stage: Doc<"memberAccounts">["stage"]) {
	const student = await insertUser(t, "perha@uio.no");
	await t.run((ctx) =>
		ctx.db.insert("memberAccounts", {
			workspaceEmail: "per@ifinavet.no",
			uioEmail: "perha@uio.no",
			firstName: "Per",
			lastName: "Hansen",
			group: "Web",
			stage,
			google: "existing",
			userId: member._id,
			updatedAt: 0,
		}),
	);
	return student;
}

describe("contactPrompt.missing", () => {
	it.each([
		["no contact", undefined, [...CONTACT_FIELDS]],
		["empty contact", {}, [...CONTACT_FIELDS]],
		["some fields", { phone: "+4741234567", cardNumber: "UBO 1" }, ["birthDate", "privateEmail"]],
		["one field left", { ...COMPLETE, birthDate: undefined }, ["birthDate"]],
	])("lists missing fields for %s", async (_case, contact, fields) => {
		const memberId = await addMember(contact);
		expect(await asUser(t, member).query(missing, {})).toEqual({
			memberId,
			fields,
			skippedAt: undefined,
		});
	});

	it("is null for complete contact", async () => {
		await addMember(COMPLETE);
		expect(await asUser(t, member).query(missing, {})).toBeNull();
	});

	it("is null for everyone but internals", async () => {
		const student = await insertUser(t, "student@uio.no");
		const former = await insertUser(t, "former@ifinavet.no");
		await insertInternal(t, former._id, "Intern");
		expect(await t.query(missing, {})).toBeNull();
		expect(await asUser(t, student).query(missing, {})).toBeNull();
		expect(await asUser(t, former).query(missing, {})).toBeNull();
		expect(await asUser(t, member).query(missing, {})).toBeNull();
	});

	it("is null for removed members", async () => {
		const memberId = await addMember();
		await t.run((ctx) => ctx.db.patch(memberId, { deletedAt: NOW }));
		expect(await asUser(t, member).query(missing, {})).toBeNull();
	});

	it("reads only own fields among many members", async () => {
		await Promise.all(
			Array.from({ length: 31 }, async (_, index) => {
				const user = await insertUser(t, `medlem${index}@ifinavet.no`);
				await insertInternal(t, user._id, "Intern", { contact: index % 2 ? COMPLETE : {} });
			}),
		);
		const memberId = await addMember({ ...COMPLETE, phone: undefined });
		expect(await asUser(t, member).query(missing, {})).toMatchObject({
			memberId,
			fields: ["phone"],
		});
	});

	it("shares fields and skips with linked UiO login", async () => {
		const memberId = await addMember({ phone: "+4741234567" });
		const student = asUser(t, await linkUioLogin("active"));
		await student.mutation(save, { memberId, field: "birthDate", value: "2002-02-28" });
		await student.mutation(skip, {});
		const storedSkip = await skippedAt(memberId);
		expect(storedSkip).toBeGreaterThanOrEqual(NOW);
		for (const login of [student, asUser(t, member)]) {
			expect(await login.query(missing, {})).toEqual({
				memberId,
				fields: ["privateEmail", "cardNumber"],
				skippedAt: storedSkip,
			});
		}
	});

	it("is null for an offboarding UiO login", async () => {
		await addMember();
		const student = await linkUioLogin("offboarding");
		expect(await asUser(t, student).query(missing, {})).toBeNull();
	});
});

describe("contactPrompt.skip", () => {
	it("stores latest skip and leaves contact untouched", async () => {
		const memberId = await addMember({ phone: "+4741234567" });
		await asUser(t, member).mutation(skip, {});
		vi.setSystemTime(NOW + 1000);
		await asUser(t, member).mutation(skip, {});
		expect(await skippedAt(memberId)).toBe(NOW + 1000);
		expect((await runLive(t, (ctx) => ctx.db.get(memberId)))?.contact).toEqual({
			phone: "+4741234567",
		});
	});

	it("ignores internals without membership", async () => {
		expect(await asUser(t, member).mutation(skip, {})).toBeNull();
	});

	it("refuses outsiders", async () => {
		const memberId = await addMember();
		const student = await insertUser(t, "student@uio.no");
		expect(await refusalMessageFrom(asUser(t, student).mutation(skip, {}))).toContain(
			"Unauthorized",
		);
		expect(await refusalMessageFrom(t.mutation(skip, {}))).toContain("Unauthorized");
		expect(await skippedAt(memberId)).toBeUndefined();
	});
});
