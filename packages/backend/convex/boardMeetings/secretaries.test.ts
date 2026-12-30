import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	getRefusalMessage,
	grantRole,
	insertInternal,
	insertPosition,
	insertUser,
	setup,
} from "../../test/fixtures";
import { api } from "../_generated/api";

const { meetings, settings } = api.boardMeetings;

const SETTINGS = {
	firstDate: "2027-01-12",
	lastDate: "2027-04-20",
	intervalWeeks: 2 as const,
	time: "07:30",
	room: "Awk",
	noticeDays: 7 as const,
	channel: { id: "C1", name: "styret" },
	template: { id: "D1", name: "Mal-styremøte" },
};

const PEOPLE = [
	["Åse", "Vik", "Leder"],
	["Birk", "Moe", "Nestleder"],
	["Ida", "Berg", "Økonomiansvarlig"],
	["Ida", "Lund", "Webansvarlig"],
	["Oskar", "Ek", "Bedriftskontakt"],
] as const;

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime("2027-01-04T12:00:00Z");
});
afterEach(() => vi.useRealTimers());

async function setupBoard() {
	const { t } = await setup();
	const users = [];
	for (const [rank, [firstName, lastName, position]] of PEOPLE.entries()) {
		const user = await insertUser(t, `medlem${rank}@ifinavet.no`, { firstName, lastName });
		await grantRole(t, user._id, "internal");
		await insertInternal(t, user._id, position, {
			positionId: await insertPosition(t, position, { rank }),
		});
		users.push(user);
	}
	const [chair, deputy, treasurer, web, contact] = users;
	if (!chair || !deputy || !treasurer || !web || !contact) throw new Error("Expected a board.");
	const board = asUser(t, chair);
	const save = (...members: (typeof chair)[]) =>
		board.mutation(settings.save, { ...SETTINGS, secretaries: members.map(({ _id }) => _id) });
	const listUpcoming = async () => (await board.query(meetings.list, {})).upcoming;
	const listSecretaryTurns = async () => (await listUpcoming()).map(({ secretary }) => secretary);
	const listIncludedNames = async () =>
		(await board.query(settings.secretaries, {}))
			.filter((member) => member.included)
			.map(({ name }) => name);
	return {
		t,
		board,
		chair,
		deputy,
		treasurer,
		web,
		contact,
		save,
		listUpcoming,
		listSecretaryTurns,
		listIncludedNames,
	};
}

describe("who can be referent", () => {
	it("leaves out Leder and Nestleder until the board chooses", async () => {
		const { listIncludedNames } = await setupBoard();
		expect(await listIncludedNames()).toEqual(["Ida Berg", "Ida Lund", "Oskar"]);
	});

	it("remembers the choice and includes a new board member", async () => {
		const { t, save, listIncludedNames, chair, treasurer } = await setupBoard();
		await save(chair, treasurer);
		expect(await listIncludedNames()).toEqual(["Åse", "Ida Berg"]);
		const user = await insertUser(t, "ny@ifinavet.no", { firstName: "Nora" });
		await insertInternal(t, user._id, "PR", {
			positionId: await insertPosition(t, "PR", { rank: 9 }),
		});
		expect(await listIncludedNames()).toEqual(["Åse", "Ida Berg", "Nora"]);
	});
});

describe("rotation", () => {
	it("skips a cancelled meeting and one in Easter week", async () => {
		const { board, save, listUpcoming, listSecretaryTurns, treasurer, web, contact } =
			await setupBoard();
		await save(treasurer, web, contact);
		const [, second] = await listUpcoming();
		if (!second) throw new Error("Expected a meeting.");
		await board.mutation(meetings.cancel, { meetingId: second._id });
		expect(await listSecretaryTurns()).toEqual([
			"Ida Berg",
			undefined,
			"Ida Lund",
			"Oskar",
			"Ida Berg",
			undefined,
			"Ida Lund",
			"Oskar",
		]);
	});

	it("is empty when nobody can be referent", async () => {
		const { save, listSecretaryTurns } = await setupBoard();
		await save();
		expect(new Set(await listSecretaryTurns())).toEqual(new Set([undefined]));
	});

	it("moves on from a referent chosen by hand", async () => {
		const { board, save, listUpcoming, listSecretaryTurns, deputy, treasurer, web, contact } =
			await setupBoard();
		await save(treasurer, web, contact);
		const [first, second] = await listUpcoming();
		if (!first || !second) throw new Error("Expected two meetings.");
		await board.mutation(meetings.setSecretary, { meetingId: first._id, userId: contact._id });
		await board.mutation(meetings.setSecretary, { meetingId: second._id, userId: deputy._id });
		expect((await listSecretaryTurns()).slice(0, 5)).toEqual([
			"Oskar",
			"Birk",
			"Ida Berg",
			"Ida Lund",
			"Oskar",
		]);
		await save(treasurer, web, contact);
		expect((await listSecretaryTurns()).slice(0, 2)).toEqual(["Oskar", "Birk"]);
	});

	it("keeps the referent when the meeting moves", async () => {
		const { board, save, listUpcoming, contact } = await setupBoard();
		await save(contact);
		const [first] = await listUpcoming();
		if (!first) throw new Error("Expected a meeting.");
		const { _id: meetingId, time, room } = first;
		await board.mutation(meetings.setSecretary, { meetingId, userId: contact._id });
		await board.mutation(meetings.reschedule, { meetingId, date: "2027-01-13", time, room });
		expect((await listUpcoming())[0]).toMatchObject({ date: "2027-01-13", secretary: "Oskar" });
	});

	it("refuses someone outside the board", async () => {
		const { t, board, save, listUpcoming, contact } = await setupBoard();
		await save(contact);
		const [first] = await listUpcoming();
		if (!first) throw new Error("Expected a meeting.");
		const { _id: userId } = await insertUser(t, "student@uio.no");
		const call = board.mutation(meetings.setSecretary, { meetingId: first._id, userId });
		expect(await getRefusalMessage(call)).toBe("Referenten må sitte i styret.");
	});
});

describe("meeting page", () => {
	it("shows the chair, the referent and the people to choose from", async () => {
		const { board, save, listUpcoming, contact } = await setupBoard();
		await save(contact);
		const [first] = await listUpcoming();
		const details = await board.query(meetings.get, { meetingId: String(first?._id) });
		expect(details).toMatchObject({
			meeting: { date: "2027-01-12", secretary: "Oskar", secretaryId: contact._id },
			chair: "Åse",
		});
		expect(details?.board).toHaveLength(5);
	});

	it.each(["unknown", ""])("finds nothing for the id %j", async (meetingId) => {
		const { board } = await setupBoard();
		expect(await board.query(meetings.get, { meetingId })).toBeNull();
	});

	it("names a referent who has left the board", async () => {
		const { t, board, save, listUpcoming, contact } = await setupBoard();
		await save(contact);
		const [first] = await listUpcoming();
		if (!first) throw new Error("Expected a meeting.");
		await board.mutation(meetings.setSecretary, { meetingId: first._id, userId: contact._id });
		await t.run(async (ctx) => {
			const member = await ctx.db
				.query("internals")
				.withIndex("by_userId", (q) => q.eq("userId", contact._id))
				.first();
			if (member) await ctx.db.delete(member._id);
		});
		expect((await listUpcoming())[0]?.secretary).toBe("Oskar Ek");
	});
});
