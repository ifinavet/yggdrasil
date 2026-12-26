import { describe, expect, it } from "vitest";
import {
	asUser,
	grantRole,
	insertUser,
	refusalMessageFrom,
	setup,
	type TestBackend,
} from "../../test/fixtures";
import { api } from "../_generated/api";

const { pending, importOutcome, setup: start } = api.engagement.backfill;

function storedWork(t: TestBackend) {
	return t.run(async (ctx) => [
		...(await ctx.db.query("unregistrationImports").collect()),
		...(await ctx.db.query("registrationLog").collect()),
		...(await ctx.db.system.query("_scheduled_functions").collect()),
	]);
}

describe("the insight page from before the backfill was removed", () => {
	it("gets answers that start no work, also after a failed import", async () => {
		const { t } = await setup();
		const member = await insertUser(t, "intern@example.com");
		await grantRole(t, member._id, "internal");
		const page = asUser(t, member);
		await t.run((ctx) =>
			ctx.db.insert("unregistrationImports", { state: "failed", attempts: 1, revision: 3 }),
		);
		const before = await storedWork(t);

		expect(await page.query(pending, {})).toBe(false);
		expect(await page.query(importOutcome, {})).toBeNull();
		expect(await page.mutation(start, {})).toBeNull();

		expect(await storedWork(t)).toEqual(before);
	});

	it("is refused for students", async () => {
		const { t } = await setup();
		const student = asUser(t, await insertUser(t, "student@example.com"));

		for (const call of [
			student.query(pending, {}),
			student.query(importOutcome, {}),
			student.mutation(start, {}),
		]) {
			expect(await refusalMessageFrom(call)).toBeTruthy();
		}
	});
});
