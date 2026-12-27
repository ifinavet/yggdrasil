import { describe, expect, it } from "vitest";
import { insertInternalGroup } from "../../../test/admissions-fixtures";
import { insertInternal, insertPosition, insertUser, setup } from "../../../test/fixtures";
import { api } from "../../_generated/api";

async function setupWithBoardLeader() {
	const { t } = await setup();
	const leader = await insertUser(t, "kari@example.com", {
		firstName: "Kari",
		lastName: "Nordmann",
		image: "https://example.test/kari.png",
		externalId: "clerk_user_kari",
	});
	const internalId = await insertInternal(t, leader._id, "Leder", {
		groupId: await insertInternalGroup(t, "Styret"),
		positionId: await insertPosition(t, "Leder", { email: "leder@example.test" }),
		semesterPlanAccess: true,
	});
	return { t, leader, internalId };
}

describe("public board queries", () => {
	it("getBoardMemberByPosition returns only the contact details", async () => {
		const { t } = await setupWithBoardLeader();

		const member = await t.query(api.users.organization.queries.getBoardMemberByPosition, {
			position: "Leder",
		});

		expect(member).toEqual({
			position: "Leder",
			positionEmail: "leder@example.test",
			firstName: "Kari",
			lastName: "Nordmann",
			email: "kari@example.com",
			image: "https://example.test/kari.png",
		});
		expect(JSON.stringify(member)).not.toContain("clerk_user_kari");
	});

	it("getTheBoard returns each member without the semester plan access flag", async () => {
		const { t, leader, internalId } = await setupWithBoardLeader();

		const board = await t.query(api.users.organization.queries.getTheBoard);

		expect(board).toEqual([
			{
				_id: internalId,
				userId: leader._id,
				position: "Leder",
				group: "Styret",
				positionEmail: "leder@example.test",
				rank: 1,
				fullName: "Kari Nordmann",
				email: "kari@example.com",
				image: "https://example.test/kari.png",
			},
		]);
	});
});
