import { DAY_MS } from "@workspace/shared/time";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setupMember } from "../../test/assistant";
import {
	insertAccount,
	insertEvent,
	insertOrganizer,
	requireValue,
	setup,
} from "../../test/fixtures";
import { internal } from "../_generated/api";
import type { ActionCtx } from "../functions";
import { reminders } from "./lookups/reminders";

const SLACK_ID = "U1";
const input = { text: "Ring <Fjordkode> om mat", date: "2026-12-31", time: "09:00" };

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime("2026-12-29T10:00:00Z");
	vi.stubEnv("SLACK_BOT_TOKEN", "");
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
});

async function setupReminders() {
	const { t, companyId } = await setup();
	const kari = await setupMember(t, { firstName: "Kari" });
	const accountId = await insertAccount(t, kari._id, "kari@ifinavet.no", {
		slackUserId: SLACK_ID,
	});
	const listMessages = () => t.run((ctx) => ctx.db.query("slackSystemDeliveries").collect());
	const listReminders = () => t.run((ctx) => ctx.db.query("assistantReminders").collect());
	async function waitUntil(time: string) {
		vi.advanceTimersByTime(Date.parse(time) - Date.now());
		await t.finishInProgressScheduledFunctions();
	}
	const sendDeadlines = async () => {
		await t.mutation(internal.assistant.reminders.startDeadlineNotices, {});
		await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(1));
	};
	return { t, companyId, kari, accountId, listMessages, listReminders, waitUntil, sendDeadlines };
}

const findReminders = ({ caller }: Awaited<ReturnType<typeof setupMember>>, isChannel = false) =>
	reminders.find({ runQuery: caller.query } as unknown as ActionCtx, {}, isChannel);

describe("reminders", () => {
	it("arrive in Slack at the right time, and are erased", async () => {
		const { kari, listMessages, listReminders, waitUntil } = await setupReminders();
		const { card } = await kari.runAction("reminders.create", input);
		expect(card?.changes).toEqual([
			{ label: "Påminnelse", to: input.text },
			{ label: "Når", to: "torsdag 31. desember kl. 09:00" },
		]);
		expect(await listReminders()).toHaveLength(1);
		await waitUntil("2026-12-31T07:59:00Z");
		expect(await listMessages()).toEqual([]);
		await waitUntil("2026-12-31T08:00:01Z");
		expect(await listMessages()).toMatchObject([
			{ channel: SLACK_ID, text: expect.stringContaining("Ring &lt;Fjordkode&gt; om mat") },
		]);
		expect(await listReminders()).toEqual([]);
	});

	it("use nine in the morning when only the day is known", async () => {
		const { kari, listReminders } = await setupReminders();
		await kari.runAction("reminders.create", { text: "Mat", date: "2027-01-05" });
		expect(await listReminders()).toMatchObject([{ remindAt: Date.parse("2027-01-05T08:00:00Z") }]);
	});

	it("do not arrive after they are deleted, or when the person has left", async () => {
		const { t, kari, listMessages, listReminders, waitUntil } = await setupReminders();
		await kari.runAction("reminders.create", input);
		await kari.runAction("reminders.create", { ...input, text: "Book rom" });
		await kari.runAction("reminders.remove", { text: "Book rom" });
		expect(await listReminders()).toMatchObject([{ text: input.text }]);
		await t.run(async (ctx) => {
			const rights = await ctx.db
				.query("accessRights")
				.withIndex("by_userId", (q) => q.eq("userId", kari._id))
				.first();
			if (rights) await ctx.db.delete(rights._id);
		});
		await waitUntil("2027-01-02T08:00:00Z");
		expect(await listMessages()).toEqual([]);
	});

	it.each([
		["a time that has passed", { date: "2026-12-28" }, "frem i tid"],
		["a time in two years", { date: "2028-12-28" }, "ett år"],
	])("refuse %s", async (_, change, problem) => {
		const { kari, listReminders } = await setupReminders();
		expect(await kari.getProblem("reminders.create", { ...input, ...change })).toContain(problem);
		expect(await listReminders()).toEqual([]);
	});

	it("need an active Slack account", async () => {
		const { t, kari, accountId } = await setupReminders();
		await t.run((ctx) => ctx.db.patch(accountId, { slackDeactivatedAt: Date.now() }));
		expect(await kari.getProblem("reminders.create", input)).toContain("Slack-kontoen");
		expect(await kari.getProblem("reminders.setDeadlineNotices", { isEnabled: true })).toContain(
			"Slack-kontoen",
		);
	});

	it("are seen and deleted only by the one who made them, and never in a channel", async () => {
		const { t, kari, listReminders } = await setupReminders();
		await kari.runAction("reminders.create", input);
		expect(await findReminders(kari)).toMatchObject({
			isRestricted: true,
			data: { hasDeadlineNotices: false, reminders: [{ text: input.text }] },
		});
		expect(await findReminders(kari, true)).toContain("direktemelding");
		const ola = await setupMember(t, { firstName: "Ola" });
		expect(await findReminders(ola)).toMatchObject({ data: { reminders: [] } });
		expect(await ola.getProblem("reminders.remove", { text: "Ring" })).toContain("Fant ikke");
		expect(
			await kari.caller.mutation(internal.assistant.proposalDrafts.propose, {
				action: "reminders.create",
				input,
				isChannel: true,
			}),
		).toEqual({ problem: expect.stringContaining("direktemelding") });
		expect(await listReminders()).toHaveLength(1);
	});

	it("with the same text are told apart by their id", async () => {
		const { kari, listReminders } = await setupReminders();
		await kari.runAction("reminders.create", input);
		await kari.runAction("reminders.create", { ...input, date: "2027-01-05" });
		const { text } = input;
		const [first, second] = await listReminders();
		expect(await kari.getProblem("reminders.remove", { text })).toContain(first?._id);
		await kari.runAction("reminders.remove", { text, reminderId: first?._id ?? "" });
		expect(await listReminders()).toEqual([second]);
	});

	it("are erased with the account while they wait to be sent", async () => {
		const { t, kari, listMessages, waitUntil } = await setupReminders();
		await kari.runAction("reminders.create", input);
		await waitUntil("2026-12-31T08:00:01Z");
		expect(await listMessages()).toMatchObject([{ status: "pending" }]);
		await t.mutation(internal.users.clerk.mutations.deleteFromClerk, {
			clerkUserId: kari.externalId,
		});
		expect(await listMessages()).toMatchObject([{ status: "cancelled", text: "" }]);
	});

	it("disappear with the account", async () => {
		const { t, kari, listReminders } = await setupReminders();
		await kari.runAction("reminders.create", input);
		await kari.runAction("reminders.setDeadlineNotices", { isEnabled: true });
		await t.mutation(internal.users.clerk.mutations.deleteFromClerk, {
			clerkUserId: kari.externalId,
		});
		expect(await listReminders()).toEqual([]);
		expect(await t.run((ctx) => ctx.db.query("assistantDeadlineNotices").collect())).toEqual([]);
	});
});

