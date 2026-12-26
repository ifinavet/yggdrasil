import { describe, expect, it } from "vitest";
import {
	asUser,
	grantRole,
	insertInternal,
	insertUser,
	refusalMessageFrom,
	setup,
} from "../../../test/fixtures";
import { api } from "../../_generated/api";

const upsertBoardMember = api.users.organization.mutations.upsertBoardMember;

async function setupHandover() {
	const { t } = await setup();
	const caller = await insertUser(t, "admin@example.com");
	const outgoing = await insertUser(t, "outgoing@example.com");
	const incoming = await insertUser(t, "incoming@example.com");
	await grantRole(t, caller._id, "super-admin");
	await grantRole(t, outgoing._id, "admin");
	const outgoingId = await insertInternal(t, outgoing._id, "Leder", {
		positionEmail: "leder@example.test",
		rank: 1,
	});
	const handOver = () =>
		asUser(t, caller).mutation(upsertBoardMember, {
			id: outgoingId,
			userId: incoming._id,
			position: "Leder",
			group: "Styret",
			positionEmail: "leder@example.test",
			role: "admin",
		});
	return { t, outgoing, outgoingId, incoming, handOver };
}

describe("upsertBoardMember", () => {
	it("hands the position over to another internal member", async () => {
		const { t, outgoing, outgoingId, incoming, handOver } = await setupHandover();
		const incomingId = await insertInternal(t, incoming._id, "Intern");

		await handOver();

		const { previous, current, roles } = await t.run(async (ctx) => ({
			previous: await ctx.db.get(outgoingId),
			current: await ctx.db.get(incomingId),
			roles: await ctx.db.query("accessRights").collect(),
		}));
		expect(previous).toMatchObject({ position: "Intern", group: "", positionEmail: "" });
		expect(previous).not.toHaveProperty("rank");
		expect(current).toMatchObject({
			position: "Leder",
			group: "Styret",
			positionEmail: "leder@example.test",
			rank: 1,
		});
		expect(roles).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ userId: outgoing._id, role: "internal" }),
				expect.objectContaining({ userId: incoming._id, role: "admin" }),
			]),
		);
	});

	it("changes nothing when the new holder is not an internal member", async () => {
		const { t, outgoingId, incoming, handOver } = await setupHandover();

		expect(await refusalMessageFrom(handOver())).toBe(
			`Fant ikke det nye styremedlemmet for bruker-ID: ${incoming._id}.`,
		);
		expect(await t.run((ctx) => ctx.db.get(outgoingId))).toMatchObject({
			position: "Leder",
			rank: 1,
		});
	});
});
