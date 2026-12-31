import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setupSlack } from "../../../test/assistantSlack";
import { insertMember, requireValue } from "../../../test/fixtures";
import {
	CONTACT_ADDRESS,
	captureEmails,
	GROUP_ADDRESS,
	insertContact,
	listAll,
	PRIVATE_ADDRESS,
} from "../../../test/mail";
import type { Id } from "../../_generated/dataModel";
import { buildProposalMessage } from "./messages";

const TEXT = "Hei!\n\nVelkommen  til oss & dere *alle*.\n\nHilsen Test";
const QUESTION = { text: "<@UBOT> send e-post til bedriften" };

type Block = { type: string; text?: { type: string; text: string; emoji?: boolean } };
type Message = { blocks?: object[] };

const listTexts = ({ blocks = [] }: Message) =>
	(blocks as Block[]).flatMap(({ type, text }) =>
		type === "section" && text?.type === "plain_text" ? text.text : [],
	);

async function setupEmailCard({ to = CONTACT_ADDRESS, text = TEXT } = {}) {
	const sent = captureEmails();
	const input = { to, subject: "Velkommen", text };
	const slack = await setupSlack(
		[{ name: "propose_action", args: { action: "emails.send", input } }],
		"Send den med knappen på kortet.",
	);
	await insertContact(slack.t, slack.companyId);
	await slack.ask(QUESTION);
	const getCard = () => slack.getMessages().find(({ text }) => text === "Send e-post");
	return { ...slack, sent, getCard, card: getCard() };
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime("2026-12-29T10:00:00Z");
	vi.stubEnv("OPENROUTER_API_KEY", "key");
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("Slack email card", () => {
	it("shows the whole email and sends it unchanged after a click", async () => {
		const slack = await setupEmailCard();
		const card = structuredClone(requireValue(slack.card));
		expect(slack.sent).toEqual([]);
		expect(await listAll(slack.t, "emails")).toEqual([]);
		expect(listTexts(card)).toEqual([
			[
				"Fra: Test Testesen (intern@ifinavet.no)",
				"Svar går til: intern@ifinavet.no",
				`Til: ${CONTACT_ADDRESS}`,
				"Blindkopi: intern@ifinavet.no",
				"Emne: Velkommen",
			].join("\n"),
			TEXT,
		]);
		await slack.click("confirm", card);
		await slack.click("confirm", card);
		expect(slack.sent).toMatchObject([
			{
				from: "Test Testesen <intern@ifinavet.no>",
				replyTo: ["intern@ifinavet.no"],
				to: [CONTACT_ADDRESS],
				cc: [],
				bcc: ["intern@ifinavet.no"],
				subject: "Velkommen",
				text: TEXT,
			},
		]);
		expect(JSON.stringify(slack.getCard()?.blocks)).toContain("✅ På vei");
	});

	it("sends nothing when the sender changed after the card was posted", async () => {
		const slack = await setupEmailCard();
		const card = structuredClone(requireValue(slack.card));
		await slack.t.run(async (ctx) => {
			const [draft] = await ctx.db.query("emailDrafts").collect();
			if (draft) await ctx.db.patch(draft._id, { from: "Web", version: 2 });
		});
		await slack.click("confirm", card);
		expect(slack.sent).toEqual([]);
		expect(JSON.stringify(slack.getCard()?.blocks)).toContain("endret siden du så den");
	});

	it("has one card when Slack delivers the question twice", async () => {
		const slack = await setupEmailCard();
		const messages = slack.getMessages();
		await slack.ask(QUESTION);
		expect(slack.getMessages()).toEqual(messages);
		expect(await listAll(slack.t, "emailDrafts")).toHaveLength(1);
		expect(slack.sent).toEqual([]);
	});

	it("refuses a click from a colleague", async () => {
		const slack = await setupEmailCard();
		await insertMember(slack.t, "super-admin", "ola@ifinavet.no");
		slack.directory.slackUsers.push({ id: "U2", email: "ola@ifinavet.no", name: "Ola Lie" });
		await slack.click("confirm", requireValue(slack.card), "U2");
		expect(slack.sent).toEqual([]);
	});

	it("sends nothing when the person writes yes instead of clicking", async () => {
		const slack = await setupEmailCard();
		await slack.ask({ text: "<@UBOT> ja, send", ts: "101.000001", thread_ts: "100.000001" });
		expect(slack.sent).toEqual([]);
		expect(await listAll(slack.t, "emails")).toEqual([]);
	});

	it("shows no private email in a channel", async () => {
		const slack = await setupEmailCard({ to: PRIVATE_ADDRESS });
		expect(await listAll(slack.t, "emailDrafts")).toEqual([]);
		const posts = slack.getCalls("chat.postMessage");
		expect(JSON.stringify(posts.map(({ body }) => body))).not.toContain(PRIVATE_ADDRESS);
		expect(slack.sent).toEqual([]);
	});

	it.each([
		["too long", "ord ".repeat(800)],
		["markup", "Hei <b>du</b>"],
		["escaped text", "Hei &amp; hopp"],
	])("cannot send text that Slack does not show exactly: %s", async (_name, text) => {
		const slack = await setupEmailCard({ text });
		const card = requireValue(slack.card);
		expect(listTexts(card)).toEqual([]);
		expect(JSON.stringify(card.blocks)).toContain("Slack kan ikke vise hele e-posten");
		expect(JSON.stringify(card.blocks)).toContain("/assistant|Åpne Spør Odin");
		await expect(slack.click("confirm", card)).rejects.toThrow("No button");
	});
});

describe("buildProposalMessage", () => {
	const build = (text: string) => {
		const email = {
			draftId: "d1" as Id<"emailDrafts">,
			version: 1,
			from: `Web i Navet <${GROUP_ADDRESS}>`,
			replyTo: [GROUP_ADDRESS],
			to: [CONTACT_ADDRESS],
			cc: [],
			bcc: ["skjult@annet.invented"],
			subject: "Emne",
			text,
			senders: [],
		};
		const card = { title: "Send e-post", changes: [], path: "/assistant" };
		return buildProposalMessage({ card, status: "open", isStraffepils: false, email }, "p1");
	};

	it.each([
		[3000, true],
		[3001, false],
	])("with %i characters", (length, canSend) => {
		const { blocks = [] } = build("a".repeat(length));
		expect(JSON.stringify(blocks).includes("Send e-posten")).toBe(canSend);
	});

	it("opens every part and shows the blind copy", () => {
		const { blocks = [] } = build("Hei :smile:");
		const sections = (blocks as (Block & { expand?: boolean })[]).filter(
			({ text }) => text?.type === "plain_text",
		);
		expect(sections).toHaveLength(2);
		for (const { expand, text } of sections) expect([expand, text?.emoji]).toEqual([true, false]);
		expect(sections[0]?.text?.text).toContain("Blindkopi: skjult@annet.invented");
	});
});
