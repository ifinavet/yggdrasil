import { BOARD_MEETINGS_FOLDER_ID } from "@workspace/shared/constants";
import { SYSTEM_ALERTS_CHANNEL } from "@workspace/shared/slack/channels";
import { exportPKCS8, generateKeyPair } from "jose";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	getRefusalMessage,
	grantRole,
	insertInternal,
	insertPosition,
	insertUser,
	setup,
} from "../../test/fixtures";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";

const { actions, archive, meetings, settings } = api.boardMeetings;

const SETTINGS = {
	firstDate: "2027-01-12",
	lastDate: "2027-05-18",
	intervalWeeks: 2 as const,
	time: "07:30",
	room: "R&D <Awk>",
	noticeDays: 7 as const,
	channel: { id: "C1", name: "styret" },
	template: { id: "template", name: "Mal-styremøte" },
	secretaries: [],
};

type Call = { method: string; url: URL; body: Record<string, unknown> };
type File = {
	id: string;
	name: string;
	parents: string[];
	mimeType?: string;
	appProperties?: Record<string, string>;
};

let privateKey = "";
beforeAll(async () => {
	privateKey = await exportPKCS8(
		(await generateKeyPair("RS256", { extractable: true })).privateKey,
	);
});

function fakeServices() {
	const files: File[] = [];
	const calls: Call[] = [];
	const slack: { channel: string; text: string }[] = [];
	const state = {
		googleStatus: 200,
		markdown: "**Referat**\n\n![][image1]\n\nSlutt\n\n[image1]: <data:image/png;base64,AAAA>\n",
		text: "Dato:\nOrdstyrer:\nReferent:\n{{styret}}\n{{forrige møte}}\n",
	};

	function fakeGoogleApi({ method, url, body }: Call) {
		if (url.pathname.endsWith("/token"))
			return Response.json({ access_token: "token", expires_in: 3600 });
		if (state.googleStatus !== 200)
			return Response.json({ error: { message: "nei" } }, { status: state.googleStatus });
		if (url.pathname.endsWith("/export"))
			return new Response(state.markdown, { headers: { "Content-Type": "text/x-markdown" } });
		if (url.pathname.startsWith("/v1/documents"))
			return Response.json({
				body: {
					content: [
						{
							paragraph: {
								elements: [{ startIndex: 5, textRun: { content: "Se Styremøte 12.01\n" } }],
							},
						},
					],
				},
			});
		if (method === "GET") {
			const query = url.searchParams.get("q") ?? "";
			const matches = files.filter(
				(file) =>
					file.parents.some((parent) => query.includes(`'${parent}' in parents`)) &&
					(!query.includes("name = ") || query.includes(`name = '${file.name}'`)) &&
					(!query.includes("appProperties") ||
						query.includes(`value = '${file.appProperties?.boardMeetingId}'`)),
			);
			return Response.json({ files: matches });
		}
		if (method === "PATCH") {
			const file = files.find(({ id }) => url.pathname.endsWith(id));
			Object.assign(file ?? {}, body, {
				appProperties: { ...file?.appProperties, ...(body.appProperties as object) },
			});
			return Response.json(file);
		}
		const file = { ...body, id: `file-${files.length + 1}` } as File;
		files.push(file);
		return Response.json(file);
	}

	vi.stubGlobal(
		"fetch",
		vi.fn(async (input: string | URL, init: RequestInit = {}) => {
			const url = new URL(String(input));
			const raw = String(init.body ?? "");
			if (url.hostname === "slack.com") {
				const params = new URLSearchParams(raw);
				if (url.pathname.endsWith("chat.postMessage"))
					slack.push({ channel: params.get("channel") ?? "", text: params.get("text") ?? "" });
				return Response.json({ ok: true, messages: [], channels: [] });
			}
			const call: Call = {
				method: init.method ?? "GET",
				url,
				body: raw.startsWith("{") ? JSON.parse(raw) : {},
			};
			calls.push(call);
			return fakeGoogleApi(call);
		}),
	);
	const listReplacements = () =>
		calls
			.filter(({ url }) => url.pathname.endsWith(":batchUpdate"))
			.flatMap(
				({ body }) =>
					body.requests as {
						replaceAllText?: { containsText: { text: string }; replaceText: string };
						updateTextStyle?: unknown;
					}[],
			);
	return { files, calls, slack, state, listReplacements };
}

