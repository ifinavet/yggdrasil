import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	getRefusalMessage,
	grantRole,
	insertInternal,
	insertSemester,
	insertUser,
	setup,
	type TestBackend,
} from "../../test/fixtures";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { AccessRole } from "../auth/accessRights";

const { meetings, settings } = api.boardMeetings;
const NOW = "2027-01-08T12:00:00Z";
const HOUR = 60 * 60 * 1000;

const SETTINGS = {
	firstDate: "2027-01-12",
	lastDate: "2027-05-18",
	intervalWeeks: 2 as const,
	time: "07:30",
	room: "Awk",
	noticeDays: 7 as const,
	channel: { id: "C1", name: "styret" },
	template: { id: "D1", name: "Mal-styremøte" },
	secretaries: [],
};

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

async function createMember(t: TestBackend, email: string, position: string, role: AccessRole) {
	const user = await insertUser(t, email);
	await grantRole(t, user._id, role);
	await insertInternal(t, user._id, position);
	return asUser(t, user);
}

async function setupBoard() {
	const { t } = await setup();
	const board = await createMember(t, "leder@ifinavet.no", "Leder", "internal");
	return { t, board };
}

async function setupSeries() {
	const { t, board } = await setupBoard();
	await board.mutation(settings.save, SETTINGS);
	const findRow = async (date: string) => {
		const { upcoming } = await board.query(meetings.list, {});
		const meetingRow = upcoming.find((meeting) => meeting.date === date);
		if (!meetingRow) throw new Error(`Expected a meeting on ${date}.`);
		return meetingRow;
	};
	return { t, board, findRow };
}

describe("access", () => {
	it("refuses everyone outside the board on every function", async () => {
		const { t, findRow } = await setupSeries();
		const { _id: meetingId } = await findRow("2027-01-26");
		const plan = { date: "2027-02-01", time: "08:00", room: "Awk" };
		const outsider = await insertUser(t, "student@uio.no");
		const outsiders = [
			await createMember(t, "intern@ifinavet.no", "Intern", "internal"),
			await createMember(t, "admin@ifinavet.no", "Intern", "admin"),
			asUser(t, outsider),
			t,
		];
		for (const caller of outsiders) {
			expect(await caller.query(api.boardMeetings.access.canManage, {})).toBe(false);
			const calls = [
				caller.query(meetings.list, {}),
				caller.query(settings.get, {}),
				caller.mutation(settings.save, SETTINGS),
				caller.mutation(meetings.create, plan),
				caller.mutation(meetings.reschedule, { meetingId, ...plan }),
				caller.query(meetings.get, { meetingId }),
				caller.query(settings.secretaries, {}),
				caller.mutation(meetings.setSecretary, { meetingId, userId: outsider._id }),
				caller.mutation(meetings.cancel, { meetingId }),
				caller.mutation(meetings.undo, { meetingId }),
				caller.action(api.boardMeetings.actions.listOptions, {}),
			];
			const refusals = await Promise.all(calls.map(getRefusalMessage));
			expect(refusals.every((message) => message.startsWith("Unauthorized"))).toBe(true);
		}
	});

	it("lets board members and super-admins in", async () => {
		const { t, board } = await setupBoard();
		const web = await insertUser(t, "web@ifinavet.no");
		await grantRole(t, web._id, "super-admin");
		expect(await board.query(settings.get, {})).toBeNull();
		expect(await asUser(t, web).query(api.boardMeetings.access.canManage, {})).toBe(true);
	});
});

