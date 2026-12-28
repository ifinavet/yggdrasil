import { meetingSemester, parseArchivedMeetings } from "@workspace/shared/board-meetings";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	grantRole,
	insertInternal,
	insertUser,
	refusalMessageFrom,
	setup,
	type TestBackend,
} from "../../test/fixtures";
import { api } from "../_generated/api";
import type { AccessRole } from "../auth/accessRights";

const { archive, meetings } = api.boardMeetings;
const docId = (number: number) => `document-${String(number).padStart(20, "0")}`;
const link = (number: number) => `https://docs.google.com/document/d/${docId(number)}/edit`;

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime("2026-12-28T12:00:00Z");
});
afterEach(() => vi.useRealTimers());

async function member(t: TestBackend, email: string, position: string, role: AccessRole) {
	const user = await insertUser(t, email);
	await grantRole(t, user._id, role);
	await insertInternal(t, user._id, position);
	return asUser(t, user);
}

async function setupArchive() {
	const { t } = await setup();
	return { t, board: await member(t, "leder@ifinavet.no", "Leder", "internal") };
}

describe("pasted rows", () => {
	it.each([
		["ISO date", "2026-11-24"],
		["Norwegian date", "24.11.2026"],
	])("reads a %s", (_, date) => {
		expect(
			parseArchivedMeetings(`${date}\tÅse, birk@ifinavet.no\tEline\t${link(1)}\tHastemøte, "FU"`),
		).toEqual({
			meetings: [
				{
					date: "2026-11-24",
					secretaries: ["Åse", "birk@ifinavet.no"],
					chairs: ["Eline"],
					docId: docId(1),
					name: 'Hastemøte, "FU"',
				},
			],
			problems: [],
		});
	});

	it("leaves out empty cells and skips empty rows", () => {
		const { meetings, problems } = parseArchivedMeetings(
			`\n2013-01-16\t\t\t${link(1)}\n\t\t\t\n2013-03-13\t \t\t${link(2)}\t\n`,
		);
		expect(problems).toEqual([]);
		expect(meetings).toEqual([
			{ date: "2013-01-16", docId: docId(1) },
			{ date: "2013-03-13", docId: docId(2) },
		]);
	});

	it.each([
		["an impossible date", `31.02.2026\t\t\t${link(1)}`, "Datoen må være som 24.11.2026."],
		["a header", "Dato\tReferent\tOrdstyrer\tLenke", "Datoen må være som 24.11.2026."],
		["no link", "24.11.2026\tÅse", "Lenken må gå til et dokument i Google Docs."],
		[
			"a long name",
			`24.11.2026\t\t\t${link(1)}\t${"a".repeat(121)}`,
			"Teksten kan ha høyst 120 tegn.",
		],
		[
			"an open quote",
			`24.11.2026\t\t\t${link(1)}\t"FU\n10.11.2026\t\t\t${link(2)}`,
			"Anførselstegnene går ikke opp.",
		],
	])("names the row with %s", (_, row, problem) => {
		expect(parseArchivedMeetings(`2026-01-22\t\t\t${link(9)}\n${row}`).problems).toEqual([
			`Rad 2: ${problem}`,
		]);
	});
});

describe("meetingSemester", () => {
	it.each([
		["2026-06-30", "spring"],
		["2026-07-01", "autumn"],
		["2026-07-27", "autumn"],
		["2026-12-04", "autumn"],
		["2027-01-12", "spring"],
	])("puts %s in %s", (date, term) => {
		expect(meetingSemester(date)).toEqual({ year: Number(date.slice(0, 4)), term });
	});
});

describe("archive access", () => {
	it("refuses everyone outside the board on every function", async () => {
		const { t, board } = await setupArchive();
		const row = { date: "2026-11-24", docId: docId(1) };
		await board.mutation(archive.add, { meetings: [row] });
		const [stored] = await board.query(archive.list, {});
		const outsiders = [
			await member(t, "intern@ifinavet.no", "Intern", "internal"),
			await member(t, "admin@ifinavet.no", "Intern", "admin"),
			asUser(t, await insertUser(t, "student@uio.no")),
			t,
		];
		for (const caller of outsiders) {
			const refusals = await Promise.all(
				[
					caller.query(archive.list, {}),
					caller.query(archive.get, { archiveId: stored?._id ?? "" }),
					caller.mutation(archive.add, { meetings: [row] }),
				].map(refusalMessageFrom),
			);
			expect(refusals.every((message) => message.startsWith("Unauthorized"))).toBe(true);
		}
	});
});

