import type { EmailId, SendEmailOptions } from "@convex-dev/resend";
import { DAY_MS, getEventPlanningTime } from "@workspace/shared/time";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	getProductId,
	getRefusalMessage,
	grantRole,
	insertEvent,
	insertFoodItem,
	insertOrganizer,
	insertUser,
	requireValue,
	setup,
} from "../../../test/fixtures";
import { captureEmails, listAll } from "../../../test/mail";
import { api, internal } from "../../_generated/api";
import { trackedEmail } from "../../lib/trackedEmail";
import { getOrganizerEmails } from "../queries";
import { prepareDuePlanning } from "./lifecycle";
import { formatPlanningResponse } from "./notifications";

const NOW = Date.parse("2026-10-01T10:00:00Z");
const START = NOW + 30 * DAY_MS;
const extractToken = (url: string) =>
	requireValue(new URLSearchParams(new URL(url).hash.slice(1)).get("token"));
async function createPlanningScenario() {
	const { t, companyId } = await setup();
	const eventId = await insertEvent(t, companyId, { eventStart: START, published: false });
	const lead = await insertUser(t, "lead@ifinavet.no");
	const helper = await insertUser(t, "helper@ifinavet.no");
	await grantRole(t, lead._id, "internal");
	await insertOrganizer(t, eventId, lead._id);
	await insertOrganizer(t, eventId, helper._id, "medhjelper");
	const editor = asUser(t, lead);
	const initial = await editor.query(api.events.planning.admin.get, { eventId });
	expect(initial.initial.answers.startTime).toBe("16:15");
	const preparation = {
		...initial.initial,
		contactName: "Bedrift",
		contactEmail: "contact@example.com",
		productId: await getProductId(t, "regularEvent"),
		answers: {
			...initial.initial.answers,
			title: "Bli kjent med oss",
			teaser: "Møt utviklerne våre",
			description: "<p>Faglig innhold</p>",
			capacity: 40,
			language: "Norsk",
			alcohol: "no" as const,
			ageRestriction: "none" as const,
		},
	};
	await editor.mutation(api.events.planning.admin.savePreparation, {
		eventId,
		revision: 0,
		...preparation,
	});
	const data = await editor.query(api.events.planning.admin.get, { eventId });
	return { t, eventId, editor, data, preparation };
}
async function createInvitedPlanning() {
	const f = await createPlanningScenario();
	await f.editor.mutation(api.events.planning.admin.send, {
		eventId: f.eventId,
		revision: requireValue(f.data.planning).revision,
		fingerprint: requireValue(f.data.preview).fingerprint,
	});
	const mail = requireValue(
		(await f.t.run((ctx) => ctx.db.query("eventPlanningEmails").collect()))[0],
	);
	const token = extractToken(requireValue(mail.url));
	const form = requireValue(await f.t.mutation(api.events.planning.public.get, { token }));
	return { ...f, mail, token, form };
}
async function createSubmittedPlanning() {
	const f = await createInvitedPlanning();
	const submissionId = crypto.randomUUID();
	const input = {
		token: f.token,
		submissionId,
		revision: f.form.revision,
		answers: f.form.answers,
	};
	await f.t.mutation(api.events.planning.public.submit, input);
	const emails = await f.t.run((ctx) => ctx.db.query("eventPlanningEmails").collect());
	const confirmation = requireValue(emails.find((e) => e.kind === "confirmation"));
	return {
		...f,
		input,
		confirmation,
		confirmationToken: extractToken(requireValue(confirmation.url)),
	};
}
beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
	vi.stubEnv("APP_ENV", "local");
	vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
});
afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
	vi.useRealTimers();
});

