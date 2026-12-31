import type { EmailId, SendEmailOptions } from "@convex-dev/resend";
import type { WorkflowId } from "@convex-dev/workflow";
import { HUGIN_LOCAL_URL, HUGIN_URL } from "@workspace/shared/constants";
import { getFeedbackOpening, getFeedbackRoundTime } from "@workspace/shared/time";
import { Webhook } from "svix";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	insertAccount,
	insertEvent,
	insertFoodItem,
	insertMember,
	insertOrganizer,
	insertRegistration,
	insertStudent,
	insertUser,
	setup,
} from "../../../test/fixtures";
import { buildEmailCallback } from "../../../test/mail";
import { api, internal } from "../../_generated/api";
import { hashLinkToken } from "../../lib/tokens";
import { trackedEmail } from "../../lib/trackedEmail";
import { syncFeedbackCampaign } from "./campaigns";
import { cancelInvitationEmails } from "./messages";

const campaigns = internal.feedback.delivery.campaigns;
const messages = internal.feedback.delivery.messages;
const send = internal.feedback.delivery.mail.sendFeedbackEmail;
const opensAt = Date.UTC(2026, 8, 23, 6);
const token = "a".repeat(43);
const url = `${HUGIN_LOCAL_URL}/feedback#token=${token}`;

