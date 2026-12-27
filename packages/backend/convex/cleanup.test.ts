import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { admissionApplicationFixture, insertInternalGroup } from "../test/admissions-fixtures";
import {
	asUser,
	grantRole,
	insertApplication,
	insertEvent,
	insertSemester,
	insertUser,
	refusalMessageFrom,
	setup,
} from "../test/fixtures";
import { api } from "./_generated/api";

const { run } = api.cleanup;
const MARCH = Date.parse("2024-03-05T15:15:00Z");
const PERIOD = { firstDate: "2099-01-20", lastDate: "2099-05-05" };

describe("run", () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it("covers deleted rows and keeps the links that exist", async () => {
		const { t, companyId } = await setup();
		const user = await insertUser(t, "leder@ifinavet.no");
		await grantRole(t, user._id, "super-admin");
		const client = asUser(t, user);
		const autumn = await insertSemester(t, { year: 2099, term: "autumn", ...PERIOD });
		const removed = await insertSemester(t, { year: 2024, ...PERIOD });
		await t.run((ctx) => ctx.db.patch(removed, { deletedAt: 1 }));
		const spring = await insertSemester(t, { year: 2024, ...PERIOD });
		const linked = await insertEvent(t, companyId, { eventStart: MARCH, semesterId: autumn });
		const live = await insertEvent(t, companyId, { eventStart: MARCH, semesterId: undefined });
		const deleted = await insertEvent(t, companyId, { eventStart: MARCH, semesterId: undefined });
		await t.run((ctx) => ctx.db.patch(deleted, { deletedAt: 1 }));

		await client.mutation(run, {});
		await t.finishAllScheduledFunctions(vi.runAllTimers, 1000);

		const [semesters, events] = await t.run(async (ctx) => [
			await ctx.db.query("semesters").collect(),
			await Promise.all([linked, live, deleted].map((id) => ctx.db.get(id))),
		]);
		expect(events.map((event) => event?.semesterId)).toEqual([autumn, spring, spring]);
		expect(semesters).toHaveLength(3);
		expect(semesters.filter((semester) => "firstDate" in semester)).toEqual([]);
	});

	it.each([
		["none", undefined],
		["only a deleted one", 1],
	])("creates no semester for a deleted event when its term has %s", async (_, deletedAt) => {
		const { t, companyId } = await setup();
		const user = await insertUser(t, "leder@ifinavet.no");
		await grantRole(t, user._id, "super-admin");
		if (deletedAt) {
			const removed = await insertSemester(t, { year: 2024 });
			await t.run((ctx) => ctx.db.patch(removed, { deletedAt }));
		}
		const eventId = await insertEvent(t, companyId, { eventStart: MARCH, semesterId: undefined });
		await t.run((ctx) => ctx.db.patch(eventId, { deletedAt: 1 }));
		const semesters = () => t.run((ctx) => ctx.db.query("semesters").collect());
		const before = await semesters();

		expect(await refusalMessageFrom(asUser(t, user).mutation(run, {}))).toBe(
			"Arrangementer uten semester: Våren 2024",
		);
		await t.finishAllScheduledFunctions(vi.runAllTimers, 1000);
		expect(await semesters()).toEqual(before);
	});

	it("clears the sheet mark on applications, deleted ones included", async () => {
		const { t } = await setup();
		const user = await insertUser(t, "leder@ifinavet.no");
		await grantRole(t, user._id, "super-admin");
		const semesterId = await insertSemester(t);
		const marked = await insertApplication(t, semesterId, { sheetRowAddedAt: 1 });
		const deleted = await insertApplication(t, semesterId, { sheetRowAddedAt: 1, deletedAt: 1 });

		await asUser(t, user).mutation(run, {});
		await t.finishAllScheduledFunctions(vi.runAllTimers, 1000);

		const rows = await t.run((ctx) => Promise.all([marked, deleted].map((id) => ctx.db.get(id))));
		for (const row of rows) expect(row).not.toHaveProperty("sheetRowAddedAt");
		expect(rows.map((row) => row?.contact.name)).toEqual(["Ingrid Solberg", "Ingrid Solberg"]);
	});

	it("clears the old group names, and stops on one without a link", async () => {
		const { t, applicationId } = await admissionApplicationFixture();
		const user = await insertUser(t, "super@example.test");
		await grantRole(t, user._id, "super-admin");
		const groupId = await insertInternalGroup(t, "Web");
		const text = { group: "Web", groupId };
		const ids = await t.run(async (ctx) => {
			await ctx.db.patch(applicationId, { reviewedGroup: "Web", reviewedGroupId: groupId });
			return [
				await ctx.db.insert("internals", {
					userId: user._id,
					position: "Intern",
					...text,
					deletedAt: 1,
				}),
				await ctx.db.insert("memberAccounts", {
					firstName: "Kari",
					lastName: "Eksempel",
					uioEmail: "kari@example.test",
					workspaceEmail: "kari@ifinavet.no",
					stage: "active",
					google: "existing",
					updatedAt: 1,
					...text,
				}),
			] as const;
		});
		const client = asUser(t, user);
		await t.run(async (ctx) => {
			for (const id of ids) await ctx.db.patch(id, { group: "Ukjent", groupId: undefined });
			await ctx.db.patch(applicationId, { reviewedGroup: "Gammel", reviewedGroupId: undefined });
		});
		expect(await refusalMessageFrom(client.mutation(run, {}))).toBe(
			"3 uten gruppe: Ukjent, Ukjent, Gammel",
		);
		await t.run(async (ctx) => {
			for (const id of ids) await ctx.db.patch(id, { groupId });
			await ctx.db.patch(applicationId, { reviewedGroupId: groupId });
		});
		await client.mutation(run, {});
		await t.finishAllScheduledFunctions(vi.runAllTimers, 1000);
		const rows = await t.run((ctx) => Promise.all(ids.map((id) => ctx.db.get(id))));
		for (const row of rows) {
			expect(row).toMatchObject({ groupId });
			expect(row).not.toHaveProperty("group");
		}
		const offer = await t.run((ctx) => ctx.db.get(applicationId));
		expect(offer?.reviewedGroupId).toBe(groupId);
		expect(offer).not.toHaveProperty("reviewedGroup");
	});
});

it.each(["admin", "internal"] as const)("refuses %s", async (role) => {
	const { t } = await setup();
	const user = await insertUser(t, "ola@ifinavet.no");
	await grantRole(t, user._id, role);

	await expect(asUser(t, user).mutation(run, {})).rejects.toThrow("Unauthorized");
	await expect(t.mutation(run, {})).rejects.toThrow();
});