describe("series", () => {
	it("creates every second Tuesday and marks the one in Easter week", async () => {
		const { board, findRow } = await setupSeries();
		const { upcoming } = await board.query(meetings.list, {});
		expect(upcoming).toHaveLength(10);
		expect(await findRow("2027-01-26")).toMatchObject({
			status: "planned",
			noticeDate: "2027-01-19",
			noticeOn: "2027-01-19",
			time: "07:30",
			room: "Awk",
		});
		const easter = await findRow("2027-03-23");
		expect(easter).toMatchObject({ status: "collides", collision: "påskeuken" });
		expect(easter.suggestions).toEqual(["2027-03-16", "2027-03-30", "2027-03-31"]);
	});

	it("marks days closed in the semester plan", async () => {
		const { t, findRow } = await setupSeries();
		const semesterId = await insertSemester(t);
		await t.run(async (ctx) => {
			await ctx.db.insert("semesterDates", {
				semesterId,
				date: "2027-02-09",
				closedLabel: "Bedriftsdagene",
			});
			await ctx.db.insert("semesterDates", { semesterId, date: "2027-02-23", closedLabel: "" });
			await ctx.db.insert("semesterDates", { semesterId, date: "2027-03-09" });
		});
		expect((await findRow("2027-02-09")).collision).toBe("Bedriftsdagene");
		expect((await findRow("2027-02-23")).collision).toBe("en stengt dag i semesterplanen");
		expect((await findRow("2027-03-09")).collision).toBeUndefined();
	});

	it("keeps moved, cancelled and sent meetings when the settings change", async () => {
		const { t, board, findRow } = await setupSeries();
		const [sent, moved, cancelled] = await Promise.all([
			findRow("2027-01-12"),
			findRow("2027-01-26"),
			findRow("2027-02-09"),
		]);
		await t.run((ctx) =>
			ctx.db.patch(sent._id, {
				announced: { date: "2027-01-12", time: "07:30", room: "Awk" },
				announcedAt: Date.now(),
			}),
		);
		await board.mutation(meetings.reschedule, {
			meetingId: moved._id,
			date: "2027-01-27",
			time: "07:30",
			room: "Awk",
		});
		await board.mutation(meetings.cancel, { meetingId: cancelled._id });
		await board.mutation(settings.save, { ...SETTINGS, room: "Python", time: "08:15" });

		const { upcoming } = await board.query(meetings.list, {});
		expect(upcoming).toHaveLength(10);
		expect(upcoming.slice(0, 4)).toMatchObject([
			{ _id: sent._id, room: "Awk", status: "sent" },
			{ _id: moved._id, date: "2027-01-27", room: "Awk" },
			{ _id: cancelled._id, status: "cancelled" },
			{ date: "2027-02-23", room: "Python", time: "08:15" },
		]);
	});

	it("applies new settings to a meeting whose cancellation was undone", async () => {
		const { board, findRow } = await setupSeries();
		const { _id: meetingId } = await findRow("2027-01-26");
		await board.mutation(meetings.cancel, { meetingId });
		await board.mutation(meetings.undo, { meetingId });
		await board.mutation(settings.save, { ...SETTINGS, room: "Python" });
		expect(await findRow("2027-01-26")).toMatchObject({ room: "Python", status: "planned" });
	});

	it("does not add meetings before today when saved mid-semester", async () => {
		vi.setSystemTime("2027-03-01T12:00:00Z");
		const { board } = await setupSeries();
		const { upcoming, past } = await board.query(meetings.list, {});
		expect(upcoming[0]?.date).toBe("2027-03-09");
		expect(past).toEqual([]);
	});

	it("refuses invalid settings and stores nothing", async () => {
		const { board } = await setupBoard();
		const refused = board.mutation(settings.save, { ...SETTINGS, lastDate: "2027-01-01" });
		expect(await getRefusalMessage(refused)).toBe("Siste møte må være etter det første.");
		expect(await board.query(settings.get, {})).toBeNull();
	});

	it("lists held meetings under past", async () => {
		const { board } = await setupSeries();
		vi.setSystemTime("2027-01-13T08:00:00Z");
		const { past } = await board.query(meetings.list, {});
		expect(past).toMatchObject([{ date: "2027-01-12", status: "held" }]);
	});
});

describe("changes to one meeting", () => {
	const plan = { time: "07:30", room: "Awk" };

	it.each([
		["2027-05-17", "Datoen kolliderer med 17. mai. Velg en annen dato."],
		["2027-02-09", "Det er allerede et styremøte denne dagen."],
		["2027-01-07", "Velg et tidspunkt frem i tid."],
		["tirsdag", "Velg en dato."],
	])("refuses to move to %s", async (date, message) => {
		const { board, findRow } = await setupSeries();
		const { _id: meetingId } = await findRow("2027-01-26");
		const call = board.mutation(meetings.reschedule, { meetingId, date, ...plan });
		expect(await getRefusalMessage(call)).toBe(message);
	});

	it("changes only the room without checking the date again", async () => {
		const { board, findRow } = await setupSeries();
		const { _id: meetingId } = await findRow("2027-03-23");
		await board.mutation(meetings.reschedule, {
			meetingId,
			date: "2027-03-23",
			time: "07:30",
			room: "Python",
		});
		expect(await findRow("2027-03-23")).toMatchObject({ room: "Python" });
	});

	it("undoes a move back to a colliding day, but not after the notice window", async () => {
		const { board, findRow } = await setupSeries();
		const { _id: meetingId } = await findRow("2027-03-23");
		const move = () =>
			board.mutation(meetings.reschedule, { meetingId, date: "2027-03-16", ...plan });
		await move();
		await board.mutation(meetings.undo, { meetingId });
		expect(await findRow("2027-03-23")).toMatchObject({ _id: meetingId });
		await move();
		vi.setSystemTime(Date.now() + 20_000);
		expect(await getRefusalMessage(board.mutation(meetings.undo, { meetingId }))).toContain(
			"for sent å angre",
		);
	});

	it("undoes a cancellation and refuses to move a cancelled or held meeting", async () => {
		const { board, findRow } = await setupSeries();
		const { _id: meetingId } = await findRow("2027-01-12");
		await board.mutation(meetings.cancel, { meetingId });
		const move = () =>
			board.mutation(meetings.reschedule, { meetingId, date: "2027-01-13", ...plan });
		expect(await getRefusalMessage(move())).toBe("Møtet er avlyst.");
		await board.mutation(meetings.undo, { meetingId });
		vi.setSystemTime(Date.parse("2027-01-12T06:30:00Z") + HOUR);
		expect(await getRefusalMessage(move())).toBe("Møtet er allerede holdt.");
	});

	it("frees the day of a cancelled meeting for a new one", async () => {
		const { board, findRow } = await setupSeries();
		const { _id: meetingId } = await findRow("2027-01-26");
		await board.mutation(meetings.cancel, { meetingId });
		const created: Id<"boardMeetings"> = await board.mutation(meetings.create, {
			date: "2027-01-26",
			...plan,
		});
		const { upcoming } = await board.query(meetings.list, {});
		expect(upcoming.map(({ _id }) => _id)).toContain(created);
	});
});