describe("archive", () => {
	it("stores 200 meetings, newest first, without touching planned meetings", async () => {
		const { board } = await setupArchive();
		const rows = Array.from({ length: 200 }, (_, index) => ({
			date: new Date(Date.UTC(2013, 0, 16) + index * 25 * 86_400_000).toISOString().slice(0, 10),
			docId: docId(index),
			...(index % 3 !== 0 && { secretaries: ["Bo Kåre"] }),
		}));
		expect(await board.mutation(archive.add, { meetings: rows })).toEqual({
			added: 200,
			updated: 0,
		});
		const stored = await board.query(archive.list, {});
		expect(stored.map(({ date }) => date)).toEqual(rows.map(({ date }) => date).reverse());
		expect(await board.query(meetings.list, {})).toMatchObject({ upcoming: [], past: [] });
	});

	it("updates a meeting that is pasted again", async () => {
		const { board } = await setupArchive();
		const row = { date: "2026-11-24", docId: docId(1), secretaries: ["Åse"] };
		await board.mutation(archive.add, { meetings: [row] });
		const again = [
			{ date: "2026-11-24", docId: docId(1), chairs: ["Eline"] },
			{ date: "2026-11-10", docId: docId(2) },
		];
		expect(await board.mutation(archive.add, { meetings: again })).toEqual({
			added: 1,
			updated: 1,
		});
		const [latest] = await board.query(archive.list, {});
		expect(latest).toEqual({
			_id: latest?._id,
			date: "2026-11-24",
			chair: "Eline",
			docUrl: link(1),
		});
		expect(await board.query(archive.get, { archiveId: latest?._id ?? "" })).toEqual(latest);
		expect(await board.query(archive.get, { archiveId: "unknown" })).toBeNull();
	});

	it("refers to users by email and keeps other names", async () => {
		const { t, board } = await setupArchive();
		const user = await insertUser(t, "birk@ifinavet.no", { firstName: "Birk", lastName: "Dahl" });
		const secretaries = ["Åse", "Birk@ifinavet.no"];
		await board.mutation(archive.add, {
			meetings: [
				{ date: "2026-11-24", docId: docId(1), secretaries, chairs: ["birk@ifinavet.no"] },
			],
		});
		const latest = async () => (await board.query(archive.list, {}))[0];
		expect(await latest()).toMatchObject({ secretary: "Åse og Birk Dahl", chair: "Birk Dahl" });
		await t.run((ctx) => ctx.db.patch(user._id, { lastName: "Lund" }));
		expect(await latest()).toMatchObject({ secretary: "Åse og Birk Lund", chair: "Birk Lund" });
	});

	it.each([
		["nothing", [], "Lim inn minst ett møte."],
		[
			"today",
			[{ date: "2026-12-28", docId: docId(1) }],
			"Bare møter som er holdt, kan legges i arkivet.",
		],
		["a bad date", [{ date: "2026-02-31", docId: docId(1) }], "Datoen må være som 24.11.2026."],
		[
			"a bad document",
			[{ date: "2026-01-22", docId: "../x" }],
			"Lenken må gå til et dokument i Google Docs.",
		],
		[
			"an unknown email",
			[{ date: "2026-01-22", docId: docId(1), chairs: ["borte@ifinavet.no"] }],
			"Fant ingen bruker med e-posten borte@ifinavet.no.",
		],
		[
			"501 meetings",
			Array.from({ length: 501 }, (_, index) => ({ date: "2020-01-13", docId: docId(index) })),
			"Arkivet har plass til 500 møter.",
		],
	])("refuses %s and stores nothing", async (_, rows, message) => {
		const { board } = await setupArchive();
		expect(await refusalMessageFrom(board.mutation(archive.add, { meetings: rows }))).toBe(message);
		expect(await board.query(archive.list, {})).toEqual([]);
	});
});
