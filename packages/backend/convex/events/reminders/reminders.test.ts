import type { SendEmailOptions } from "@convex-dev/resend";
import { REMINDER_INFO_MAX_LENGTH } from "@workspace/shared/events/reminder";
import { describe, expect, it, vi } from "vitest";
import {
	asUser,
	DAY_IN_MS,
	type EventOverrides,
	getRefusalMessage,
	HOUR_IN_MS,
	insertAccount,
	insertEvent,
	insertInternal,
	insertMember,
	insertOrganizer,
	insertPosition,
	insertRegistration,
	insertUser,
	setup,
	type TestBackend,
} from "../../../test/fixtures";
import { api, internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { trackedEmail as resend } from "../../lib/trackedEmail";

async function setupEvent(overrides: EventOverrides = {}) {
	const { t, companyId } = await setup();
	const eventId = await insertEvent(t, companyId, { remindersEnabled: true, ...overrides });
	return { t, companyId, eventId };
}

async function listQueuedReminders(t: TestBackend) {
	return t.run(async (ctx) => {
		const jobs = await ctx.db.system.query("_scheduled_functions").collect();
		return jobs
			.filter((job) => job.name.endsWith("sendEventReminder"))
			.map((job) => job.args[0] as { eventId: Id<"events">; kind: string });
	});
}

async function createInternalClient(t: TestBackend, email = "internal@example.test") {
	const user = await insertMember(t, "internal", email);
	return { user, client: asUser(t, user) };
}

async function registerStudent(t: TestBackend, eventId: Id<"events">) {
	const student = await insertUser(t, "registered@example.test");
	await insertRegistration(t, eventId, student._id, "registered");
	return student;
}

async function insertDelivery(t: TestBackend, eventId: Id<"events">, sent: boolean) {
	const student = await registerStudent(t, eventId);
	await t.run(async (ctx) => {
		const event = await ctx.db.get(eventId);
		await ctx.db.insert("eventReminders", { eventId, kind: "twoDays", queuedAt: Date.now() });
		await ctx.db.insert("eventReminderDeliveries", {
			eventId,
			eventStart: event?.eventStart ?? 0,
			kind: "twoDays",
			userId: student._id,
			emailId: "email-id",
			sent,
		});
	});
}

async function listSystemAlerts(t: TestBackend) {
	return t.run((ctx) => ctx.db.query("slackSystemDeliveries").collect());
}

describe("approveEventReminder", () => {
	it("saves the info and queues the reminder once", async () => {
		const { t, eventId } = await setupEvent({ eventStart: Date.now() + 2 * DAY_IN_MS });
		const { user, client } = await createInternalClient(t);
		await registerStudent(t, eventId);
		const { approveEventReminder } = api.events.reminders.mutations;

		await client.mutation(approveEventReminder, { eventId, text: "  Ta med PC.  " });
		const message = await getRefusalMessage(
			client.mutation(approveEventReminder, { eventId, text: "" }),
		);

		expect(message).toContain("allerede sendt");
		expect(await listQueuedReminders(t)).toEqual([{ eventId, kind: "twoDays" }]);
		expect(await client.query(api.events.reminders.queries.getEventReminders, { eventId })).toEqual(
			{
				sendable: true,
				info: "Ta med PC.",
				approvedAt: expect.any(Number),
				approvedBy: "Test Testesen",
				delivered: false,
			},
		);
		const rows = await t.run((ctx) => ctx.db.query("eventReminders").collect());
		expect(rows).toEqual([expect.objectContaining({ approvedBy: user._id })]);
	});

	it("refuses users without an internal role", async () => {
		const { t, eventId } = await setupEvent({ eventStart: Date.now() + 2 * DAY_IN_MS });
		const student = asUser(t, await insertUser(t, "student@example.test"));
		const message = await getRefusalMessage(
			student.mutation(api.events.reminders.mutations.approveEventReminder, {
				eventId,
				text: "",
			}),
		);
		expect(message).toContain("Du har ikke tilgang");
		expect(await listQueuedReminders(t)).toEqual([]);
	});

	it("sends for an event whose reminders were switched off and switches them on", async () => {
		const { t, eventId } = await setupEvent({
			eventStart: Date.now() + 2 * DAY_IN_MS,
			remindersEnabled: false,
		});
		const { client } = await createInternalClient(t);
		await registerStudent(t, eventId);
		await client.mutation(api.events.reminders.mutations.approveEventReminder, {
			eventId,
			text: "",
		});
		expect(await listQueuedReminders(t)).toEqual([{ eventId, kind: "twoDays" }]);
		expect(await t.run((ctx) => ctx.db.get(eventId))).toMatchObject({ remindersEnabled: true });
	});

	it("refuses events that are hidden, external or started", async () => {
		const { t, companyId } = await setup();
		const { client } = await createInternalClient(t);
		const soon = Date.now() + DAY_IN_MS;
		const events = await Promise.all([
			insertEvent(t, companyId, { eventStart: soon, remindersEnabled: true, published: false }),
			insertEvent(t, companyId, { eventStart: soon, remindersEnabled: true, externalEvent: true }),
			insertEvent(t, companyId, { eventStart: Date.now() - HOUR_IN_MS, remindersEnabled: true }),
		]);
		for (const eventId of events)
			await expect(
				client.mutation(api.events.reminders.mutations.approveEventReminder, { eventId, text: "" }),
			).rejects.toThrow();
		expect(await listQueuedReminders(t)).toEqual([]);
	});

	it("refuses an event nobody is registered for", async () => {
		const { t, eventId } = await setupEvent({ eventStart: Date.now() + DAY_IN_MS });
		const { client } = await createInternalClient(t);
		const message = await getRefusalMessage(
			client.mutation(api.events.reminders.mutations.approveEventReminder, { eventId, text: "" }),
		);
		expect(message).toContain("Ingen er påmeldt");
		expect(await listQueuedReminders(t)).toEqual([]);
	});

	it("rejects info over the length limit", async () => {
		const { t, eventId } = await setupEvent({ eventStart: Date.now() + DAY_IN_MS });
		const { client } = await createInternalClient(t);
		await expect(
			client.mutation(api.events.reminders.mutations.saveReminderInfo, {
				eventId,
				text: "a".repeat(REMINDER_INFO_MAX_LENGTH + 1),
			}),
		).rejects.toThrow();
	});
});

describe("retryEventReminder", () => {
	it("queues the approved reminder again until a mail is delivered", async () => {
		const { t, eventId } = await setupEvent({ eventStart: Date.now() + DAY_IN_MS });
		const { client } = await createInternalClient(t);
		await insertDelivery(t, eventId, false);
		await client.mutation(api.events.reminders.mutations.retryEventReminder, { eventId });
		expect(await listQueuedReminders(t)).toEqual([{ eventId, kind: "twoDays" }]);
	});

	it("refuses unapproved and delivered reminders", async () => {
		const { t, companyId, eventId } = await setupEvent({ eventStart: Date.now() + DAY_IN_MS });
		const { client } = await createInternalClient(t);
		await registerStudent(t, eventId);
		const { retryEventReminder } = api.events.reminders.mutations;
		expect(await getRefusalMessage(client.mutation(retryEventReminder, { eventId }))).toContain(
			"ikke godkjent",
		);
		const delivered = await insertEvent(t, companyId, {
			eventStart: Date.now() + DAY_IN_MS,
			remindersEnabled: true,
		});
		await insertDelivery(t, delivered, true);
		expect(
			await getRefusalMessage(client.mutation(retryEventReminder, { eventId: delivered })),
		).toContain("allerede sendt");
		expect(await listQueuedReminders(t)).toEqual([]);
	});
});

describe("alertMissingReminders", () => {
	it("alerts once for a started event nobody approved", async () => {
		const { t, eventId } = await setupEvent({ eventStart: Date.now() - HOUR_IN_MS });
		await t.mutation(internal.events.reminders.mutations.alertMissingReminders, {});
		await t.mutation(internal.events.reminders.mutations.alertMissingReminders, {});
		const alerts = await listSystemAlerts(t);
		expect(alerts).toHaveLength(1);
		expect(alerts[0]?.clientMsgId).toContain(eventId);
		expect(alerts[0]?.text).toContain("🚨 *Ingen påminnelsesmail ble sendt*");
		expect(alerts[0]?.text).toContain("godkjente aldri påminnelsesmailen i Bifrost");
	});

	it("alerts when an approved reminder was never delivered", async () => {
		const { t, eventId } = await setupEvent({ eventStart: Date.now() - HOUR_IN_MS });
		await insertDelivery(t, eventId, false);
		await t.mutation(internal.events.reminders.mutations.alertMissingReminders, {});
		const alerts = await listSystemAlerts(t);
		expect(alerts).toHaveLength(1);
		expect(alerts[0]?.text).toContain("ble godkjent, men ingen mail ble levert");
	});

	it("stays quiet for delivered, upcoming, old and external events", async () => {
		const { t, companyId, eventId } = await setupEvent({ eventStart: Date.now() - HOUR_IN_MS });
		await insertDelivery(t, eventId, true);
		await insertEvent(t, companyId, {
			eventStart: Date.now() + HOUR_IN_MS,
			remindersEnabled: true,
		});
		await insertEvent(t, companyId, {
			eventStart: Date.now() - 2 * DAY_IN_MS,
			remindersEnabled: true,
		});
		await insertEvent(t, companyId, {
			eventStart: Date.now() - HOUR_IN_MS,
			remindersEnabled: true,
			externalEvent: true,
		});
		await t.mutation(internal.events.reminders.mutations.alertMissingReminders, {});
		expect(await listSystemAlerts(t)).toEqual([]);
	});
});

describe("getOwnReminderInfo", () => {
	it("shows the info only to registered students", async () => {
		const { t, eventId } = await setupEvent({ eventStart: Date.now() + DAY_IN_MS });
		const { client } = await createInternalClient(t);
		await client.mutation(api.events.reminders.mutations.saveReminderInfo, {
			eventId,
			text: "Last ned Docker.",
		});
		const registered = await insertUser(t, "registered@example.test");
		const waitlisted = await insertUser(t, "waitlist@example.test");
		await insertRegistration(t, eventId, registered._id, "registered");
		await insertRegistration(t, eventId, waitlisted._id, "waitlist");
		const { getOwnReminderInfo } = api.events.reminders.queries;
		const args = { eventIdentifier: eventId };

		expect(await asUser(t, registered).query(getOwnReminderInfo, args)).toBe("Last ned Docker.");
		expect(await asUser(t, waitlisted).query(getOwnReminderInfo, args)).toBeNull();
		expect(await t.query(getOwnReminderInfo, args)).toBeNull();
	});
});

describe("getEventReminders", () => {
	it("is not sendable once the event has started", async () => {
		const { t, eventId } = await setupEvent({ eventStart: Date.now() - HOUR_IN_MS });
		const { client } = await createInternalClient(t);
		expect(
			await client.query(api.events.reminders.queries.getEventReminders, { eventId }),
		).toMatchObject({ sendable: false, approvedAt: null, delivered: false });
	});

	it("reports delivery once a mail is sent", async () => {
		const { t, eventId } = await setupEvent({ eventStart: Date.now() + DAY_IN_MS });
		const { client } = await createInternalClient(t);
		await insertDelivery(t, eventId, true);
		expect(
			await client.query(api.events.reminders.queries.getEventReminders, { eventId }),
		).toMatchObject({ approvedAt: expect.any(Number), approvedBy: null, delivered: true });
	});
});

describe("previewEventReminder", () => {
	it("renders markdown links and escapes raw html", async () => {
		const { t, eventId } = await setupEvent({ eventStart: Date.now() + DAY_IN_MS });
		const { client } = await createInternalClient(t);
		const preview = await client.action(api.events.reminders.emails.previewEventReminder, {
			eventId,
			info: "Last ned [Docker](https://docker.com).\n<script>alert(1)</script>\n[x](javascript:alert(1))",
		});
		expect(preview?.html).toContain('href="https://docker.com"');
		expect(preview?.html).toContain("&lt;script&gt;");
		expect(preview?.html).not.toContain("<script");
		expect(preview?.html).not.toContain("javascript:");
	});

	it("renders the draft info for internals only", async () => {
		const { t, eventId } = await setupEvent({ eventStart: Date.now() + DAY_IN_MS });
		const { client } = await createInternalClient(t);
		const preview = await client.action(api.events.reminders.emails.previewEventReminder, {
			eventId,
			info: "Ta med PC.",
		});
		expect(preview?.subject).toContain("Bedriftspresentasjon med Testbedrift");
		expect(preview?.html).toContain("Ta med PC.");
		const student = asUser(t, await insertUser(t, "student@example.test"));
		await expect(
			student.action(api.events.reminders.emails.previewEventReminder, { eventId, info: "" }),
		).rejects.toThrow();
	});
});

describe("emailContext", () => {
	it("sends to registered students and signs as the lead organizer", async () => {
		const { t, eventId } = await setupEvent({ location: "Escape" });
		const registered = await insertUser(t, "registered@example.test");
		const waitlisted = await insertUser(t, "waitlist@example.test");
		const deleted = await insertUser(t, "deleted@example.test", { deleted: true });
		await insertRegistration(t, eventId, registered._id, "registered");
		await insertRegistration(t, eventId, waitlisted._id, "waitlist");
		await insertRegistration(t, eventId, deleted._id, "registered");
		const lead = await insertUser(t, "lead@example.test", {
			firstName: "Kari",
			lastName: "Nordmann",
		});
		await insertInternal(t, lead._id, "Bedriftskontakt", {
			positionId: await insertPosition(t, "Bedriftskontakt", { email: "bedrift@ifinavet.no" }),
		});
		await insertOrganizer(t, eventId, lead._id);

		const context = await t.query(internal.events.reminders.queries.emailContext, { eventId });

		expect(context).toMatchObject({
			company: "Testbedrift",
			location: "Escape",
			signature: {
				name: "Kari Nordmann",
				position: "Bedriftskontakt",
				email: "bedrift@ifinavet.no",
			},
			recipients: [{ userId: registered._id, email: "registered@example.test" }],
		});
	});

	it("uses the workspace address of the lead organizer without a position address", async () => {
		const { t, eventId } = await setupEvent();
		const lead = await insertUser(t, "lead@uio.example");
		await insertAccount(t, lead._id, "lead@ifinavet.no");
		await insertOrganizer(t, eventId, lead._id);

		const context = await t.query(internal.events.reminders.queries.emailContext, { eventId });

		expect(context?.signature.email).toBe("lead@ifinavet.no");
	});

	it("sends once to a registered organizer's workspace address", async () => {
		const { t, eventId } = await setupEvent();
		const organizer = await insertUser(t, "organizer@uio.example");
		const workspaceLogin = await insertUser(t, "organizer@ifinavet.no");
		const member = await insertUser(t, "member@uio.example");
		await insertAccount(t, organizer._id, "organizer@ifinavet.no");
		await insertAccount(t, member._id, "member@ifinavet.no");
		await insertOrganizer(t, eventId, organizer._id, "medhjelper");
		for (const { _id } of [organizer, workspaceLogin, member])
			await insertRegistration(t, eventId, _id, "registered");

		const context = await t.query(internal.events.reminders.queries.emailContext, { eventId });

		expect(context?.recipients).toEqual([
			{ userId: organizer._id, email: "organizer@ifinavet.no" },
			{ userId: member._id, email: "member@uio.example" },
		]);
	});

	it("falls back to Navet without a lead organizer", async () => {
		const { t, eventId } = await setupEvent();
		const context = await t.query(internal.events.reminders.queries.emailContext, { eventId });
		expect(context?.signature).toEqual({ name: "Navet", email: "arrangement@ifinavet.no" });
	});

	it("builds the email for events whose reminders were switched off", async () => {
		const { t, eventId } = await setupEvent({ remindersEnabled: false });
		expect(
			await t.query(internal.events.reminders.queries.emailContext, { eventId }),
		).not.toBeNull();
	});
});

describe("sendEventReminder", () => {
	it("does not send once the event has started", async () => {
		const { t, eventId } = await setupEvent({ eventStart: Date.now() - HOUR_IN_MS });
		const user = await insertUser(t, "started@example.test");
		await insertRegistration(t, eventId, user._id, "registered");
		const sendEmail = vi.spyOn(resend, "sendEmail");
		await t.action(internal.events.reminders.emails.sendEventReminder, {
			eventId,
			kind: "twoDays",
		});
		expect(sendEmail).not.toHaveBeenCalled();
		vi.restoreAllMocks();
	});

	it("does not bcc organizers on the reminder sent to each student", async () => {
		const { t, eventId } = await setupEvent({ eventStart: Date.now() + 5 * DAY_IN_MS });
		const lead = await insertUser(t, "lead@example.test");
		const student = await insertUser(t, "student@example.test");
		await insertOrganizer(t, eventId, lead._id);
		await insertRegistration(t, eventId, student._id, "registered");
		const sendEmail = vi.spyOn(resend, "sendEmail").mockResolvedValue("email-id" as never);

		await t.action(internal.events.reminders.emails.sendEventReminder, {
			eventId,
			kind: "twoDays",
		});

		const [, options] = sendEmail.mock.calls[0] as unknown as [unknown, SendEmailOptions];
		expect(options.to).toBe("student@example.test");
		expect(options.bcc).toBeUndefined();
		vi.restoreAllMocks();
	});

	it("keeps sending to the rest when one recipient fails", async () => {
		const { t, eventId } = await setupEvent({ eventStart: Date.now() + 5 * DAY_IN_MS });
		const first = await insertUser(t, "first@example.test");
		const second = await insertUser(t, "second@example.test");
		await insertRegistration(t, eventId, first._id, "registered");
		await insertRegistration(t, eventId, second._id, "registered");
		const sendEmail = vi
			.spyOn(resend, "sendEmail")
			.mockRejectedValueOnce(new Error("invalid recipient"))
			.mockResolvedValue("email-id" as never);
		vi.spyOn(console, "error").mockImplementation(() => undefined);

		await t.action(internal.events.reminders.emails.sendEventReminder, {
			eventId,
			kind: "twoDays",
		});

		expect(sendEmail).toHaveBeenCalledTimes(2);
		expect(sendEmail).toHaveBeenLastCalledWith(
			expect.anything(),
			expect.objectContaining({ to: "second@example.test" }),
		);
		vi.restoreAllMocks();
	});
});
