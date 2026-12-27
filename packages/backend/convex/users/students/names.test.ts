import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applicationFields, periodFields } from "../../../test/admissions-fixtures";
import {
	asUser,
	grantRole,
	insertStudent,
	insertUser,
	setup,
	type TestBackend,
} from "../../../test/fixtures";
import { api } from "../../_generated/api";

async function moveAll(t: TestBackend) {
	const user = await insertUser(t, "admin@example.com");
	await grantRole(t, user._id, "super-admin");
	await asUser(t, user).mutation(api.users.students.names.moveAll, {});
	await t.finishAllScheduledFunctions(vi.runAllTimers, 1000);
}

describe("moveAll", () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it.each([
		["keeps the account name", ["Kari", "Ny"], "Kari Gammel", ["Kari", "Ny"]],
		["fills an empty account", ["", ""], " Kari Anne  Gammel ", ["Kari Anne", "Gammel"]],
		["fills an empty account with one word", ["", ""], "Kari", ["", "Kari"]],
		["fills an unfinished account", ["Pending...", "Pending..."], "Kari Ny", ["Kari", "Ny"]],
		["leaves both empty", ["", ""], " ", ["", ""]],
	])("%s", async (_case, [firstName, lastName], name, expected) => {
		const { t } = await setup();
		const { _id } = await insertUser(t, "kari@example.com", { firstName, lastName });
		const studentId = await insertStudent(t, _id, { name });

		await moveAll(t);

		const user = await t.run((ctx) => ctx.db.get(_id));
		expect([user?.firstName, user?.lastName]).toEqual(expected);
		expect(await t.run((ctx) => ctx.db.get(studentId))).not.toHaveProperty("name");
	});

	it("clears the name on applications and keeps the rest of the profile", async () => {
		const { t } = await setup();
		const { _id: userId } = await insertUser(t, "kari@example.com");
		const profile = { studyProgram: "Informatikk", degree: "Bachelor", year: 1 };
		const ids = await t.run(async (ctx) => {
			const periodId = await ctx.db.insert("admissionPeriods", periodFields(userId));
			return [
				await ctx.db.insert(
					"admissionApplications",
					applicationFields(periodId, userId, { studentProfile: { name: "Kari", ...profile } }),
				),
				await ctx.db.insert("admissionApplications", applicationFields(periodId, userId)),
			];
		});

		await moveAll(t);

		const applications = await t.run((ctx) => Promise.all(ids.map((id) => ctx.db.get(id))));
		expect(applications.map((application) => application?.studentProfile)).toEqual([
			profile,
			undefined,
		]);
	});

	it("handles more people than one transaction can read", { timeout: 60_000 }, async () => {
		const { t } = await setup({ transactionLimits: true });
		const people = 1500;
		for (let start = 0; start < people; start += 500) {
			await t.run(async (ctx) => {
				for (let index = start; index < start + 500; index++) {
					const userId = await ctx.db.insert("users", {
						email: `${index}@example.com`,
						externalId: `${index}`,
						firstName: "Kari",
						lastName: `${index}`,
						image: "",
						locked: false,
					});
					await ctx.db.insert("students", {
						userId,
						name: `Kari ${index}`,
						studyProgram: "Informatikk",
						degree: "Bachelor",
						year: 1,
					});
				}
			});
		}

		await moveAll(t);

		const students = await t.run((ctx) => ctx.db.query("students").collect());
		expect(students).toHaveLength(people);
		expect(students.filter(({ name }) => name !== undefined)).toEqual([]);
	});

	it("refuses an admin", async () => {
		const { t } = await setup();
		const user = await insertUser(t, "vanlig@example.com");
		await grantRole(t, user._id, "admin");
		await expect(asUser(t, user).mutation(api.users.students.names.moveAll, {})).rejects.toThrow(
			"Unauthorized",
		);
	});
});
