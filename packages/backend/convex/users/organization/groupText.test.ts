import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	admissionApplicationFixture,
	insertInternalGroup,
} from "../../../test/admissions-fixtures";
import { asUser, grantRole, insertUser } from "../../../test/fixtures";
import { api } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";

const { linkAll } = api.users.organization.groupText;

describe("linkAll", () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	async function groupSetup() {
		const fixture = await admissionApplicationFixture();
		const { t, applicationId } = fixture;
		const user = await insertUser(t, "super@example.test");
		await grantRole(t, user._id, "super-admin");
		const ids = {
			web: await insertInternalGroup(t, "Web"),
			old: await insertInternalGroup(t, "Gammel"),
		};
		await t.run((ctx) => ctx.db.patch(ids.old, { deletedAt: 1 }));
		const link = async (
			row: { group?: string; groupId?: Id<"internalGroups"> },
			deletedAt?: number,
		) => {
			const [internalId, accountId] = await t.run(async (ctx) => {
				await ctx.db.patch(applicationId, {
					reviewedGroup: row.group,
					reviewedGroupId: row.groupId,
				});
				return [
					await ctx.db.insert("internals", {
						userId: user._id,
						position: "Intern",
						...row,
						...(deletedAt ? { deletedAt } : {}),
					}),
					await ctx.db.insert("memberAccounts", {
						firstName: "Kari",
						lastName: "Eksempel",
						uioEmail: "kari@example.test",
						workspaceEmail: "kari@ifinavet.no",
						stage: "active",
						google: "existing",
						updatedAt: 1,
						...row,
					}),
				] as const;
			});
			await asUser(t, user).mutation(linkAll, {});
			await t.finishAllScheduledFunctions(vi.runAllTimers, 1000);
			return await t.run(async (ctx) => {
				const [member, account, offer] = await Promise.all([
					ctx.db.get(internalId),
					ctx.db.get(accountId),
					ctx.db.get(applicationId),
				]);
				return [
					[member?.groupId ?? null, member?.group ?? null],
					[account?.groupId ?? null, account?.group ?? null],
					[offer?.reviewedGroupId ?? null, offer?.reviewedGroup ?? null],
				];
			});
		};
		return { ...fixture, ids, link };
	}

	const cases = [
		["a known name", { group: " Web " }, "web", null],
		["the name of a deleted group", { group: "Gammel" }, "old", null],
		["an unknown name", { group: "Ukjent" }, null, "Ukjent"],
		["an empty name", { group: "" }, null, null],
		["no name", {}, null, null],
	] as const;

	it.each(cases)("%s", async (_, row, expected, text) => {
		const { ids, link } = await groupSetup();
		const id = expected ? ids[expected] : null;
		expect(await link(row)).toEqual([
			[id, text],
			[id, text],
			[id, text],
		]);
	});

	it("keeps an existing reference over the text, also for a former member", async () => {
		const { ids, link } = await groupSetup();
		const linked = [ids.web, null];
		expect(await link({ group: "Gammel", groupId: ids.web }, 5)).toEqual([linked, linked, linked]);
	});

	it("is for super-admins", async () => {
		const { adminClient, t } = await admissionApplicationFixture();
		await expect(adminClient.mutation(linkAll, {})).rejects.toThrow();
		await expect(t.mutation(linkAll, {})).rejects.toThrow();
	});
});