describe("company event planning", () => {
	it("does not tag organizers in system planning notices", async () => {
		const f = await createPlanningScenario();
		await f.t.run(async (ctx) => {
			const organizers = await ctx.db.query("eventOrganizers").collect();
			for (const [index, organizer] of organizers.entries()) {
				await ctx.db.insert("memberAccounts", {
					userId: organizer.userId,
					workspaceEmail: `organizer${index}@ifinavet.no`,
					firstName: "Test",
					lastName: "Person",
					stage: "active",
					google: "created",
					slackUserId: `UORGANIZER${index}`,
					updatedAt: NOW,
				});
			}
			await prepareDuePlanning(ctx, requireValue(await ctx.db.get(f.eventId)), NOW);
		});
		const notices = await f.t.run((ctx) => ctx.db.query("slackSystemDeliveries").collect());
		expect(notices).toHaveLength(1);
		expect(notices[0]?.text).not.toContain("<@");
		expect(notices[0]?.text).toContain("Mail for førstegangskontakt");
		expect(notices[0]?.text).toContain("Åpne i Bifrost");
		expect(await f.t.run((ctx) => ctx.db.query("eventSlackNotifications").collect())).toHaveLength(
			1,
		);
	});
	it("records who approved sending in the system channel without claiming delivery", async () => {
		const f = await createInvitedPlanning();
		const notices = await f.t.run((ctx) => ctx.db.query("slackSystemDeliveries").collect());
		expect(notices).toHaveLength(1);
		expect(notices[0]?.text).toContain(
			"Test Testesen har godkjent mail for førstegangskontakt til Testbedrift (contact@example.com)",
		);
		expect(notices[0]?.text).toContain("lagt i kø for utsending");
		expect(notices[0]?.text).toContain("planning=delivery");
		expect(await f.t.run((ctx) => ctx.db.query("eventSlackNotifications").collect())).toHaveLength(
			0,
		);
		await expect(
			f.editor.mutation(api.events.planning.admin.send, {
				eventId: f.eventId,
				revision: requireValue(f.data.planning).revision,
				fingerprint: requireValue(f.data.preview).fingerprint,
			}),
		).rejects.toThrow();
		expect(await f.t.run((ctx) => ctx.db.query("slackSystemDeliveries").collect())).toHaveLength(1);
	});
	it("keeps a requested package change for review without increasing the agreed capacity", async () => {
		const f = await createInvitedPlanning();
		const originalEvent = await f.t.run((ctx) => ctx.db.get(f.eventId));
		const requestedProductId = await getProductId(f.t, "largeEvent");
		const input = {
			token: f.token,
			submissionId: crypto.randomUUID(),
			revision: f.form.revision,
			answers: {
				...f.form.answers,
				requestedProductId,
				capacity: 80,
			},
		};
		await expect(f.t.mutation(api.events.planning.public.submit, input)).rejects.toThrow();
		await f.t.mutation(api.events.planning.public.submit, {
			...input,
			answers: { ...input.answers, capacity: 40 },
		});
		const submission = await f.t.run((ctx) => ctx.db.query("eventPlanningSubmissions").first());
		expect(submission?.answers.requestedProductId).toBe(requestedProductId);
		expect(submission?.draft.requestedProductId).toBe(requestedProductId);
		expect(
			(await f.t.mutation(api.events.planning.public.get, { token: f.token }))?.capacityLimit,
		).toBe(40);
		const event = await f.t.run((ctx) => ctx.db.get(f.eventId));
		expect(event?.participationLimit).toBe(originalEvent?.participationLimit);
	});

	it("prepares orderless events five weeks before and queues each Slack notice only once, without emailing", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId, { eventStart: START });
		const due = getEventPlanningTime(START, 35);
		await t.run(async (ctx) => {
			const event = requireValue(await ctx.db.get(eventId));
			await prepareDuePlanning(ctx, event, due - 1);
		});
		expect(await t.run((ctx) => ctx.db.query("eventPlanning").collect())).toHaveLength(0);
		await t.run(async (ctx) => {
			const event = requireValue(await ctx.db.get(eventId));
			await prepareDuePlanning(ctx, event, due);
			await prepareDuePlanning(ctx, event, due);
		});
		expect(await t.run((ctx) => ctx.db.query("eventPlanning").collect())).toHaveLength(1);
		expect(await t.run((ctx) => ctx.db.query("eventPlanningEmails").collect())).toHaveLength(0);
		expect(await t.run((ctx) => ctx.db.query("eventSlackNotifications").collect())).toHaveLength(1);
		expect(await t.run((ctx) => ctx.db.query("slackSystemDeliveries").collect())).toHaveLength(1);
	});
	it("requires internal authorization and rejects changed invitation previews", async () => {
		const f = await createPlanningScenario();
		await expect(
			f.t.query(api.events.planning.admin.get, { eventId: f.eventId }),
		).rejects.toThrow();
		await expect(
			f.editor.mutation(api.events.planning.admin.send, {
				eventId: f.eventId,
				revision: requireValue(f.data.planning).revision,
				fingerprint: "stale",
			}),
		).rejects.toThrow();
		expect(await f.t.run((ctx) => ctx.db.query("eventPlanningEmails").collect())).toHaveLength(0);
	});
	it("uses organizer CC and Reply-To and suppresses duplicate send actions", async () => {
		const f = await createInvitedPlanning();
		expect(f.mail.envelope.cc).toEqual(["lead@ifinavet.no", "helper@ifinavet.no"]);
		expect(f.mail.envelope.replyTo).toEqual(["lead@ifinavet.no"]);
		expect(f.mail.envelope.text).toContain(f.preparation.signature);
		await expect(
			f.editor.mutation(api.events.planning.admin.send, {
				eventId: f.eventId,
				revision: requireValue(f.data.planning).revision,
				fingerprint: requireValue(f.data.preview).fingerprint,
			}),
		).rejects.toThrow();
		await f.t.mutation(internal.events.planning.delivery.enqueueRendered, {
			id: f.mail._id,
			html: "<p>Invitation</p>",
		});
		await f.t.mutation(internal.events.planning.delivery.enqueueRendered, {
			id: f.mail._id,
			html: "<p>Invitation</p>",
		});
		expect(await f.t.run((ctx) => ctx.db.query("eventPlanningEmails").collect())).toHaveLength(1);
	});
	it("bcc's organizers on the confirmation and not on the invitation that copies them", async () => {
		const f = await createSubmittedPlanning();
		vi.stubEnv("APP_ENV", "test");
		const sent = captureEmails();
		for (const email of [f.mail, f.confirmation])
			await f.t.mutation(internal.events.planning.delivery.enqueueRendered, {
				id: email._id,
				html: "<p>Innhold</p>",
			});
		const [invitation, confirmation] = sent;
		expect(invitation?.cc).toEqual(["lead@ifinavet.no", "helper@ifinavet.no"]);
		expect(invitation?.bcc).toBeUndefined();
		expect(confirmation?.to).toBe("contact@example.com");
		expect(confirmation?.cc).toEqual([]);
		expect(confirmation?.bcc).toEqual(["lead@ifinavet.no", "helper@ifinavet.no"]);

		const emails = await listAll(f.t, "emails");
		expect(emails.map(({ subject, to, cc, bcc }) => ({ subject, to, cc, bcc }))).toEqual([
			{ subject: invitation?.subject, to: ["contact@example.com"], cc: invitation?.cc, bcc: [] },
			{
				subject: confirmation?.subject,
				to: ["contact@example.com"],
				cc: [],
				bcc: confirmation?.bcc,
			},
		]);
		for (const { text, audience } of emails) {
			expect(text).toContain("(personlig lenke)");
			expect(text).not.toContain("token=");
			expect(audience).toBe("internals");
		}
	});
	it("leaves out organizers who are the recipient or have no usable address", async () => {
		const f = await createSubmittedPlanning();
		vi.stubEnv("APP_ENV", "test");
		const sendEmail = vi
			.spyOn(trackedEmail, "sendEmail")
			.mockResolvedValue("email-id" as unknown as EmailId);
		const outside = await insertUser(f.t, "Pending...");
		await insertOrganizer(f.t, f.eventId, outside._id, "medhjelper");
		await f.t.run((ctx) =>
			ctx.db.patch(f.confirmation._id, {
				envelope: { ...f.confirmation.envelope, to: "Helper@IFINAVET.no" },
			}),
		);
		await f.t.mutation(internal.events.planning.delivery.enqueueRendered, {
			id: f.confirmation._id,
			html: "<p>Innhold</p>",
		});
		const [, options] = sendEmail.mock.calls[0] as unknown as [unknown, SendEmailOptions];
		expect(options.bcc).toEqual(["lead@ifinavet.no"]);
	});
	it("uses workspace addresses but skips a deleted organizer with an active account", async () => {
		const f = await createSubmittedPlanning();
		vi.stubEnv("APP_ENV", "test");
		const sendEmail = vi
			.spyOn(trackedEmail, "sendEmail")
			.mockResolvedValue("email-id" as unknown as EmailId);
		const member = await insertUser(f.t, "private@example.test");
		const deleted = await insertUser(f.t, "", { deleted: true });
		await insertOrganizer(f.t, f.eventId, member._id, "medhjelper");
		await insertOrganizer(f.t, f.eventId, deleted._id, "medhjelper");
		await f.t.run(async (ctx) => {
			for (const [userId, workspaceEmail] of [
				[member._id, "member@ifinavet.no"],
				[deleted._id, "deleted@ifinavet.no"],
			] as const)
				await ctx.db.insert("memberAccounts", {
					userId,
					workspaceEmail,
					firstName: "Test",
					lastName: "Person",
					stage: "active",
					google: "created",
					updatedAt: NOW,
				});
		});
		await f.t.mutation(internal.events.planning.delivery.enqueueRendered, {
			id: f.confirmation._id,
			html: "<p>Innhold</p>",
		});
		const [, options] = sendEmail.mock.calls[0] as unknown as [unknown, SendEmailOptions];
		expect(options.bcc).toEqual(["lead@ifinavet.no", "helper@ifinavet.no", "member@ifinavet.no"]);
	});
	it("returns every organizer address when no recipient is excluded", async () => {
		const f = await createSubmittedPlanning();
		const emails = await f.t.run((ctx) => getOrganizerEmails(ctx, f.eventId));
		expect(emails).toEqual(["lead@ifinavet.no", "helper@ifinavet.no"]);
	});
	it("sends the confirmation with an empty bcc when the event has no organizers", async () => {
		const f = await createSubmittedPlanning();
		vi.stubEnv("APP_ENV", "test");
		const sendEmail = vi
			.spyOn(trackedEmail, "sendEmail")
			.mockResolvedValue("email-id" as unknown as EmailId);
		await f.t.run(async (ctx) => {
			for (const organizer of await ctx.db.query("eventOrganizers").collect())
				await ctx.db.delete(organizer._id);
		});
		await f.t.mutation(internal.events.planning.delivery.enqueueRendered, {
			id: f.confirmation._id,
			html: "<p>Innhold</p>",
		});
		const [, options] = sendEmail.mock.calls[0] as unknown as [unknown, SendEmailOptions];
		expect(options.bcc).toEqual([]);
	});
	it("summarizes practical answers safely and keeps lengthy answers bounded", async () => {
		const f = await createPlanningScenario();
		const text = formatPlanningResponse(
			"Bedrift <@everyone>",
			{
				...f.preparation.answers,
				foodAndDrinks: "yes",
				food: "Pizza",
				foodPurchasedBy: "company",
				stand: "yes",
				standDetails: "Kaffe kl. 12",
				notes: "a".repeat(2000),
				description: "<p></p>",
				language: "",
			},
			"Stor <!channel>",
		);
		expect(text).toContain("Bedrift &lt;@everyone&gt; har svart");
		expect(text).not.toContain("<@everyone>");
		expect(text).toContain("Servering: Pizza");
		expect(text).toContain("Hvem ordner serveringen: Bedriften");
		expect(text).toContain("Ønsker for stand: Kaffe kl. 12");
		expect(text).toContain("Ønsket arrangementstype: Stor &lt;!channel&gt;");
		expect(text).toContain("Beskrivelse: Ikke oppgitt");
		expect(text).toContain("Språk: Ikke oppgitt");
		expect(text).not.toContain("a".repeat(181));
		const without = formatPlanningResponse("Bedrift", {
			...f.preparation.answers,
			foodAndDrinks: "no",
			food: "Old food",
			stand: "no",
			standDetails: "Old stand",
		});
		expect(without).not.toContain("Old food");
		expect(without).not.toContain("Old stand");
	});
	it("keeps verified content unpublished until an internal approves, preserving draft edits", async () => {
		const f = await createSubmittedPlanning();
		expect(f.confirmation.envelope.to).toBe("contact@example.com");
		expect(f.confirmation.envelope.cc).toEqual([]);
		await f.t.mutation(api.events.planning.public.submit, f.input);
		expect(await f.t.run((ctx) => ctx.db.query("eventPlanningSubmissions").collect())).toHaveLength(
			1,
		);
		expect((await f.t.run((ctx) => ctx.db.get(f.eventId)))?.title).toBe("Testarrangement");
		expect(
			await f.t.mutation(api.events.planning.public.confirm, { token: f.confirmationToken }),
		).toEqual({ state: "confirmed" });
		expect(
			await f.t.mutation(api.events.planning.public.confirm, { token: f.confirmationToken }),
		).toEqual({ state: "confirmed" });
		const eventNotices = await f.t.run((ctx) => ctx.db.query("eventSlackNotifications").collect());
		const systemNotices = (
			await f.t.run((ctx) => ctx.db.query("slackSystemDeliveries").collect())
		).filter((notice) => !notice.clientMsgId.includes(":send-approved:"));
		expect(eventNotices).toHaveLength(1);
		expect(systemNotices).toHaveLength(1);
		for (const notice of [...eventNotices, ...systemNotices]) {
			expect(notice.text).toContain("Testbedrift har svart på mail for planlegging.");
			expect(notice.text).toContain("Tittel: Bli kjent med oss");
			expect(notice.text).toContain("Antall studenter: 40");
			expect(notice.text).toContain("Start: 16:15");
			expect(notice.text).toContain("planning=review");
		}
		let review = await f.editor.query(api.events.planning.admin.get, { eventId: f.eventId });
		expect(review.event.published).toBe(false);
		expect(review.submission?.status).toBe("ready");
		await f.editor.mutation(api.events.planning.admin.saveReview, {
			submissionId: requireValue(review.submission)._id,
			revision: 0,
			answers: { ...requireValue(review.submission).draft, title: "Redigert tittel" },
		});
		review = await f.editor.query(api.events.planning.admin.get, { eventId: f.eventId });
		const foodItem = await insertFoodItem(f.t);
		expect(
			await f.editor.mutation(api.events.planning.admin.approve, {
				submissionId: requireValue(review.submission)._id,
				revision: 1,
				expectedEvent: review.snapshot,
				acknowledgeChanges: false,
				foodItem,
				registrationOpens: NOW + DAY_MS,
			}),
		).toEqual({ ok: true });
		const event = await f.t.run((ctx) => ctx.db.get(f.eventId));
		expect(event?.published).toBe(true);
		expect(event?.title).toBe("Redigert tittel");
		await expect(
			f.editor.mutation(api.events.planning.admin.approve, {
				submissionId: requireValue(review.submission)._id,
				revision: 1,
				expectedEvent: review.snapshot,
				acknowledgeChanges: false,
				foodItem,
				registrationOpens: NOW + DAY_MS,
			}),
		).rejects.toThrow();
	});
	it("rejects review and approval after the hosting company changes", async () => {
		const f = await createSubmittedPlanning();
		await f.t.mutation(api.events.planning.public.confirm, { token: f.confirmationToken });
		await f.t.run(async (ctx) => {
			const original = requireValue(await ctx.db.get(requireValue(f.data.planning).companyId));
			const { _id, _creationTime, ...company } = original;
			const companyId = await ctx.db.insert("companies", {
				...company,
				name: "Other company",
				orgNumber: 987654321,
			});
			await ctx.db.patch(f.eventId, { hostingCompany: companyId });
		});
		const review = await f.editor.query(api.events.planning.admin.get, { eventId: f.eventId });
		await expect(
			f.editor.mutation(api.events.planning.admin.saveReview, {
				submissionId: requireValue(review.submission)._id,
				revision: 0,
				answers: requireValue(review.submission).draft,
			}),
		).rejects.toThrow("Bedriften er endret");
		await expect(
			f.editor.mutation(api.events.planning.admin.approve, {
				submissionId: requireValue(review.submission)._id,
				revision: 0,
				expectedEvent: review.snapshot,
				acknowledgeChanges: true,
				foodItem: await insertFoodItem(f.t),
				registrationOpens: NOW + DAY_MS,
			}),
		).rejects.toThrow("Bedriften er endret");
		expect((await f.t.run((ctx) => ctx.db.get(f.eventId)))?.published).toBe(false);
	});
	it("refuses to review or approve answers that are no longer the ones shown", async () => {
		const f = await createSubmittedPlanning();
		await f.t.mutation(api.events.planning.public.confirm, { token: f.confirmationToken });
		const review = await f.editor.query(api.events.planning.admin.get, { eventId: f.eventId });
		const submission = requireValue(review.submission);
		const foodItem = await insertFoodItem(f.t);
		const collectRefusalMessages = (revision: number) =>
			Promise.all([
				getRefusalMessage(
					f.editor.mutation(api.events.planning.admin.saveReview, {
						submissionId: submission._id,
						revision,
						answers: submission.draft,
					}),
				),
				getRefusalMessage(
					f.editor.mutation(api.events.planning.admin.approve, {
						submissionId: submission._id,
						revision,
						expectedEvent: review.snapshot,
						acknowledgeChanges: true,
						foodItem,
						registrationOpens: NOW + DAY_MS,
					}),
				),
			]);
		const changed = "Svarene har endret seg. Åpne gjennomgangen på nytt.";
		const superseded = ["Det finnes nyere svar.", "Svarene gjelder ikke lenger."];

		expect(await collectRefusalMessages(submission.revision + 1)).toEqual([changed, changed]);

		const planningId = requireValue(review.planning)._id;
		const { generation } = submission;
		await f.t.run((ctx) => ctx.db.patch(planningId, { generation: generation + 1 }));
		expect(await collectRefusalMessages(submission.revision)).toEqual(superseded);

		await f.t.run((ctx) => ctx.db.patch(planningId, { generation, latestSubmissionId: undefined }));
		expect(await collectRefusalMessages(submission.revision)).toEqual(superseded);

		await f.t.run((ctx) =>
			ctx.db.patch(planningId, { latestSubmissionId: submission._id, status: "manual" }),
		);
		expect(await collectRefusalMessages(submission.revision)).toEqual(superseded);
	});
	it("expires public reads at event start using server time", async () => {
		const f = await createInvitedPlanning();
		vi.setSystemTime(START);
		expect(await f.t.mutation(api.events.planning.public.get, { token: f.token })).toBeNull();
	});
	it("clears both invitation and confirmation URLs after handoff", async () => {
		const f = await createSubmittedPlanning();
		for (const email of [f.mail, f.confirmation]) {
			await f.t.mutation(internal.events.planning.delivery.enqueueRendered, {
				id: email._id,
				html: "<p>Mail</p>",
			});
			expect((await f.t.run((ctx) => ctx.db.get(email._id)))?.url).toBeUndefined();
		}
		expect(await f.t.mutation(api.events.planning.public.get, { token: f.token })).not.toBeNull();
		expect(
			await f.t.mutation(api.events.planning.public.confirm, { token: f.confirmationToken }),
		).toEqual({ state: "confirmed" });
	});
	it("keeps the URL for automatic retries but clears it on terminal failure", async () => {
		const f = await createInvitedPlanning();
		for (let attempt = 1; attempt <= 5; attempt++) {
			await f.t.mutation(internal.events.planning.delivery.recordFailure, {
				id: f.mail._id,
				message: "Rendering failed",
			});
			const email = await f.t.run((ctx) => ctx.db.get(f.mail._id));
			expect(email?.url).toBe(attempt < 5 ? f.mail.url : undefined);
		}
	});
	it("enforces package capacity server-side", async () => {
		const f = await createInvitedPlanning();
		await expect(
			f.t.mutation(api.events.planning.public.submit, {
				token: f.token,
				revision: f.form.revision,
				submissionId: crypto.randomUUID(),
				answers: { ...f.form.answers, capacity: 41 },
			}),
		).rejects.toThrow();
	});
	it.each([
		["yes", "18"],
		["no", "none"],
		["unsure", "unsure"],
	] as const)("derives age restriction from alcohol %s", async (alcohol, ageRestriction) => {
		const f = await createInvitedPlanning();
		await f.t.mutation(api.events.planning.public.submit, {
			token: f.token,
			revision: f.form.revision,
			submissionId: crypto.randomUUID(),
			answers: {
				...f.form.answers,
				venue: "escape",
				alcohol,
				ageRestriction: alcohol === "yes" ? "none" : "18",
			},
		});
		const submissions = await f.t.run((ctx) => ctx.db.query("eventPlanningSubmissions").collect());
		expect(requireValue(submissions[0]).answers.ageRestriction).toBe(ageRestriction);
	});
	it("exposes the main organizer email as the company contact", async () => {
		const f = await createInvitedPlanning();
		expect(f.form.organizerEmail).toBe("lead@ifinavet.no");
		expect(f.form.organizers).toEqual(
			expect.arrayContaining([
				{ name: expect.any(String), email: "lead@ifinavet.no", role: "hovedansvarlig" },
				{ name: expect.any(String), email: "helper@ifinavet.no", role: "medhjelper" },
			]),
		);
	});
	it("expires a used confirmation link after a day", async () => {
		const f = await createSubmittedPlanning();
		const sentAt = await f.t.run(async () => Date.now());
		expect(
			await f.t.mutation(api.events.planning.public.confirm, { token: f.confirmationToken }),
		).toEqual({ state: "confirmed" });
		vi.setSystemTime(sentAt + DAY_MS);
		expect(
			await f.t.mutation(api.events.planning.public.confirm, { token: f.confirmationToken }),
		).toEqual({ state: "expired" });
	});
	it("expires confirmation links and invalidates old links on recipient correction", async () => {
		const f = await createSubmittedPlanning();
		vi.setSystemTime((await f.t.run(async () => Date.now())) + DAY_MS);
		expect(
			await f.t.mutation(api.events.planning.public.confirm, { token: f.confirmationToken }),
		).toEqual({ state: "expired" });
		const data = await f.editor.query(api.events.planning.admin.get, { eventId: f.eventId });
		await f.editor.mutation(api.events.planning.admin.savePreparation, {
			eventId: f.eventId,
			revision: requireValue(data.planning).revision,
			...f.preparation,
			contactEmail: "corrected@example.com",
		});
		expect(await f.t.mutation(api.events.planning.public.get, { token: f.token })).toBeNull();
	});
	it.each(["email.sent", "email.delivered"])(
		"announces an invitation once in both Slack queues after %s",
		async (first) => {
			const f = await createInvitedPlanning();
			expect(
				await f.t.run((ctx) => ctx.db.query("eventSlackNotifications").collect()),
			).toHaveLength(0);
			await f.t.run((ctx) =>
				ctx.db.patch(f.mail._id, { status: "queued", emailId: "provider-id" }),
			);
			for (const type of [first, "email.sent", "email.delivered", "email.delivered"]) {
				await f.t.mutation(internal.events.planning.delivery.recordProviderEvent, {
					emailId: "provider-id",
					type,
				});
			}
			const eventNotices = await f.t.run((ctx) =>
				ctx.db.query("eventSlackNotifications").collect(),
			);
			const systemNotices = (
				await f.t.run((ctx) => ctx.db.query("slackSystemDeliveries").collect())
			).filter((notice) => !notice.clientMsgId.includes(":send-approved:"));
			expect(eventNotices).toHaveLength(1);
			expect(systemNotices).toHaveLength(1);
			expect(eventNotices[0]?.text).toContain("er sendt til contact@example.com");
			expect(eventNotices[0]?.text).toContain("planning=delivery");
			expect(systemNotices[0]?.text).toContain("er sendt til contact@example.com");
			await f.t.mutation(internal.events.planning.delivery.recordProviderEvent, {
				emailId: "provider-id",
				type: "email.bounced",
			});
			expect(
				await f.t.run((ctx) => ctx.db.query("eventSlackNotifications").collect()),
			).toHaveLength(2);
		},
	);
	it("does not announce verification emails as invitations", async () => {
		const f = await createSubmittedPlanning();
		await f.t.run((ctx) =>
			ctx.db.patch(f.confirmation._id, { status: "queued", emailId: "confirmation-id" }),
		);
		await f.t.mutation(internal.events.planning.delivery.recordProviderEvent, {
			emailId: "confirmation-id",
			type: "email.sent",
		});
		expect(await f.t.run((ctx) => ctx.db.query("eventSlackNotifications").collect())).toHaveLength(
			0,
		);
		expect(await f.t.run((ctx) => ctx.db.query("slackSystemDeliveries").collect())).toHaveLength(1);
	});
	it("persists bounces, alerts both Slack queues and ignores late sent callbacks", async () => {
		const f = await createInvitedPlanning();
		await f.t.run((ctx) => ctx.db.patch(f.mail._id, { status: "queued", emailId: "provider-id" }));
		await f.t.mutation(internal.feedback.delivery.messages.onEmailEvent, {
			id: "provider-id" as EmailId,
			event: {
				type: "email.bounced",
				created_at: new Date(NOW).toISOString(),
				data: {
					bounce: { message: "Invalid recipient", type: "Permanent", subType: "General" },
					email_id: "provider-id",
					from: "info@ifinavet.no",
					to: ["contact@example.com"],
					subject: "Invitation",
					created_at: new Date(NOW).toISOString(),
				},
			},
		});
		await f.t.mutation(internal.events.planning.delivery.recordProviderEvent, {
			emailId: "provider-id",
			type: "email.sent",
		});
		const mail = await f.t.run((ctx) => ctx.db.get(f.mail._id));
		expect(mail?.status).toBe("bounced");
		expect(mail?.error).toContain("avviste");
		expect(await f.t.run((ctx) => ctx.db.query("eventSlackNotifications").collect())).toHaveLength(
			1,
		);
		expect(await f.t.run((ctx) => ctx.db.query("slackSystemDeliveries").collect())).toHaveLength(2);
		await expect(
			f.editor.mutation(api.events.planning.admin.retryEmail, { id: f.mail._id }),
		).rejects.toThrow();
	});
	it("recovers a missed delivered callback without sending a duplicate", async () => {
		const f = await createInvitedPlanning();
		await f.t.run((ctx) =>
			ctx.db.patch(f.mail._id, { status: "sent", emailId: "provider-id", nextAttemptAt: NOW }),
		);
		vi.spyOn(trackedEmail, "status").mockResolvedValue({
			status: "delivered",
			errorMessage: null,
			bounced: false,
			complained: false,
			failed: false,
			deliveryDelayed: false,
			opened: false,
			clicked: false,
		});
		await f.t.mutation(internal.events.planning.delivery.recover, {});
		expect((await f.t.run((ctx) => ctx.db.get(f.mail._id)))?.status).toBe("delivered");
		expect(await f.t.run((ctx) => ctx.db.query("eventSlackNotifications").collect())).toHaveLength(
			1,
		);
		expect(await f.t.run((ctx) => ctx.db.query("slackSystemDeliveries").collect())).toHaveLength(2);
		expect(await f.t.run((ctx) => ctx.db.query("eventPlanningEmails").collect())).toHaveLength(1);
	});
	it("sends as the organizer only on the configured verified domain", async () => {
		vi.stubEnv("PLANNING_VERIFIED_SENDER_DOMAIN", "ifinavet.no");
		const f = await createInvitedPlanning();
		expect(f.mail.envelope.from).toContain("<lead@ifinavet.no>");
	});
	it("rejects confirmation of an older submission and stale internal approval", async () => {
		const f = await createSubmittedPlanning();
		await f.t.mutation(api.events.planning.public.submit, {
			...f.input,
			submissionId: crypto.randomUUID(),
			answers: { ...f.input.answers, title: "Nyeste svar" },
		});
		expect(
			await f.t.mutation(api.events.planning.public.confirm, { token: f.confirmationToken }),
		).toEqual({ state: "invalid" });
		const emails = await f.t.run((ctx) => ctx.db.query("eventPlanningEmails").collect());
		const newest = requireValue(emails.filter((e) => e.kind === "confirmation").at(-1));
		await f.t.mutation(api.events.planning.public.confirm, {
			token: extractToken(requireValue(newest.url)),
		});
		const review = await f.editor.query(api.events.planning.admin.get, { eventId: f.eventId });
		await f.t.run((ctx) => ctx.db.patch(f.eventId, { title: "Endret av en annen arrangør" }));
		const foodItem = await insertFoodItem(f.t);
		await expect(
			f.editor.mutation(api.events.planning.admin.approve, {
				submissionId: requireValue(review.submission)._id,
				revision: 0,
				expectedEvent: review.snapshot,
				acknowledgeChanges: true,
				foodItem,
				registrationOpens: NOW + DAY_MS,
			}),
		).rejects.toThrow();
		expect((await f.t.run((ctx) => ctx.db.get(f.eventId)))?.published).toBe(false);
	});
	it("cancels and alerts when organizers change after send approval", async () => {
		const f = await createInvitedPlanning();
		await f.t.run(async (ctx) => {
			const organizers = await ctx.db
				.query("eventOrganizers")
				.withIndex("by_eventId", (q) => q.eq("eventId", f.eventId))
				.collect();
			await ctx.db.delete(requireValue(organizers[0])._id);
		});
		await f.t.mutation(internal.events.planning.delivery.enqueueRendered, {
			id: f.mail._id,
			html: "<p>Invitation</p>",
		});
		expect((await f.t.run((ctx) => ctx.db.get(f.mail._id)))?.status).toBe("cancelled");
		expect((await f.t.run((ctx) => ctx.db.get(f.mail._id)))?.url).toBeUndefined();
		expect(await f.t.run((ctx) => ctx.db.query("eventSlackNotifications").collect())).toHaveLength(
			1,
		);
	});
	it("allows only one explicit retry of a failed invitation", async () => {
		const f = await createInvitedPlanning();
		await f.t.run((ctx) => ctx.db.patch(f.mail._id, { status: "failed", error: "Provider error" }));
		await f.editor.mutation(api.events.planning.admin.retryEmail, { id: f.mail._id });
		await expect(
			f.editor.mutation(api.events.planning.admin.retryEmail, { id: f.mail._id }),
		).rejects.toThrow();
		const emails = await f.t.run((ctx) => ctx.db.query("eventPlanningEmails").collect());
		expect(emails).toHaveLength(2);
		expect(emails.find((e) => e._id === f.mail._id)?.url).toBeUndefined();
		const replacement = requireValue(emails.find((e) => e._id !== f.mail._id));
		expect(replacement.url).not.toBe(f.mail.url);
		expect(await f.t.mutation(api.events.planning.public.get, { token: f.token })).toBeNull();
		expect(
			await f.t.mutation(api.events.planning.public.get, {
				token: extractToken(requireValue(replacement.url)),
			}),
		).not.toBeNull();
	});
	it("alerts again if a delayed message subsequently bounces", async () => {
		const f = await createInvitedPlanning();
		await f.t.run((ctx) => ctx.db.patch(f.mail._id, { status: "queued", emailId: "provider-id" }));
		await f.t.mutation(internal.events.planning.delivery.recordProviderEvent, {
			emailId: "provider-id",
			type: "email.delivery_delayed",
		});
		await f.t.mutation(internal.events.planning.delivery.recordProviderEvent, {
			emailId: "provider-id",
			type: "email.bounced",
		});
		expect(await f.t.run((ctx) => ctx.db.query("eventSlackNotifications").collect())).toHaveLength(
			2,
		);
		expect((await f.t.run((ctx) => ctx.db.get(f.mail._id)))?.status).toBe("bounced");
	});
});
