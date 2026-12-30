import { getBoardTermEnd } from "@workspace/shared/organization/term";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { insertInternalGroup } from "../../../test/admissions-fixtures";
import {
	asUser,
	getRefusalMessage,
	grantRole,
	insertInternal,
	insertPosition,
	insertUser,
	setup,
	type TestBackend,
} from "../../../test/fixtures";
import { api, internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";

const { upsertBoardMember, vacatePosition } = api.users.organization.mutations;
const { vacateEndedTerms } = internal.users.organization.mutations;

const NOW = "2026-01-23T12:00:00Z";
const DEFAULT_END = "2027-01-15";

beforeEach(() => {
	vi.useFakeTimers({ now: new Date(NOW) });
});

afterEach(() => {
	vi.useRealTimers();
});

describe("getBoardTermEnd", () => {
	it.each([
		["2026-01-01T12:00:00Z", "2027-01-15"],
		["2026-01-15T12:00:00Z", "2027-01-15"],
		["2026-01-23T12:00:00Z", "2027-01-15"],
		["2026-07-31T12:00:00Z", "2027-01-15"],
		["2026-07-31T22:30:00Z", "2027-06-15"],
		["2026-08-20T12:00:00Z", "2027-06-15"],
		["2026-12-14T12:00:00Z", "2027-06-15"],
		["2026-12-15T12:00:00Z", "2028-01-15"],
		["2026-12-31T23:30:00Z", "2028-01-15"],
	])("ends a position that starts %s on %s", (start, end) => {
		expect(getBoardTermEnd(Date.parse(start))).toBe(end);
	});
});

async function setupBoard() {
	const { t } = await setup();
	const caller = await insertUser(t, "admin@example.com");
	const holder = await insertUser(t, "holder@example.com");
	const successor = await insertUser(t, "successor@example.com");
	await grantRole(t, caller._id, "super-admin");
	await grantRole(t, holder._id, "admin");
	const groupId = await insertInternalGroup(t, "Styret");
	const positionId = await insertPosition(t, "Leder");
	const holderId = await insertInternal(t, holder._id, "Leder", { positionId, groupId });
	const successorId = await insertInternal(t, successor._id, "Intern", { groupId });
	const save = (id: Id<"internals">, userId: Id<"users">, termEndDate?: string) =>
		asUser(t, caller).mutation(upsertBoardMember, {
			id,
			userId,
			position: "Leder",
			group: "Styret",
			role: "admin",
			termEndsOn: termEndDate,
		});
	return { t, caller, positionId, holder, holderId, successor, successorId, save };
}

const read = (t: TestBackend, id: Id<"internals">) => t.run((ctx) => ctx.db.get(id));

const readRole = (t: TestBackend, userId: Id<"users">) =>
	t.run(async (ctx) => {
		const right = await ctx.db
			.query("accessRights")
			.withIndex("by_userId", (q) => q.eq("userId", userId))
			.unique();
		return right?.role;
	});

describe("termEndDate", () => {
	it("defaults for a new board member", async () => {
		const { t, successor, successorId, save } = await setupBoard();
		await save(successorId, successor._id);
		expect(await read(t, successorId)).toMatchObject({ termEndsOn: DEFAULT_END });
	});

	it("restarts for a successor and clears for the previous holder", async () => {
		const { t, positionId, holder, holderId, successor, successorId, save } = await setupBoard();
		await save(holderId, holder._id, "2026-03-01");
		await save(holderId, successor._id);
		expect(await read(t, successorId)).toMatchObject({ termEndsOn: DEFAULT_END, positionId });
		expect(await read(t, holderId)).not.toHaveProperty("termEndsOn");
	});

	it("extends, survives other edits and can be removed", async () => {
		const { t, holder, holderId, save } = await setupBoard();
		await save(holderId, holder._id);
		expect(await read(t, holderId)).not.toHaveProperty("termEndsOn");

		await save(holderId, holder._id, "2027-06-15");
		await save(holderId, holder._id);
		expect(await read(t, holderId)).toMatchObject({ termEndsOn: "2027-06-15" });

		await save(holderId, holder._id, "");
		expect(await read(t, holderId)).not.toHaveProperty("termEndsOn");
	});

	it.each(["2026-01-23", "2025-12-15", "2027-02-30", "15.01.2027"])(
		"refuses %s",
		async (termEndDate) => {
			const { t, holder, holderId, save } = await setupBoard();
			expect(await getRefusalMessage(save(holderId, holder._id, termEndDate))).toBe(
				"Velg en dato frem i tid.",
			);
			expect(await read(t, holderId)).not.toHaveProperty("termEndsOn");
		},
	);

	it("clears when a position is emptied", async () => {
		const { t, caller, holder, holderId, save } = await setupBoard();
		await save(holderId, holder._id, "2027-06-15");
		await asUser(t, caller).mutation(vacatePosition, { id: holderId });
		expect(await read(t, holderId)).not.toHaveProperty("termEndsOn");
	});
});

describe("termStartsOn", () => {
	it("is the day someone gets a position, and survives other edits", async () => {
		const { t, successor, successorId, save } = await setupBoard();
		await save(successorId, successor._id);
		vi.setSystemTime(new Date("2026-03-01T12:00:00Z"));
		await save(successorId, successor._id, "2027-06-15");
		expect(await read(t, successorId)).toMatchObject({ termStartsOn: "2026-01-23" });
	});

	it("restarts for a successor and clears for the previous holder", async () => {
		const { t, successor, successorId, holder, holderId, save } = await setupBoard();
		await save(successorId, successor._id);
		vi.setSystemTime(new Date("2026-03-01T12:00:00Z"));
		await save(successorId, holder._id);
		expect(await read(t, holderId)).toMatchObject({ termStartsOn: "2026-03-01" });
		expect(await read(t, successorId)).not.toHaveProperty("termStartsOn");
	});

	it("stays unknown for a position from before the date existed", async () => {
		const { t, holder, holderId, save } = await setupBoard();
		await save(holderId, holder._id);
		expect(await read(t, holderId)).not.toHaveProperty("termStartsOn");
	});

	it("clears when the term ends", async () => {
		const { t, successor, successorId, save } = await setupBoard();
		await save(successorId, successor._id, DEFAULT_END);
		vi.setSystemTime(new Date("2027-01-15T04:00:00Z"));
		await t.mutation(vacateEndedTerms, {});
		expect(await read(t, successorId)).not.toHaveProperty("termStartsOn");
	});
});

describe("vacateEndedTerms", () => {
	it.each([
		["the day before", "2027-01-14T22:30:00Z", true, "admin"],
		["the end date in Oslo", "2027-01-14T23:30:00Z", false, "internal"],
		["a missed run", "2027-02-01T04:00:00Z", false, "internal"],
	])("handles %s", async (_when, now, holds, role) => {
		const { t, positionId, holder, holderId, save } = await setupBoard();
		await save(holderId, holder._id, DEFAULT_END);
		vi.setSystemTime(new Date(now));
		await t.mutation(vacateEndedTerms, {});
		expect((await read(t, holderId))?.positionId).toBe(holds ? positionId : undefined);
		expect(await readRole(t, holder._id)).toBe(role);
	});

	it("leaves positions without an end date", async () => {
		const { t, positionId, holderId } = await setupBoard();
		vi.setSystemTime(new Date("2099-01-01T12:00:00Z"));
		await t.mutation(vacateEndedTerms, {});
		expect(await read(t, holderId)).toMatchObject({ positionId });
	});

	it("keeps access for the leader when every super-admin's term ends", async () => {
		const { t } = await setup();
		const term = { termEndsOn: DEFAULT_END };
		const leader = await insertUser(t, "leader@example.com");
		const deputy = await insertUser(t, "deputy@example.com");
		await grantRole(t, leader._id, "super-admin");
		await grantRole(t, deputy._id, "super-admin");
		const leaderId = await insertInternal(t, leader._id, "Leder", {
			...term,
			positionId: await insertPosition(t, "Leder", { rank: 1 }),
		});
		const deputyId = await insertInternal(t, deputy._id, "Nestleder", {
			...term,
			positionId: await insertPosition(t, "Nestleder", { rank: 2 }),
		});

		vi.setSystemTime(new Date("2027-01-15T04:00:00Z"));
		await t.mutation(vacateEndedTerms, {});

		expect(await read(t, leaderId)).not.toHaveProperty("positionId");
		expect(await read(t, deputyId)).not.toHaveProperty("positionId");
		expect(await readRole(t, leader._id)).toBe("super-admin");
		expect(await readRole(t, deputy._id)).toBe("internal");
	});
});
