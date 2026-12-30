import { getMeetingSemester } from "@workspace/shared/board-meetings";
import type { WithoutSystemFields } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	getRefusalMessage,
	grantRole,
	insertInternal,
	insertUser,
	setup,
	type TestBackend,
} from "../../test/fixtures";
import { api } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { AccessRole } from "../auth/accessRights";

const { archive, meetings } = api.boardMeetings;
const buildDocId = (number: number) => `document-${String(number).padStart(20, "0")}`;
const insert = (t: TestBackend, row: WithoutSystemFields<Doc<"boardMeetingArchive">>) =>
	t.run((ctx) => ctx.db.insert("boardMeetingArchive", row));

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime("2026-12-28T12:00:00Z");
});
afterEach(() => vi.useRealTimers());

async function createMember(t: TestBackend, email: string, position: string, role: AccessRole) {
	const user = await insertUser(t, email);
	await grantRole(t, user._id, role);
	await insertInternal(t, user._id, position);
	return asUser(t, user);
}

async function setupArchive() {
	const { t } = await setup();
	return { t, board: await createMember(t, "leder@ifinavet.no", "Leder", "internal") };
}

describe("getMeetingSemester", () => {
	it.each([
		["2026-06-30", "spring"],
		["2026-07-01", "autumn"],
		["2026-07-27", "autumn"],
		["2026-12-04", "autumn"],
		["2027-01-12", "spring"],
	])("puts %s in %s", (date, term) => {
		expect(getMeetingSemester(date)).toEqual({ year: Number(date.slice(0, 4)), term });
	});
});

describe("archive access", () => {
	it("refuses everyone outside the board on every function", async () => {
		const { t } = await setupArchive();
		const archiveId = await insert(t, { date: "2026-11-24", docId: buildDocId(1) });
		const outsiders = [
			await createMember(t, "intern@ifinavet.no", "Intern", "internal"),
			await createMember(t, "admin@ifinavet.no", "Intern", "admin"),
			asUser(t, await insertUser(t, "student@uio.no")),
			t,
		];
		for (const caller of outsiders) {
			const refusals = await Promise.all(
				[caller.query(archive.list, {}), caller.query(archive.get, { archiveId })].map(
					getRefusalMessage,
				),
			);
			expect(refusals.every((message) => message.startsWith("Unauthorized"))).toBe(true);
		}
	});
});

describe("archive", () => {
	it("lists 200 meetings, newest first, without touching planned meetings", async () => {
		const { t, board } = await setupArchive();
		const rows = Array.from({ length: 200 }, (_, index) => ({
			date: new Date(Date.UTC(2013, 0, 16) + index * 25 * 86_400_000).toISOString().slice(0, 10),
			docId: buildDocId(index),
			...(index % 3 !== 0 && { secretaries: [{ name: "Bo Kåre" }] }),
		}));
		for (const row of rows) await insert(t, row);
		const stored = await board.query(archive.list, {});
		expect(stored.map(({ date }) => date)).toEqual(rows.map(({ date }) => date).reverse());
		expect(await board.query(meetings.list, {})).toMatchObject({ upcoming: [], past: [] });
	});

	it("opens one meeting", async () => {
		const { t, board } = await setupArchive();
		const archiveId = await insert(t, {
			date: "2026-11-24",
			docId: buildDocId(1),
			chairs: [{ name: "Eline" }],
		});
		expect(await board.query(archive.get, { archiveId })).toEqual({
			_id: archiveId,
			date: "2026-11-24",
			chair: "Eline",
			docUrl: `https://docs.google.com/document/d/${buildDocId(1)}/edit`,
		});
		expect(await board.query(archive.get, { archiveId: "unknown" })).toBeNull();
	});

	it("shows the current name of users and keeps other names", async () => {
		const { t, board } = await setupArchive();
		const user = await insertUser(t, "birk@ifinavet.no", { firstName: "Birk", lastName: "Dahl" });
		const birk = { userId: user._id };
		await insert(t, {
			date: "2026-11-24",
			docId: buildDocId(1),
			secretaries: [{ name: "Åse" }, birk],
			chairs: [birk],
		});
		const loadLatestRow = async () => (await board.query(archive.list, {}))[0];
		expect(await loadLatestRow()).toMatchObject({
			secretary: "Åse og Birk Dahl",
			chair: "Birk Dahl",
		});
		await t.run((ctx) => ctx.db.patch(user._id, { lastName: "Lund" }));
		expect(await loadLatestRow()).toMatchObject({
			secretary: "Åse og Birk Lund",
			chair: "Birk Lund",
		});
	});
});