async function createDeliveryFixture() {
	const { t, companyId } = await setup();
	const user = await insertMember(t, "super-admin", "feedback@example.test");
	const client = asUser(t, user);
	const formId = await client.mutation(api.feedback.forms.mutations.saveDraft, {
		name: "Feedback",
		fields: [{ key: "rating", type: "rating", label: "Hvordan var det?", required: true }],
	});
	const versionId = await client.mutation(api.feedback.forms.mutations.publish, { formId });
	await client.mutation(api.feedback.forms.mutations.setDefault, { formId });
	const eventId = await insertEvent(t, companyId, {
		eventStart: Date.UTC(2026, 8, 22, 16),
		feedbackEnabled: true,
	});
	const registrationId = await insertRegistration(t, eventId, user._id, "registered");
	await t.run((ctx) => ctx.db.patch(registrationId, { attendanceStatus: "confirmed" }));
	const campaignId = await t.run((ctx) =>
		ctx.db.insert("feedbackCampaigns", {
			eventId,
			status: "open",
			formVersionId: versionId,
			generation: 1,
			opensAt,
			closesAt: getFeedbackRoundTime(opensAt, 14),
		}),
	);
	const inviteId = await t.run((ctx) =>
		ctx.db.insert("feedbackInvites", {
			campaignId,
			userId: user._id,
			registrationId,
			responded: false,
			bounced: false,
			complained: false,
			sent: false,
			delivered: false,
		}),
	);
	const args = { inviteId, generation: 1, round: 0 as const };
	const email = { ...args, token, url, html: "<p>Feedback</p>", subject: "Feedback" };
	return {
		t,
		client,
		user,
		formId,
		versionId,
		eventId,
		registrationId,
		campaignId,
		inviteId,
		args,
		email,
	};
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(opensAt);
	vi.stubEnv("APP_ENV", "local");
	vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
});
afterEach(() => {
	vi.clearAllTimers();
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

describe("feedback delivery", () => {
	it("captures a rendered invitation locally and resolves the real fragment token", async () => {
		const { t, args } = await createDeliveryFixture();
		await t.action(send, args);
		const captures = await t.run((ctx) => ctx.db.query("feedbackLocalEmails").collect());
		expect(captures).toHaveLength(1);
		const capture = captures[0];
		expect(capture).toBeDefined();
		if (!capture) throw new Error("Expected captured email");
		expect(capture.subject).toBe("Tilbakemelding: Testarrangement");
		expect(capture.html).toContain("Gi tilbakemelding");
		expect(capture.html).toContain("bedriftspresentasjonen med Testbedrift!");
		expect(capture.html).toContain("Hei Test,");
		const link = new URL(capture.url);
		expect(link.pathname).toBe("/feedback");
		expect(Object.fromEntries(link.searchParams)).toEqual({
			utm_source: "email",
			utm_medium: "email",
			utm_campaign: "feedback_reminder",
			utm_content: "round_0",
		});
		const plainToken = new URLSearchParams(link.hash.slice(1)).get("token") ?? "";
		expect(
			await t.action(api.feedback.responses.actions.resolveFeedbackToken, { token: plainToken }),
		).toMatchObject({ status: "open", form: { name: "Feedback" } });
		expect(await t.run((ctx) => ctx.db.query("feedbackTokens").collect())).toMatchObject([
			{ tokenHash: await hashLinkToken(plainToken) },
		]);
		await t.action(send, args);
		expect(await t.run((ctx) => ctx.db.query("feedbackLocalEmails").collect())).toHaveLength(1);
		expect(await t.run((ctx) => ctx.db.query("feedbackTokens").collect())).toHaveLength(1);
	});
	it.each([
		["feedback turned off", { feedbackEnabled: false }],
		["unpublished", { published: false }],
		["external", { externalEvent: true }],
	] as const)("keeps sending an open campaign after the event is %s", async (_, patch) => {
		const { t, args, eventId } = await createDeliveryFixture();
		await t.run((ctx) => ctx.db.patch(eventId, patch));
		await t.action(send, args);
		expect(await t.run((ctx) => ctx.db.query("feedbackLocalEmails").collect())).toHaveLength(1);
	});
	it("signs with Navet's arrangement address when the event has no lead organizer", async () => {
		const { t, args, eventId } = await createDeliveryFixture();
		const helper = await insertUser(t, "helper@ifinavet.no", { firstName: "Mia" });
		await t.run((ctx) =>
			ctx.db.insert("eventOrganizers", { eventId, userId: helper._id, role: "medhjelper" }),
		);
		expect(await t.query(messages.prepareEmail, { ...args, now: opensAt })).toMatchObject({
			companyName: "Testbedrift",
			signature: { name: "Navet", email: "arrangement@ifinavet.no" },
		});
	});
	it("signs with the lead organizer's name and email", async () => {
		const { t, args, eventId } = await createDeliveryFixture();
		const lead = await insertUser(t, "ola.nordmann@ifinavet.no", {
			firstName: "Ola",
			lastName: "Nordmann",
		});
		await insertOrganizer(t, eventId, lead._id);
		await t.action(send, args);
		const [capture] = await t.run((ctx) => ctx.db.query("feedbackLocalEmails").collect());
		expect(capture?.html).toContain("Ola Nordmann");
		expect(capture?.html).toContain("mailto:ola.nordmann@ifinavet.no");
	});
	it("signs with the lead organizer's workspace address", async () => {
		const { t, args, eventId } = await createDeliveryFixture();
		const lead = await insertUser(t, "ola@uio.example");
		await insertAccount(t, lead._id, "ola.nordmann@ifinavet.no");
		await insertOrganizer(t, eventId, lead._id);
		expect(await t.query(messages.prepareEmail, { ...args, now: opensAt })).toMatchObject({
			signature: { email: "ola.nordmann@ifinavet.no" },
		});
	});
	it.each([
		["organizer", true, "kari@ifinavet.no"],
		["member who only took part", false, "feedback@example.test"],
	])("addresses an invited %s", async (_, isOrganizer, expected) => {
		const { t, email, eventId, user } = await createDeliveryFixture();
		await insertAccount(t, user._id, "kari@ifinavet.no");
		if (isOrganizer) await insertOrganizer(t, eventId, user._id, "medhjelper");
		await t.mutation(messages.enqueueEmail, email);
		const captures = await t.run((ctx) => ctx.db.query("feedbackLocalEmails").collect());
		expect(captures.map(({ to }) => to)).toEqual([expected]);
	});
	it("signs with Navet's address when the lead organizer's account was deleted", async () => {
		const { t, args, eventId } = await createDeliveryFixture();
		const lead = await insertUser(t, "ola.nordmann@ifinavet.no");
		await insertOrganizer(t, eventId, lead._id);
		await t.mutation(internal.users.clerk.mutations.deleteFromClerk, {
			clerkUserId: lead.externalId,
		});
		expect(await t.query(messages.prepareEmail, { ...args, now: opensAt })).toMatchObject({
			signature: { name: "Navet", email: "arrangement@ifinavet.no" },
		});
	});
	it("does not prepare mail for a recipient whose account was deleted", async () => {
		const { t, args, user } = await createDeliveryFixture();
		await t.run((ctx) => ctx.db.patch(user._id, { deleted: true, email: "" }));
		expect(await t.query(messages.prepareEmail, { ...args, now: opensAt })).toBeNull();
	});
	it("does not prepare mail once the hosting company is deleted", async () => {
		const { t, args, eventId } = await createDeliveryFixture();
		await t.run(async (ctx) => {
			const event = await ctx.db.get(eventId);
			if (event) await ctx.db.delete(event.hostingCompany);
		});
		expect(await t.query(messages.prepareEmail, { ...args, now: opensAt })).toBeNull();
	});
	it("rechecks answers after rendering, before enqueue", async () => {
		const { t, args, email, inviteId } = await createDeliveryFixture();
		expect(await t.query(messages.prepareEmail, { ...args, now: opensAt })).not.toBeNull();
		await t.run((ctx) => ctx.db.patch(inviteId, { responded: true }));
		expect(await t.mutation(messages.enqueueEmail, email)).toBeNull();
	});
	it.each(["responded", "bounced", "complained"] as const)(
		"suppresses %s invitations",
		async (field) => {
			const { t, args, inviteId } = await createDeliveryFixture();
			await t.run((ctx) => ctx.db.patch(inviteId, { [field]: true }));
			await t.action(send, args);
			expect(await t.run((ctx) => ctx.db.query("feedbackDeliveries").collect())).toEqual([]);
		},
	);
	it.each([
		"missingInvite",
		"missingUserId",
		"retainedInvite",
		"missingCampaign",
		"retainedCampaign",
		"closedCampaign",
		"missingVersion",
		"staleGeneration",
		"beforeDue",
		"afterClose",
		"missingEvent",
		"missingUser",
		"existingResponse",
	])("fails closed for %s", async (scenario) => {
		const f = await createDeliveryFixture();
		await f.t.run(async (ctx) => {
			switch (scenario) {
				case "missingInvite":
					await ctx.db.delete(f.inviteId);
					break;
				case "missingUserId":
					await ctx.db.patch(f.inviteId, { userId: undefined });
					break;
				case "retainedInvite":
					await ctx.db.patch(f.inviteId, { retainedAt: opensAt });
					break;
				case "missingCampaign":
					await ctx.db.delete(f.campaignId);
					break;
				case "retainedCampaign":
					await ctx.db.patch(f.campaignId, { retainedAt: opensAt });
					break;
				case "closedCampaign":
					await ctx.db.patch(f.campaignId, { status: "closed" });
					break;
				case "missingVersion":
					await ctx.db.patch(f.campaignId, { formVersionId: undefined });
					break;
				case "staleGeneration":
					await ctx.db.patch(f.campaignId, { generation: 2 });
					break;
				case "beforeDue":
					await ctx.db.patch(f.campaignId, { opensAt: Date.now() + 1 });
					break;
				case "afterClose":
					vi.setSystemTime(getFeedbackRoundTime(opensAt, 14));
					break;
				case "missingEvent":
					await ctx.db.delete(f.eventId);
					break;
				case "missingUser":
					await ctx.db.delete(f.user._id);
					break;
				case "existingResponse":
					await ctx.db.insert("formResponses", {
						campaignId: f.campaignId,
						formVersionId: f.versionId,
						inviteId: f.inviteId,
						data: { rating: 5 },
						submittedAt: opensAt,
					});
					break;
			}
		});
		expect(await f.t.mutation(messages.enqueueEmail, f.email)).toBeNull();
	});
	it("rejects malformed rounds and tokens without creating a delivery", async () => {
		const { t, email } = await createDeliveryFixture();
		await expect(t.mutation(messages.enqueueEmail, { ...email, token: "short" })).rejects.toThrow();
		await expect(t.mutation(messages.enqueueEmail, { ...email, round: 1 as 0 })).rejects.toThrow();
		expect(await t.run((ctx) => ctx.db.query("feedbackDeliveries").collect())).toEqual([]);
	});
	it("sends each reminder once, stops after submission, and accepts older links", async () => {
		const { t, args } = await createDeliveryFixture();
		for (const round of [0, 3, 7] as const) {
			vi.setSystemTime(getFeedbackRoundTime(opensAt, round));
			await t.action(send, { ...args, round });
		}
		const captures = await t.run((ctx) => ctx.db.query("feedbackLocalEmails").collect());
		expect(captures).toHaveLength(3);
		expect(captures.map(({ subject }) => subject.split(":")[0])).toEqual([
			"Tilbakemelding",
			"Test, vi mangler tilbakemeldingen din",
			"Test, vi mangler tilbakemeldingen din",
		]);
		const firstToken =
			new URLSearchParams(new URL(captures[0]?.url ?? "").hash.slice(1)).get("token") ?? "";
		expect(
			await t.mutation(api.feedback.responses.mutations.submitFeedbackResponse, {
				token: firstToken,
				answers: { rating: 5 },
			}),
		).toEqual({ status: "submitted" });
		vi.setSystemTime(getFeedbackRoundTime(opensAt, 11));
		await t.action(send, { ...args, round: 11 });
		expect(await t.run((ctx) => ctx.db.query("feedbackDeliveries").collect())).toHaveLength(3);
	});
	it("names the recipient and escalates reminder copy up to the last round", async () => {
		const { t, args } = await createDeliveryFixture();
		for (const round of [3, 11] as const) {
			vi.setSystemTime(getFeedbackRoundTime(opensAt, round));
			await t.action(send, { ...args, round });
		}
		const [reminder, last] = await t.run((ctx) => ctx.db.query("feedbackLocalEmails").collect());
		expect(reminder?.subject).toBe("Test, vi mangler tilbakemeldingen din: Testarrangement");
		expect(last?.subject).toBe("Siste påminnelse, Test: Testarrangement");
		for (const email of [reminder, last]) {
			expect(email?.html).toContain("Hei Test,");
			expect(email?.html).toContain("Vi ser at du ikke har svart på tilbakemeldingsskjemaet");
			expect(email?.html).toContain("Skjemaet er obligatorisk");
			expect(email?.html).not.toContain("Takk for deltakelse");
		}
	});
	it("falls back to an unnamed greeting when the recipient has no first name", async () => {
		const { t, args } = await createDeliveryFixture();
		await t.run(async (ctx) => {
			const users = await ctx.db.query("users").collect();
			for (const { _id } of users) await ctx.db.patch(_id, { firstName: " " });
		});
		vi.setSystemTime(getFeedbackRoundTime(opensAt, 11));
		await t.action(send, { ...args, round: 11 });
		const [email] = await t.run((ctx) => ctx.db.query("feedbackLocalEmails").collect());
		expect(email?.subject).toBe("Siste påminnelse: Testarrangement");
		expect(email?.html).toContain("Hei,");
	});
	it("uses the deployed Hugin URL outside local development", async () => {
		const { t, args } = await createDeliveryFixture();
		vi.stubEnv("APP_ENV", "test");
		vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");
		trackedEmail.config.apiKey = "re_test";
		await t.action(send, args);
		const deliveries = await t.run((ctx) => ctx.db.query("feedbackDeliveries").collect());
		const emailId = deliveries[0]?.emailId as EmailId;
		const email = await t.run((ctx) => trackedEmail.get(ctx, emailId));
		expect(email).toMatchObject({ status: "waiting" });
		expect(email?.html).toContain(
			`${HUGIN_URL}/feedback?utm_source=email&amp;utm_medium=email&amp;utm_campaign=feedback_reminder&amp;utm_content=round_0#token=`,
		);
	});
	it("does not bcc organizers on the form sent to each student", async () => {
		const { t, args, eventId } = await createDeliveryFixture();
		const lead = await insertUser(t, "lead@example.test");
		await insertOrganizer(t, eventId, lead._id);
		vi.stubEnv("APP_ENV", "test");
		trackedEmail.config.apiKey = "re_test";
		const sendEmail = vi.spyOn(trackedEmail, "sendEmail");
		await t.action(send, args);
		const [, options] = sendEmail.mock.calls[0] as unknown as [unknown, SendEmailOptions];
		expect(options.bcc).toBeUndefined();
		vi.restoreAllMocks();
	});
	it("identifies each automatic email by its invite and round", async () => {
		const { t, email, inviteId } = await createDeliveryFixture();
		expect(await t.mutation(messages.enqueueEmail, email)).toBe(`local:feedback:${inviteId}:0`);
		vi.setSystemTime(getFeedbackRoundTime(opensAt, 3));
		vi.stubEnv("APP_ENV", "test");
		trackedEmail.config.apiKey = "re_test";
		const sendEmail = vi.spyOn(trackedEmail, "sendEmail");
		await t.mutation(messages.enqueueEmail, { ...email, round: 3 });
		const [, options] = sendEmail.mock.calls[0] as unknown as [unknown, SendEmailOptions];
		expect(options.idempotencyKey).toBe(`feedback:${inviteId}:3`);
		vi.restoreAllMocks();
	});
	it("queues through the real Resend component atomically and cancels waiting mail", async () => {
		const { t, email, inviteId, campaignId } = await createDeliveryFixture();
		vi.stubEnv("APP_ENV", "test");
		trackedEmail.config.apiKey = "re_test";
		const id = (await t.mutation(messages.enqueueEmail, email)) as EmailId;
		expect(await t.run((ctx) => trackedEmail.status(ctx, id))).toMatchObject({
			status: "waiting",
		});
		expect(await t.run((ctx) => ctx.db.query("feedbackLocalEmails").collect())).toEqual([]);
		expect(await t.mutation(messages.enqueueEmail, email)).toBe(id);
		await t.mutation(messages.cancelCampaignEmails, { campaignId, cursor: null });
		expect(await t.run((ctx) => trackedEmail.status(ctx, id))).toMatchObject({
			status: "cancelled",
		});
		await t.run((ctx) => cancelInvitationEmails(ctx, inviteId));
	});
	it("handles duplicate and out-of-order callbacks without clearing delivery flags", async () => {
		const { t, email, inviteId } = await createDeliveryFixture();
		const id = (await t.mutation(messages.enqueueEmail, email)) ?? "";
		for (const type of [
			"email.delivered",
			"email.sent",
			"email.bounced",
			"email.complained",
			"email.delivered",
			"email.delivery_delayed",
		] as const)
			await t.mutation(messages.onEmailEvent, buildEmailCallback(type, id));
		expect(await t.run((ctx) => ctx.db.get(inviteId))).toMatchObject({
			sent: true,
			delivered: true,
			bounced: true,
			complained: true,
		});
		await t.mutation(messages.onEmailEvent, buildEmailCallback("email.sent", "unknown"));
		await t.run((ctx) => ctx.db.delete(inviteId));
		await t.mutation(messages.onEmailEvent, buildEmailCallback("email.sent", id));
	});
});

describe("campaign lifecycle", () => {
	it("schedules next morning in Oslo, reschedules before opening, and ignores stale jobs", async () => {
		vi.setSystemTime(opensAt - 86400000);
		const f = await createDeliveryFixture();
		await f.t.run((ctx) => ctx.db.delete(f.campaignId));
		await f.client.mutation(api.feedback.events.updateEventFeedbackSettings, {
			eventId: f.eventId,
			enabled: true,
		});
		const original = await f.t.run((ctx) => ctx.db.query("feedbackCampaigns").first());
		if (!original) throw new Error("Expected scheduled campaign");
		expect(original).toMatchObject({
			status: "scheduled",
			opensAt,
			closesAt: getFeedbackRoundTime(opensAt, 14),
			generation: 1,
		});
		await f.t.run((ctx) => syncFeedbackCampaign(ctx, f.eventId));
		expect(await f.t.run((ctx) => ctx.db.get(original._id))).toEqual(original);
		await f.t.run(async (ctx) => {
			await ctx.db.patch(f.eventId, { eventStart: opensAt });
			await syncFeedbackCampaign(ctx, f.eventId);
		});
		const updated = await f.t.run((ctx) => ctx.db.get(original._id));
		if (!updated) throw new Error("Expected rescheduled campaign");
		expect(updated.generation).toBe(2);
		expect(updated.opensAt).toBe(getFeedbackOpening(opensAt));
		expect(
			await f.t.mutation(campaigns.openCampaign, { campaignId: original._id, generation: 1 }),
		).toBe(false);
		expect(
			await f.t.mutation(campaigns.openCampaign, { campaignId: original._id, generation: 2 }),
		).toBe(false);
		vi.setSystemTime(updated.opensAt);
		expect(
			await f.t.mutation(campaigns.openCampaign, { campaignId: original._id, generation: 2 }),
		).toBe(true);
		expect(
			await f.t.mutation(campaigns.openCampaign, { campaignId: original._id, generation: 2 }),
		).toBe(false);
		expect(await f.t.run((ctx) => ctx.db.get(original._id))).toMatchObject({
			status: "open",
			formVersionId: f.versionId,
		});
		await f.t.run((ctx) => syncFeedbackCampaign(ctx, f.eventId));
		await f.t.mutation(campaigns.closeCampaign, { campaignId: original._id, generation: 2 });
		expect(await f.t.run((ctx) => ctx.db.get(original._id))).toMatchObject({ status: "open" });
		vi.setSystemTime(updated.closesAt);
		await f.t.mutation(campaigns.closeCampaign, { campaignId: original._id, generation: 1 });
		await f.t.mutation(campaigns.closeCampaign, { campaignId: original._id, generation: 2 });
		expect(await f.t.run((ctx) => ctx.db.get(original._id))).toMatchObject({
			status: "closed",
			closedAt: updated.closesAt,
		});
		await f.t.mutation(campaigns.closeCampaign, { campaignId: original._id, generation: 2 });
	});
	it.each(["missing", "cancelled", "closed"] as const)(
		"allows ordinary edits and bulk publication of past events with a %s campaign",
		async (status) => {
			const f = await createDeliveryFixture();
			await f.t.run(async (ctx) => {
				if (status === "missing") await ctx.db.delete(f.campaignId);
				else await ctx.db.patch(f.campaignId, { status, formVersionId: undefined });
			});
			const event = await f.t.run((ctx) => ctx.db.get(f.eventId));
			if (!event) throw new Error("Expected event");
			const { _id, _creationTime, slug, semesterId, feedbackEnabled, ...eventFields } = event;
			await f.client.mutation(api.events.mutations.update, {
				...eventFields,
				id: f.eventId,
				foodItem: await insertFoodItem(f.t),
				title: "Updated past event",
				organizers: [],
			});
			const otherEventId = await insertEvent(f.t, event.hostingCompany, { published: false });
			await f.client.mutation(api.events.mutations.updatePublishedStatus, {
				ids: [otherEventId, f.eventId],
				newPublishedStatus: true,
			});
			expect(await f.t.run((ctx) => ctx.db.get(f.eventId))).toMatchObject({
				title: "Updated past event",
				published: true,
			});
			expect(await f.t.run((ctx) => ctx.db.get(otherEventId))).toMatchObject({ published: true });
			const campaign = await f.t.run((ctx) => ctx.db.get(f.campaignId));
			if (status === "missing") expect(campaign).toBeNull();
			else expect(campaign?.status).toBe(status);
			expect(await f.t.run((ctx) => ctx.db.query("feedbackDeliveries").collect())).toEqual([]);
		},
	);
	it.each(["past", "unpublishedForm"] as const)(
		"skips invalid passive scheduling: %s",
		async (reason) => {
			if (reason === "unpublishedForm") vi.setSystemTime(opensAt - 86400000);
			const f = await createDeliveryFixture();
			await f.t.run((ctx) => ctx.db.delete(f.campaignId));
			if (reason === "unpublishedForm") await f.t.run((ctx) => ctx.db.delete(f.versionId));
			await f.t.run((ctx) => syncFeedbackCampaign(ctx, f.eventId));
			expect(await f.t.run((ctx) => ctx.db.query("feedbackCampaigns").collect())).toEqual([]);
			const scheduledId = await f.t.run((ctx) =>
				ctx.db.insert("feedbackCampaigns", {
					eventId: f.eventId,
					status: "scheduled",
					generation: 1,
					opensAt: opensAt + 86400000,
					closesAt: getFeedbackRoundTime(opensAt, 15),
				}),
			);
			await f.t.run((ctx) => syncFeedbackCampaign(ctx, f.eventId));
			expect(await f.t.run((ctx) => ctx.db.get(scheduledId))).toMatchObject({
				status: "cancelled",
			});
		},
	);
	it("rejects explicit activation of a past event without saving the flag", async () => {
		const f = await createDeliveryFixture();
		await f.t.run(async (ctx) => {
			await ctx.db.delete(f.campaignId);
			await ctx.db.patch(f.eventId, { feedbackEnabled: false });
		});
		await expect(
			f.client.mutation(api.feedback.events.updateEventFeedbackSettings, {
				eventId: f.eventId,
				enabled: true,
			}),
		).rejects.toThrow("utsendelsestidspunktet");
		expect(await f.t.run((ctx) => ctx.db.get(f.eventId))).toMatchObject({ feedbackEnabled: false });
	});
	it("never sends historical campaigns automatically and requires a published form", async () => {
		vi.setSystemTime(opensAt - 86400000);
		const f = await createDeliveryFixture();
		await f.t.run((ctx) => ctx.db.delete(f.campaignId));
		await f.t.run((ctx) => ctx.db.delete(f.versionId));
		await expect(
			f.t.run((ctx) => syncFeedbackCampaign(ctx, f.eventId, { isScheduleRequired: true })),
		).rejects.toThrow("Publiser");
		vi.setSystemTime(opensAt);
		await expect(
			f.t.run((ctx) => syncFeedbackCampaign(ctx, f.eventId, { isScheduleRequired: true })),
		).rejects.toThrow("utsendelsestidspunktet");
		await f.t.run((ctx) => ctx.db.delete(f.eventId));
		await expect(
			f.t.run((ctx) => syncFeedbackCampaign(ctx, f.eventId, { isScheduleRequired: true })),
		).rejects.toThrow("finnes ikke");
	});
	it.each(["disabled", "unpublished", "external"])(
		"cancels on %s and re-enables only an unopened campaign",
		async (reason) => {
			vi.setSystemTime(opensAt - 86400000);
			const f = await createDeliveryFixture();
			await f.t.run(async (ctx) => {
				await ctx.db.patch(f.campaignId, { status: "scheduled", formVersionId: undefined });
				await ctx.db.delete(f.inviteId);
			});
			const patch =
				reason === "disabled"
					? { feedbackEnabled: false }
					: reason === "unpublished"
						? { published: false }
						: { externalEvent: true };
			await f.t.run(async (ctx) => {
				await ctx.db.patch(f.eventId, patch);
				await syncFeedbackCampaign(ctx, f.eventId);
			});
			expect(await f.t.run((ctx) => ctx.db.get(f.campaignId))).toMatchObject({
				status: "cancelled",
			});
			await f.t.run(async (ctx) => {
				await ctx.db.patch(f.eventId, {
					feedbackEnabled: true,
					published: true,
					externalEvent: false,
				});
				await syncFeedbackCampaign(ctx, f.eventId);
			});
			expect(await f.t.run((ctx) => ctx.db.get(f.campaignId))).toMatchObject({
				status: "scheduled",
				generation: 2,
			});
		},
	);
	it.each([
		"missing",
		"expired",
		"missingEvent",
		"disabled",
		"unpublished",
		"external",
		"missingForm",
	])("does not open %s campaigns", async (reason) => {
		const f = await createDeliveryFixture();
		await f.t.run(async (ctx) => {
			await ctx.db.patch(f.campaignId, { status: "scheduled", formVersionId: undefined });
			await ctx.db.delete(f.inviteId);
		});
		await f.t.run(async (ctx) => {
			if (reason === "missing") await ctx.db.delete(f.campaignId);
			if (reason === "expired") vi.setSystemTime(getFeedbackRoundTime(opensAt, 14));
			if (reason === "missingEvent") await ctx.db.delete(f.eventId);
			if (reason === "disabled") await ctx.db.patch(f.eventId, { feedbackEnabled: false });
			if (reason === "unpublished") await ctx.db.patch(f.eventId, { published: false });
			if (reason === "external") await ctx.db.patch(f.eventId, { externalEvent: true });
			if (reason === "missingForm") await ctx.db.delete(f.formId);
		});
		expect(
			await f.t.mutation(campaigns.openCampaign, { campaignId: f.campaignId, generation: 1 }),
		).toBe(false);
		await f.t.mutation(campaigns.closeCampaign, { campaignId: f.campaignId, generation: 1 });
	});
	it("invites only attended registered participants, once, excluding organizers", async () => {
		const f = await createDeliveryFixture();
		for (const kind of [
			"confirmed",
			"late",
			"no_show",
			"pending",
			"waitlist",
			"unmarked",
			"organizer",
			"deleted",
			"anonymized",
		] as const) {
			const user = await insertUser(f.t, `${kind}@example.test`);
			const registration = await insertRegistration(
				f.t,
				f.eventId,
				user._id,
				kind === "pending" || kind === "waitlist" ? kind : "registered",
			);
			if (kind !== "unmarked")
				await f.t.run((ctx) =>
					ctx.db.patch(registration, {
						attendanceStatus:
							kind === "no_show" ? "no_show" : kind === "late" ? "late" : "confirmed",
					}),
				);
			if (kind === "organizer") await insertOrganizer(f.t, f.eventId, user._id);
			if (kind === "deleted") await f.t.run((ctx) => ctx.db.delete(user._id));
			if (kind === "anonymized")
				await f.t.run((ctx) => ctx.db.patch(user._id, { deleted: true, email: "" }));
		}
		const args = { campaignId: f.campaignId, generation: 1, cursor: null };
		expect(await f.t.mutation(campaigns.inviteParticipants, args)).toBeNull();
		await f.t.mutation(campaigns.inviteParticipants, args);
		expect(await f.t.run((ctx) => ctx.db.query("feedbackInvites").collect())).toHaveLength(3);
	});
	it("keeps inviting participants of an open campaign after the event is unpublished", async () => {
		const f = await createDeliveryFixture();
		const participant = await insertUser(f.t, "late-invite@example.test");
		const registration = await insertRegistration(f.t, f.eventId, participant._id, "registered");
		await f.t.run(async (ctx) => {
			await ctx.db.patch(registration, { attendanceStatus: "confirmed" });
			await ctx.db.patch(f.eventId, { published: false, feedbackEnabled: false });
		});
		await f.t.mutation(campaigns.inviteParticipants, {
			campaignId: f.campaignId,
			generation: 1,
			cursor: null,
		});
		expect(await f.t.run((ctx) => ctx.db.query("feedbackInvites").collect())).toHaveLength(2);
	});
	it.each(["missing", "stale", "closed", "expired", "missingEvent"])(
		"stops participant pagination for %s",
		async (reason) => {
			const f = await createDeliveryFixture();
			await f.t.run(async (ctx) => {
				if (reason === "missing") await ctx.db.delete(f.campaignId);
				if (reason === "stale") await ctx.db.patch(f.campaignId, { generation: 2 });
				if (reason === "closed") await ctx.db.patch(f.campaignId, { status: "closed" });
				if (reason === "expired") vi.setSystemTime(getFeedbackRoundTime(opensAt, 14));
				if (reason === "missingEvent") await ctx.db.delete(f.eventId);
			});
			expect(
				await f.t.mutation(campaigns.inviteParticipants, {
					campaignId: f.campaignId,
					generation: 1,
					cursor: null,
				}),
			).toBeNull();
		},
	);
	it("keeps Oslo clock time over daylight-saving changes", () => {
		const preDstTimestamp = Date.parse("2026-10-24T08:00:00+02:00");
		expect(new Date(getFeedbackRoundTime(preDstTimestamp, 3)).toISOString()).toBe(
			"2026-10-27T07:00:00.000Z",
		);
	});
});

describe("durable workflow integration", () => {
	it.each([true, false])(
		"runs the real campaign workflow with event enabled=%s",
		async (enabled) => {
			const f = await createDeliveryFixture();
			await f.t.run(async (ctx) => {
				await ctx.db.patch(f.campaignId, { status: "scheduled", formVersionId: undefined });
				await ctx.db.patch(f.eventId, { feedbackEnabled: enabled });
				await ctx.db.delete(f.inviteId);
			});
			await f.t.mutation(internal.feedback.delivery.workflows.campaignV1, {
				args: {
					campaignId: f.campaignId,
					generation: 1,
					opensAt,
					closesAt: getFeedbackRoundTime(opensAt, 14),
				},
			});
			await f.t.finishAllScheduledFunctions(() => vi.advanceTimersToNextTimer(), 500);
			const deliveries = await f.t.run((ctx) => ctx.db.query("feedbackDeliveries").collect());
			expect(deliveries.map((delivery) => delivery.round)).toEqual(enabled ? [0, 3, 7, 11] : []);
			expect(await f.t.run((ctx) => ctx.db.get(f.campaignId))).toMatchObject({
				status: enabled ? "closed" : "cancelled",
			});
		},
		20000,
	);
	it.each([
		{ day: 1, rounds: [0, 7, 11] },
		{ day: 5, rounds: [0, 11] },
		{ day: 9, rounds: [0] },
		{ day: 12, rounds: [0] },
	])(
		"invites attendance marked on day $day with rounds $rounds",
		async ({ day, rounds }) => {
			const f = await createDeliveryFixture();
			const participant = await insertUser(f.t, "marked-late@example.test");
			await insertStudent(f.t, participant._id);
			const registrationId = await insertRegistration(
				f.t,
				f.eventId,
				participant._id,
				"registered",
			);
			vi.setSystemTime(getFeedbackRoundTime(opensAt, day));
			await f.client.mutation(api.events.registrations.mutations.updateAttendance, {
				id: registrationId,
				newStatus: "late",
			});
			await f.client.mutation(api.events.registrations.mutations.updateAttendance, {
				id: registrationId,
				newStatus: "confirmed",
			});
			await f.t.finishAllScheduledFunctions(() => vi.advanceTimersToNextTimer(), 500);
			const invite = await f.t.run((ctx) =>
				ctx.db
					.query("feedbackInvites")
					.withIndex("by_campaignId_and_userId", (index) =>
						index.eq("campaignId", f.campaignId).eq("userId", participant._id),
					)
					.unique(),
			);
			const deliveries = await f.t.run((ctx) => ctx.db.query("feedbackDeliveries").collect());
			expect(
				deliveries
					.filter((delivery) => delivery.inviteId === invite?._id)
					.map((delivery) => delivery.round),
			).toEqual(rounds);
		},
		20000,
	);
	it.each(["no_show", "waitlist", "scheduled", "closed"] as const)(
		"does not invite late attendance for %s",
		async (reason) => {
			const f = await createDeliveryFixture();
			const participant = await insertUser(f.t, "not-invited@example.test");
			await insertStudent(f.t, participant._id);
			const registrationId = await insertRegistration(
				f.t,
				f.eventId,
				participant._id,
				reason === "waitlist" ? "waitlist" : "registered",
			);
			if (reason === "scheduled" || reason === "closed")
				await f.t.run((ctx) => ctx.db.patch(f.campaignId, { status: reason }));
			await f.client.mutation(api.events.registrations.mutations.updateAttendance, {
				id: registrationId,
				newStatus: reason === "no_show" ? "no_show" : "confirmed",
			});
			expect(await f.t.run((ctx) => ctx.db.query("feedbackInvites").collect())).toHaveLength(1);
		},
	);
	it("continues bounded invitation and cancellation batches", async () => {
		const f = await createDeliveryFixture();
		for (let index = 0; index < 51; index++) {
			const user = await insertUser(f.t, `batch-${index}@example.test`);
			await insertRegistration(f.t, f.eventId, user._id, "registered");
			await f.t.run((ctx) =>
				ctx.db.insert("feedbackInvites", {
					campaignId: f.campaignId,
					userId: user._id,
					responded: false,
					bounced: false,
					complained: false,
					sent: false,
					delivered: false,
				}),
			);
		}
		const cursor = await f.t.mutation(campaigns.inviteParticipants, {
			campaignId: f.campaignId,
			generation: 1,
			cursor: null,
		});
		expect(cursor).not.toBeNull();
		expect(
			await f.t.mutation(campaigns.inviteParticipants, {
				campaignId: f.campaignId,
				generation: 1,
				cursor,
			}),
		).toBeNull();
		await f.t.mutation(messages.cancelCampaignEmails, { campaignId: f.campaignId, cursor: null });
		await f.t.finishAllScheduledFunctions(() => vi.advanceTimersToNextTimer());
		const scheduled = await f.t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
		expect(scheduled.filter((job) => job.name.endsWith("cancelCampaignEmails"))).toHaveLength(2);
		expect(scheduled.every((job) => job.state.kind === "success")).toBe(true);
	});
});

describe("feedback email webhook", () => {
	it("verifies signatures through the real HTTP route", async () => {
		const { t } = await createDeliveryFixture();
		const secret = "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw";
		trackedEmail.config.webhookSecret = secret;
		const event = buildEmailCallback("email.sent", "unrelated-email");
		const body = JSON.stringify(event.event);
		const headers = {
			"svix-id": "msg_feedback",
			"svix-timestamp": String(opensAt / 1000),
			"svix-signature": new Webhook(secret).sign("msg_feedback", new Date(opensAt), body),
		};
		expect((await t.fetch("/resend-webhook", { method: "POST", body, headers })).status).toBe(201);
		expect((await t.fetch("/resend-webhook", { method: "POST", body })).status).toBe(400);
		expect(
			(await t.fetch("/resend-webhook", { method: "POST", body: `${body} `, headers })).status,
		).toBe(400);
		trackedEmail.config.webhookSecret = "";
		await expect(t.fetch("/resend-webhook", { method: "POST", body, headers })).rejects.toThrow(
			"Webhook secret",
		);
	});
});

it("keeps an open campaign running when the event is unpublished", async () => {
	const f = await createDeliveryFixture();
	await f.client.mutation(api.events.mutations.updatePublishedStatus, {
		ids: [f.eventId],
		newPublishedStatus: false,
	});
	expect(await f.t.run((ctx) => ctx.db.get(f.campaignId))).toMatchObject({ status: "open" });
	await f.t.action(send, f.args);
	expect(await f.t.run((ctx) => ctx.db.query("feedbackLocalEmails").collect())).toHaveLength(1);
});

it.each([
	["disabled", { feedbackEnabled: false }],
	["unpublished", { published: false }],
	["external", { externalEvent: true }],
] as const)(
	"opens a campaign with manually sent forms even if the event is %s",
	async (_, patch) => {
		const f = await createDeliveryFixture();
		await f.t.run(async (ctx) => {
			await ctx.db.patch(f.campaignId, { status: "scheduled", formVersionId: undefined });
			await ctx.db.patch(f.eventId, patch);
			await syncFeedbackCampaign(ctx, f.eventId);
		});
		expect(
			await f.t.mutation(campaigns.openCampaign, { campaignId: f.campaignId, generation: 1 }),
		).toBe(true);
	},
);

describe("closing feedback early", () => {
	const close = api.feedback.events.closeEventFeedback;

	it("lets an internal close after the first answer, stops reminders and builds the report", async () => {
		const f = await createDeliveryFixture();
		const internalUser = await insertMember(f.t, "internal", "internal@example.test");
		const internalClient = asUser(f.t, internalUser);
		await expect(
			asUser(f.t, await insertUser(f.t, "student@example.test")).mutation(close, {
				eventId: f.eventId,
			}),
		).rejects.toThrow();
		await expect(internalClient.mutation(close, { eventId: f.eventId })).rejects.toThrow(
			"minst én har svart",
		);
		const secondUser = await insertUser(f.t, "other@example.test");
		const otherInviteId = await f.t.run(async (ctx) => {
			await ctx.db.patch(f.inviteId, { responded: true });
			return ctx.db.insert("feedbackInvites", {
				campaignId: f.campaignId,
				userId: secondUser._id,
				registrationId: f.registrationId,
				responded: false,
				bounced: false,
				complained: false,
				sent: false,
				delivered: false,
			});
		});
		vi.setSystemTime(opensAt + 60_000);
		await internalClient.mutation(close, { eventId: f.eventId });
		expect(await f.t.run((ctx) => ctx.db.get(f.campaignId))).toMatchObject({
			status: "closed",
			closedAt: opensAt + 60_000,
		});
		await expect(internalClient.mutation(close, { eventId: f.eventId })).rejects.toThrow(
			"ikke åpent",
		);
		vi.setSystemTime(getFeedbackRoundTime(opensAt, 3));
		await f.t.action(send, { inviteId: otherInviteId, generation: 1, round: 3 });
		expect(await f.t.run((ctx) => ctx.db.query("feedbackDeliveries").collect())).toEqual([]);
		await f.t.finishAllScheduledFunctions(() => vi.advanceTimersToNextTimer());
		expect(await f.t.run((ctx) => ctx.db.query("feedbackReports").collect())).toHaveLength(1);
	});
});

describe("delivery status", () => {
	const getStatus = api.feedback.delivery.status.getEventFeedbackDelivery;

	it("records the delivery outcome and keeps a failure once reported", async () => {
		const { t, email } = await createDeliveryFixture();
		const id = (await t.mutation(messages.enqueueEmail, email)) ?? "";
		const findDeliveryOutcome = async () =>
			(await t.run((ctx) => ctx.db.query("feedbackDeliveries").first()))?.outcome;
		await t.mutation(messages.onEmailEvent, buildEmailCallback("email.sent", id));
		expect(await findDeliveryOutcome()).toBeUndefined();
		await t.mutation(messages.onEmailEvent, buildEmailCallback("email.delivered", id));
		expect(await findDeliveryOutcome()).toBe("delivered");
		await t.mutation(messages.onEmailEvent, buildEmailCallback("email.bounced", id));
		expect(await findDeliveryOutcome()).toBe("failed");
		await t.mutation(messages.onEmailEvent, buildEmailCallback("email.delivered", id));
		expect(await findDeliveryOutcome()).toBe("failed");
	});

	it("records invitation workflows that fail after their retries", async () => {
		const { t, inviteId } = await createDeliveryFixture();
		const complete = (
			result: { kind: "success"; returnValue: null } | { kind: "failed"; error: string },
		) =>
			t.mutation(messages.onInvitationComplete, {
				workflowId: "workflow" as WorkflowId,
				result,
				context: { inviteId },
			});
		await complete({ kind: "success", returnValue: null });
		expect((await t.run((ctx) => ctx.db.get(inviteId)))?.failure).toBeUndefined();
		await complete({ kind: "failed", error: "Resend unavailable" });
		expect((await t.run((ctx) => ctx.db.get(inviteId)))?.failure).toBe("Resend unavailable");
		await t.run((ctx) => ctx.db.delete(inviteId));
		await complete({ kind: "failed", error: "Resend unavailable" });
	});

	it("summarizes rounds, answers and failures for the latest campaign", async () => {
		const f = await createDeliveryFixture();
		const id = (await f.t.mutation(messages.enqueueEmail, f.email)) ?? "";
		await f.t.mutation(messages.onEmailEvent, buildEmailCallback("email.delivered", id));
		const secondUser = await insertUser(f.t, "other@example.test");
		await f.t.run(async (ctx) => {
			await ctx.db.patch(f.inviteId, { responded: true });
			await ctx.db.insert("feedbackInvites", {
				campaignId: f.campaignId,
				userId: secondUser._id,
				registrationId: f.registrationId,
				responded: false,
				bounced: false,
				complained: false,
				sent: false,
				delivered: false,
				failure: "Resend unavailable",
			});
		});
		const status = await f.client.query(getStatus, { eventId: f.eventId });
		expect(status).toMatchObject({
			status: "open",
			opensAt,
			closesAt: getFeedbackRoundTime(opensAt, 14),
			invited: 2,
			responded: 1,
			failed: 1,
		});
		expect(status?.rounds).toEqual([
			{ round: 0, at: opensAt, sent: 1, delivered: 1, failed: 0 },
			{ round: 3, at: getFeedbackRoundTime(opensAt, 3), sent: 0, delivered: 0, failed: 0 },
			{ round: 7, at: getFeedbackRoundTime(opensAt, 7), sent: 0, delivered: 0, failed: 0 },
			{ round: 11, at: getFeedbackRoundTime(opensAt, 11), sent: 0, delivered: 0, failed: 0 },
		]);
	});

	it("counts attending organizers as skipped", async () => {
		const f = await createDeliveryFixture();
		for (const kind of ["confirmed", "late", "no_show", "unregistered"] as const) {
			const user = await insertUser(f.t, `${kind}@ifinavet.no`);
			await insertOrganizer(f.t, f.eventId, user._id);
			if (kind === "unregistered") continue;
			const registration = await insertRegistration(f.t, f.eventId, user._id, "registered");
			await f.t.run((ctx) => ctx.db.patch(registration, { attendanceStatus: kind }));
		}
		expect(await f.client.query(getStatus, { eventId: f.eventId })).toMatchObject({
			skippedOrganizers: 2,
		});
	});

	it("hides campaigns that never started and shows cancelled ones with a failure", async () => {
		const f = await createDeliveryFixture();
		await f.t.run((ctx) => ctx.db.patch(f.campaignId, { status: "cancelled" }));
		expect(await f.client.query(getStatus, { eventId: f.eventId })).toBeNull();
		await f.t.run((ctx) =>
			ctx.db.patch(f.campaignId, { failure: "Det valgte skjemaet har ingen publisert versjon." }),
		);
		expect(await f.client.query(getStatus, { eventId: f.eventId })).toMatchObject({
			status: "cancelled",
			failure: "Det valgte skjemaet har ingen publisert versjon.",
		});
		await f.t.run((ctx) => ctx.db.delete(f.campaignId));
		expect(await f.client.query(getStatus, { eventId: f.eventId })).toBeNull();
	});

	it("requires an internal role", async () => {
		const f = await createDeliveryFixture();
		const student = await insertUser(f.t, "student@example.test");
		await expect(asUser(f.t, student).query(getStatus, { eventId: f.eventId })).rejects.toThrow();
	});
});
