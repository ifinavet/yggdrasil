import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	grantRole,
	insertPosition,
	insertUser,
	setup,
	type TestBackend,
	type TestUser,
} from "../../../test/fixtures";
import { api, internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";

const { positions, positionText, queries } = api.users.organization;
const BOARD = [
	"Leder",
	"Nestleder",
	"Bedriftskontakt",
	"Økonomiansvarlig",
	"Promoansvarlig",
	"Webansvarlig",
	"Studentkontakt",
	"Arrangementsansvarlig",
	"Koordinator",
	"Organiseringsansvarlig",
];

let t: TestBackend;
let superAdmin: TestUser;

beforeEach(async () => {
	vi.useFakeTimers();
	({ t } = await setup());
	superAdmin = await insertUser(t, "super@example.test");
	await grantRole(t, superAdmin._id, "super-admin");
});

afterEach(() => vi.useRealTimers());

let count = 0;
const insert = async (row: Partial<Doc<"internals">>) => {
	const user = await insertUser(t, `member${count++}@example.test`);
	return await t.run((ctx) => ctx.db.insert("internals", { userId: user._id, ...row }));
};
const read = (id: Id<"internals">) => t.run((ctx) => ctx.db.get(id));
const list = () => asUser(t, superAdmin).query(positions.list, {});
const link = async () => {
	const result = await asUser(t, superAdmin).mutation(positionText.linkAll, {});
	await t.finishAllScheduledFunctions(vi.runAllTimers);
	return result;
};
const publicBoard = () => t.query(queries.getTheBoard, {});

describe("linkAll", () => {
	it("shows the same board before and after", async () => {
		for (const [index, position] of BOARD.entries())
			await insert({ position, rank: BOARD.length - index, positionEmail: `${index}@ifinavet.no` });
		for (let index = 0; index < 22; index++) await insert({ position: "Intern" });
		const before = await publicBoard();
		const contact = { position: "Koordinator" };
		const coordinator = await t.query(queries.getBoardMemberByPosition, contact);
		expect(before).toHaveLength(10);
		expect(coordinator).toMatchObject({ positionEmail: "8@ifinavet.no" });

		expect((await link()).created).toEqual([...BOARD].reverse());

		expect(await publicBoard()).toEqual(before);
		expect(await t.query(queries.getBoardMemberByPosition, contact)).toEqual(coordinator);
		const rows = await t.run((ctx) => ctx.db.query("internals").collect());
		expect(rows.filter(({ positionId }) => positionId)).toHaveLength(10);
		for (const row of rows)
			for (const field of ["position", "positionEmail", "rank"])
				expect(row).not.toHaveProperty(field);
	});

	it.each([
		["a holder", { position: " Leder ", rank: 3, positionEmail: "" }, ["Leder"]],
		["an ordinary member", { position: "Intern", positionEmail: "" }, []],
		["an empty name", { position: " " }, []],
		["no name", {}, []],
	])("handles %s", async (_who, row, expected) => {
		const id = await insert(row);
		expect((await link()).created).toEqual(expected);
		const [position] = await list();
		expect((await read(id))?.positionId).toBe(position?._id);
		expect(await read(id)).not.toHaveProperty("position");
	});

	it("puts holders without an order last", async () => {
		await insert({ position: "Revisor" });
		await insert({ position: "Leder", rank: 1 });
		await link();
		expect((await list()).map(({ name, rank }) => [name, rank])).toEqual([
			["Leder", 1],
			["Revisor", 2],
		]);
	});

	it("shares one position between two holders and one already added", async () => {
		const positionId = await insertPosition(t, "Leder", { email: "ny@ifinavet.no" });
		const ids = [
			await insert({ position: "Leder", positionEmail: "gammel@ifinavet.no" }),
			await insert({ position: "Leder" }),
		];
		expect((await link()).created).toEqual([]);
		for (const id of ids) expect((await read(id))?.positionId).toBe(positionId);
		expect(await list()).toMatchObject([{ email: "ny@ifinavet.no" }]);
	});

	it("keeps the old name of a removed member without offering it", async () => {
		const removed = await insert({ position: "Sponsoransvarlig", rank: 4, deletedAt: 1 });
		const sameName = await insert({ position: "Leder", deletedAt: 1 });
		const leader = await insert({ position: "Leder", rank: 1 });
		await link();
		expect((await list()).map(({ name }) => name)).toEqual(["Leder"]);
		expect((await read(sameName))?.positionId).toBe((await read(leader))?.positionId);
		const positionId = (await read(removed))?.positionId;
		expect(positionId && (await t.run((ctx) => ctx.db.get(positionId)))).toMatchObject({
			name: "Sponsoransvarlig",
			deletedAt: expect.any(Number),
		});
	});

	it("can run again", async () => {
		const id = await insert({ position: "Leder", rank: 1 });
		await link();
		const linked = await read(id);
		expect((await link()).created).toEqual([]);
		expect(await read(id)).toEqual(linked);
	});

	it("is for super-admins", async () => {
		const admin = await insertUser(t, "admin@example.test");
		await grantRole(t, admin._id, "admin");
		await expect(asUser(t, admin).mutation(positionText.linkAll, {})).rejects.toThrow(
			"Unauthorized",
		);
		await expect(t.mutation(positionText.linkAll, {})).rejects.toThrow();
	});
});

it("ends the leader's term last while positions are still text", async () => {
	const users = [await insertUser(t, "a@example.test"), await insertUser(t, "b@example.test")];
	await t.run(async (ctx) => {
		for (const { _id } of await ctx.db.query("accessRights").collect()) await ctx.db.delete(_id);
	});
	for (const [index, user] of users.entries()) {
		await grantRole(t, user._id, "super-admin");
		await t.run((ctx) =>
			ctx.db.insert("internals", {
				userId: user._id,
				position: index === 0 ? "Leder" : "Nestleder",
				rank: index + 1,
				termEndsOn: "2020-01-15",
			}),
		);
	}
	await t.mutation(internal.users.organization.mutations.vacateEndedTerms, {});
	const roles = await t.run((ctx) => ctx.db.query("accessRights").collect());
	expect(Object.fromEntries(roles.map(({ userId, role }) => [userId, role]))).toEqual({
		[users[0]?._id ?? ""]: "super-admin",
		[users[1]?._id ?? ""]: "internal",
	});
	expect(await publicBoard()).toEqual([]);
});