async function setupNotices(now: string) {
	vi.setSystemTime(now);
	const services = fakeServices();
	const { t } = await setup();
	const people = [
		{ email: "leder@ifinavet.no", firstName: "Åse", position: "Leder", rank: 1 },
		{ email: "nest@ifinavet.no", firstName: "Birk", position: "Nestleder", rank: 2 },
	];
	const users = [];
	for (const { email, firstName, position, rank } of people) {
		const user = await insertUser(t, email, { firstName });
		await grantRole(t, user._id, "internal");
		await insertInternal(t, user._id, position, {
			positionId: await insertPosition(t, position, { rank }),
		});
		users.push(user);
	}
	const board = asUser(t, users[0] as (typeof users)[number]);
	await board.mutation(settings.save, SETTINGS);
	const run = async () => {
		await t.mutation(internal.boardMeetings.notices.startDueNotices, {});
		await t.finishAllScheduledFunctions(vi.runAllTimers);
	};
	const listUpcoming = async () => (await board.query(meetings.list, {})).upcoming;
	const [chair, deputy] = users.map(({ _id }) => _id) as [Id<"users">, Id<"users">];
	return { t, board, chair, deputy, run, listUpcoming, ...services };
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubEnv("GOOGLE_SERVICE_ACCOUNT_EMAIL", "service@example.test");
	vi.stubEnv("GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY", privateKey);
	vi.stubEnv("GOOGLE_WORKSPACE_ADMIN_EMAIL", "admin@example.test");
	vi.stubEnv("SLACK_BOT_TOKEN", "xoxb-test");
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

describe("board meeting invitations", () => {
	it("waits until 09:00 Oslo time seven days before", async () => {
		const { run, slack, files } = await setupNotices("2027-01-05T07:59:00Z");
		await run();
		expect(slack).toEqual([]);
		vi.setSystemTime("2027-01-05T08:00:00Z");
		await run();
		expect(slack).toHaveLength(1);
		expect(files.map(({ name }) => name)).toEqual(["2027", "V27", "Styremøte 12.01"]);
	});

	it("copies the template, fills it in and posts one notice", async () => {
		const { run, slack, files, listReplacements, listUpcoming } =
			await setupNotices("2027-01-05T10:00:00Z");
		await run();
		await run();
		expect(files.map(({ parents }) => parents[0])).toEqual([
			BOARD_MEETINGS_FOLDER_ID,
			"file-1",
			"file-2",
		]);
		expect(listReplacements().map(({ replaceAllText }) => replaceAllText?.replaceText)).toEqual([
			"Dato: 12.01",
			"Ordstyrer: Åse",
			"Referent:",
			"Åse:\n\nBirk:",
			"",
		]);
		expect(slack).toEqual([
			{
				channel: "C1",
				text: [
					"*Neste styremøte*",
					"📍 R&amp;D &lt;Awk&gt;",
					"🕢 Kl. 07:30, tirsdag 12. januar",
					"<https://docs.google.com/document/d/file-3/edit|Åpne saksliste>",
				].join("\n"),
			},
		]);
		expect((await listUpcoming())[0]).toMatchObject({
			status: "sent",
			noticeDate: "2027-01-05",
			docUrl: "https://docs.google.com/document/d/file-3/edit",
		});
	});

	it("reuses the folders and links the previous minutes", async () => {
		const { run, files, listReplacements } = await setupNotices("2027-01-05T10:00:00Z");
		await run();
		vi.setSystemTime("2027-01-19T10:00:00Z");
		await run();
		expect(files.map(({ name }) => name)).toEqual([
			"2027",
			"V27",
			"Styremøte 12.01",
			"Styremøte 26.01",
		]);
		expect(listReplacements().at(-1)?.updateTextStyle).toEqual({
			range: { startIndex: 8, endIndex: 23 },
			textStyle: { link: { url: "https://docs.google.com/document/d/file-3/edit" } },
			fields: "link",
		});
	});

	it("names the latest archived meeting before the first one in Bifrost", async () => {
		const { t, run, listReplacements } = await setupNotices("2027-01-05T10:00:00Z");
		await t.run(async (ctx) => {
			for (const [date, docId] of [
				["2026-11-10", "document-00000000000000000001"],
				["2026-11-24", "document-00000000000000000002"],
			] as const)
				await ctx.db.insert("boardMeetingArchive", { date, docId });
		});
		await run();
		expect(listReplacements().map(({ replaceAllText }) => replaceAllText?.replaceText)).toContain(
			"Styremøte 24.11",
		);
	});

	it("does not send for a cancelled meeting or a day in Easter week", async () => {
		const { board, run, slack, listUpcoming } = await setupNotices("2027-01-04T10:00:00Z");
		const [first] = await listUpcoming();
		if (!first) throw new Error("Expected a meeting.");
		await board.mutation(meetings.cancel, { meetingId: first._id });
		vi.setSystemTime("2027-01-05T10:00:00Z");
		await run();
		expect(slack).toEqual([]);
		vi.setSystemTime("2027-03-16T10:00:00Z");
		await run();
		expect(slack).toEqual([]);
	});

	it("shows a Google failure, alerts once and recovers without a second document", async () => {
		const { run, slack, state, files, listUpcoming } = await setupNotices("2027-01-05T10:00:00Z");
		state.googleStatus = 403;
		await run();
		await run();
		expect((await listUpcoming())[0]).toMatchObject({
			status: "failed",
			error: "Google svarte 403 da vi skulle finne mappen 2027.",
		});
		expect(slack.map(({ channel }) => channel)).toEqual([SYSTEM_ALERTS_CHANNEL]);
		state.googleStatus = 200;
		await run();
		expect((await listUpcoming())[0]).toMatchObject({ status: "sent" });
		expect(slack.map(({ channel }) => channel)).toEqual([SYSTEM_ALERTS_CHANNEL, "C1"]);
		expect(files.filter(({ name }) => name.startsWith("Styremøte"))).toHaveLength(1);
	});

	it("continues on a document that was copied but not filled in", async () => {
		const { t, run, files, listUpcoming, listReplacements } =
			await setupNotices("2027-01-05T10:00:00Z");
		const [first] = await listUpcoming();
		files.push(
			{ id: "year", name: "2027", parents: [BOARD_MEETINGS_FOLDER_ID] },
			{ id: "term", name: "V27", parents: ["year"] },
			{
				id: "copied",
				name: "Styremøte 12.01",
				parents: ["term"],
				appProperties: { boardMeetingId: String(first?._id) },
			},
		);
		await run();
		expect(files).toHaveLength(3);
		expect(listReplacements()).not.toEqual([]);
		const stored = await t.run((ctx) => ctx.db.query("boardMeetings").first());
		expect(stored?.docId).toBe("copied");
	});
});

describe("changes after the invitation", () => {
	async function setupSent() {
		const context = await setupNotices("2027-01-05T10:00:00Z");
		await context.run();
		const [first] = await context.listUpcoming();
		if (!first) throw new Error("Expected a meeting.");
		context.slack.length = 0;
		return { ...context, meetingId: first._id };
	}

	it("posts the new date once and updates the document", async () => {
		const { t, board, run, slack, files, listReplacements, meetingId } = await setupSent();
		await board.mutation(meetings.reschedule, {
			meetingId,
			date: "2027-01-13",
			time: "08:15",
			room: "Awk",
		});
		await t.finishAllScheduledFunctions(vi.runAllTimers);
		await run();
		expect(slack.map(({ text }) => text)).toEqual([
			[
				"*Styremøtet tirsdag 12. januar er flyttet*",
				"📍 Awk",
				"🕢 Kl. 08:15, onsdag 13. januar",
				"<https://docs.google.com/document/d/file-3/edit|Åpne saksliste>",
			].join("\n"),
		]);
		expect(files.at(-1)?.name).toBe("Styremøte 13.01");
		expect(listReplacements().at(-1)?.replaceAllText).toEqual({
			containsText: { text: "Dato: 12.01", matchCase: true },
			replaceText: "Dato: 13.01",
		});
	});

	it("posts a new room without touching the document", async () => {
		const { t, board, slack, calls, meetingId } = await setupSent();
		const previousCallCount = calls.length;
		await board.mutation(meetings.reschedule, {
			meetingId,
			date: "2027-01-12",
			time: "07:30",
			room: "Python",
		});
		await t.finishAllScheduledFunctions(vi.runAllTimers);
		expect(slack[0]?.text).toContain("har fått nytt tidspunkt eller rom");
		expect(calls).toHaveLength(previousCallCount);
	});

	it("posts a cancellation in the channel of the invitation", async () => {
		const { t, board, slack, meetingId } = await setupSent();
		await board.mutation(settings.save, { ...SETTINGS, channel: { id: "C2", name: "annen" } });
		await board.mutation(meetings.cancel, { meetingId });
		await t.finishAllScheduledFunctions(vi.runAllTimers);
		expect(slack).toEqual([{ channel: "C1", text: "*Styremøtet tirsdag 12. januar er avlyst*" }]);
	});

	it("posts nothing when the change is undone, even if the job runs in between", async () => {
		const { t, board, run, slack, meetingId } = await setupSent();
		await board.mutation(meetings.cancel, { meetingId });
		await t.mutation(internal.boardMeetings.notices.startDueNotices, {});
		await board.mutation(meetings.undo, { meetingId });
		await run();
		expect(slack).toEqual([]);
	});
});

describe("referent", () => {
	async function setupReferent() {
		const context = await setupNotices("2027-01-04T10:00:00Z");
		const { board, chair, deputy, run, t } = context;
		await board.mutation(settings.save, { ...SETTINGS, secretaries: [chair, deputy] });
		vi.setSystemTime("2027-01-05T10:00:00Z");
		await run();
		const [first] = await context.listUpcoming();
		if (!first) throw new Error("Expected a meeting.");
		const choose = async (userId: Id<"users">) => {
			await board.mutation(meetings.setSecretary, { meetingId: first._id, userId });
		};
		const settle = () => t.finishAllScheduledFunctions(vi.runAllTimers);
		return { ...context, first, choose, settle };
	}

	it("is written in the notice and the document", async () => {
		const { slack, listReplacements, first } = await setupReferent();
		expect(first.secretary).toBe("Åse");
		expect(slack[0]?.text).toContain("\nReferent: Åse\n");
		expect(listReplacements().map(({ replaceAllText }) => replaceAllText)).toContainEqual({
			containsText: { text: "Referent:", matchCase: true },
			replaceText: "Referent: Åse",
		});
	});

	it("posts a new referent once and updates the document", async () => {
		const { slack, listReplacements, choose, settle, run, deputy } = await setupReferent();
		slack.length = 0;
		await choose(deputy);
		await settle();
		await run();
		expect(slack.map(({ text }) => text)).toEqual([
			[
				"*Styremøtet tirsdag 12. januar har fått ny referent*",
				"📍 R&amp;D &lt;Awk&gt;",
				"🕢 Kl. 07:30, tirsdag 12. januar",
				"Referent: Birk",
				"<https://docs.google.com/document/d/file-3/edit|Åpne saksliste>",
			].join("\n"),
		]);
		expect(listReplacements().at(-1)?.replaceAllText).toEqual({
			containsText: { text: "Referent: Åse", matchCase: true },
			replaceText: "Referent: Birk",
		});
	});

	it("posts nothing when the choice is undone", async () => {
		const { board, slack, choose, settle, run, deputy, first, listUpcoming } =
			await setupReferent();
		slack.length = 0;
		await choose(deputy);
		await board.mutation(meetings.undo, { meetingId: first._id });
		await settle();
		await run();
		expect(slack).toEqual([]);
		expect((await listUpcoming())[0]?.secretary).toBe("Åse");
	});

	it("passes the turn on after the first meeting", async () => {
		const { slack, run } = await setupReferent();
		vi.setSystemTime("2027-01-19T10:00:00Z");
		await run();
		expect(slack.at(-1)?.text).toContain("Referent: Birk");
	});
});

describe("settings options", () => {
	it("reports each service that is not connected", async () => {
		const { board } = await setupNotices("2027-01-05T10:00:00Z");
		vi.stubEnv("SLACK_BOT_TOKEN", "");
		vi.stubEnv("GOOGLE_SERVICE_ACCOUNT_EMAIL", "");
		expect(await board.action(api.boardMeetings.actions.listOptions, {})).toEqual({
			channels: [],
			templates: [],
			problems: ["Slack er ikke koblet til Bifrost her.", "Google er ikke koblet til Bifrost her."],
		});
	});
});

describe("chair", () => {
	it("keeps the leader who held the meeting", async () => {
		const { t, board, chair, deputy, run, listUpcoming } =
			await setupNotices("2027-01-05T10:00:00Z");
		const [first] = await listUpcoming();
		const meetingId = String(first?._id);
		await run();
		await t.run(async (ctx) => {
			const members = await ctx.db.query("internals").collect();
			const [leader, second] = [chair, deputy].map((id) =>
				members.find((row) => row.userId === id),
			);
			if (!leader || !second) throw new Error("missing member");
			await ctx.db.patch(leader._id, { positionId: second.positionId });
			await ctx.db.patch(second._id, { positionId: leader.positionId });
		});
		const loadChair = async () => (await board.query(meetings.get, { meetingId }))?.chair;
		expect(await loadChair()).toBe("Birk");
		vi.setSystemTime("2027-01-13T10:00:00Z");
		expect(await loadChair()).toBe("Åse");
	});
});

describe("reading minutes", () => {
	const DOC_ID = "document-0000000000000001";

	async function setupMinutes() {
		const context = await setupNotices("2027-01-05T10:00:00Z");
		await context.t.run((ctx) =>
			ctx.db.insert("boardMeetingArchive", { date: "2026-11-24", docId: DOC_ID }),
		);
		const [archived] = await context.board.query(archive.list, {});
		if (!archived) throw new Error("missing meeting");
		return { ...context, archived };
	}

	it("exports an archived document without its images", async () => {
		const { board, archived, calls } = await setupMinutes();
		expect(await board.action(actions.readMinutes, { id: archived._id })).toBe(
			"**Referat**\n\n\n\nSlutt",
		);
		const { url } = calls.at(-1) as Call;
		expect(url.pathname).toBe(`/drive/v3/files/${DOC_ID}/export`);
		expect(url.searchParams.get("mimeType")).toBe("text/markdown");
	});

	it("exports the document of a planned meeting", async () => {
		const { board, run, listUpcoming, calls } = await setupNotices("2027-01-05T10:00:00Z");
		await run();
		const [meeting] = await listUpcoming();
		await board.action(actions.readMinutes, { id: String(meeting?._id) });
		expect(calls.at(-1)?.url.pathname).toBe("/drive/v3/files/file-3/export");
	});

	it("refuses a meeting without a document and an unknown id", async () => {
		const { board, listUpcoming } = await setupMinutes();
		const [meeting] = await listUpcoming();
		for (const id of [String(meeting?._id), DOC_ID, ""])
			expect(await getRefusalMessage(board.action(actions.readMinutes, { id }))).toBe(
				"Møtet har ikke noe dokument.",
			);
	});

	it("refuses people outside the board before asking Google", async () => {
		const { t, archived, calls } = await setupMinutes();
		const outsiders = [t, asUser(t, await insertUser(t, "student@uio.no"))];
		for (const role of ["internal", "admin"] as const) {
			const user = await insertUser(t, `${role}@ifinavet.no`);
			await grantRole(t, user._id, role);
			await insertInternal(t, user._id, "Intern");
			outsiders.push(asUser(t, user));
		}
		calls.length = 0;
		for (const caller of outsiders)
			expect(
				await getRefusalMessage(caller.action(actions.readMinutes, { id: archived._id })),
			).toContain("Bare styret");
		expect(calls).toEqual([]);
	});

	it("tells when Google refuses the file", async () => {
		const { board, archived, state } = await setupMinutes();
		state.googleStatus = 403;
		expect(await getRefusalMessage(board.action(actions.readMinutes, { id: archived._id }))).toBe(
			"Google svarte 403 da vi skulle lese referatet.",
		);
	});
});