describe("notices about deadlines", () => {
	async function setupDeadline() {
		const scenario = await setupReminders();
		const { t, companyId, kari } = scenario;
		const eventId = await insertEvent(t, companyId, {
			title: "Bedpres & mat",
			eventStart: Date.now() + 7 * DAY_MS,
			registrationOpens: Date.now() + 2 * DAY_MS,
			published: false,
		});
		await insertOrganizer(t, eventId, kari._id);
		const { events } = await kari.caller.query(internal.assistant.eventTasks.list, {});
		const dueDates = (events[0]?.remainingSteps ?? []).flatMap(({ dueDate }) => dueDate ?? []);
		return { ...scenario, eventId, dueDates };
	}

	it("come once a day to those who asked, about their own events", async () => {
		const { t, kari, eventId, dueDates, listMessages, sendDeadlines } = await setupDeadline();
		const upcomingDate = dueDates.find((date) => date > "2026-12-29") ?? "";
		vi.setSystemTime(`${upcomingDate}T06:00:00Z`);
		await sendDeadlines();
		expect(await listMessages()).toEqual([]);

		await kari.runAction("reminders.setDeadlineNotices", { isEnabled: true });
		const ola = await setupMember(t, { firstName: "Ola" });
		await insertAccount(t, ola._id, "ola@ifinavet.no", { slackUserId: "U2" });
		await ola.runAction("reminders.setDeadlineNotices", { isEnabled: true });
		await sendDeadlines();
		await sendDeadlines();
		const messages = await listMessages();
		expect(messages).toMatchObject([{ channel: SLACK_ID }]);
		expect(messages[0]?.text).toContain("i dag");
		expect(messages[0]?.text).toContain(`/events/${eventId}|Bedpres &amp; mat>`);

		await kari.runAction("reminders.setDeadlineNotices", { isEnabled: false });
		vi.setSystemTime(Date.now() - DAY_MS);
		await sendDeadlines();
		expect(await listMessages()).toHaveLength(1);
	});

	it("include an event that has been, when ten others are coming", async () => {
		const { t, companyId, kari, listMessages, sendDeadlines } = await setupReminders();
		const insertOwnEvent = async (title: string, eventStart: number) =>
			insertOrganizer(t, await insertEvent(t, companyId, { title, eventStart }), kari._id);
		await insertOwnEvent("Tidligere bedpres", Date.now() - DAY_MS);
		for (let index = 0; index < 10; index++)
			await insertOwnEvent("Kommende", Date.now() + (200 + index) * DAY_MS);
		const { events } = await kari.caller.query(internal.assistant.eventTasks.list, {
			event: "Tidligere",
		});
		const dueDate = events[0]?.remainingSteps
			.flatMap((step) => step.dueDate ?? [])
			.find((date) => date > "2026-12-29");
		await kari.runAction("reminders.setDeadlineNotices", { isEnabled: true });
		vi.setSystemTime(`${dueDate}T06:00:00Z`);
		await sendDeadlines();
		expect(await listMessages()).toMatchObject([
			{ text: expect.stringContaining("Tidligere bedpres") },
		]);
	});

	it("reach every subscriber, also after the first batch", async () => {
		const { t, kari, dueDates, listMessages, sendDeadlines } = await setupDeadline();
		await t.run(async (ctx) => {
			const { _id, _creationTime, ...fields } = requireValue(await ctx.db.get(kari._id));
			for (let index = 0; index < 200; index++)
				await ctx.db.insert("assistantDeadlineNotices", {
					userId: await ctx.db.insert("users", { ...fields, externalId: `other-${index}` }),
				});
		});
		await kari.runAction("reminders.setDeadlineNotices", { isEnabled: true });
		vi.setSystemTime(`${dueDates.find((date) => date > "2026-12-29")}T06:00:00Z`);
		await sendDeadlines();
		expect(await listMessages()).toMatchObject([{ channel: SLACK_ID }]);
	});

	it("stay silent when nothing is due", async () => {
		const { kari, listMessages, sendDeadlines } = await setupDeadline();
		await kari.runAction("reminders.setDeadlineNotices", { isEnabled: true });
		vi.setSystemTime("2027-03-01T06:00:00Z");
		await sendDeadlines();
		expect(await listMessages()).toEqual([]);
	});
});
