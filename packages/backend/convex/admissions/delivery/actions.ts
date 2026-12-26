"use node";

import { interviewDetails, roomUrl } from "@workspace/shared/admissions";
import { BIFROST_URL } from "@workspace/shared/constants";
import { EVENT_CONTACT_EMAIL, INFO_EMAIL } from "@workspace/shared/constants/contact";
import { MINUTE_MS } from "@workspace/shared/time";
import { ConvexError, v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc } from "../../_generated/dataModel";
import { type ActionCtx, action, internalAction } from "../../_generated/server";
import { googleConfig } from "../../iam/config";
import {
	calendarEventId,
	googleCalendarClient,
	overlapsBusy,
	readExternalBusy,
} from "../../iam/googleCalendar";
import { postSlackNotice } from "../../iam/slack";
import { EMAIL_DELIVERY_ERRORS } from "../../lib/emailDelivery";
import { trackedEmail } from "../../lib/trackedEmail";
import { literalUnion } from "../../lib/validators";
import { requireInterviewNotice, validateRoom } from "../rules";
import { operationValidator } from "../schema";
import { renderMessage, when } from "./mail";
import {
	admissionsSlack,
	archiveAdmissionsChannel,
	ensureAdmissionsChannel,
	type Slack,
} from "./slack";
import type { Operation } from "./workflow";

function current(ctx: ActionCtx, operation: Operation) {
	return ctx.runQuery(internal.admissions.internal.operationIsCurrent, { operation });
}

function holdChangedRecipient(ctx: ActionCtx, operation: Operation, emailKey: string) {
	return ctx.runMutation(internal.admissions.internal.holdChangedRecipient, {
		operation,
		emailKey,
	});
}

async function admissionsChannel(
	ctx: ActionCtx,
	slack: Slack,
	period: Doc<"admissionPeriods">,
	people: Array<{ email: string }>,
): Promise<string> {
	return ensureAdmissionsChannel(slack, period, people, (memberIds) =>
		ctx.runMutation(internal.admissions.internal.saveSlackManagedMembers, {
			periodId: period._id,
			expectedRevision: period.revision,
			memberIds,
		}),
	);
}

async function requireCurrentPublish(ctx: ActionCtx, claimed: DeliveryContext) {
	if (await current(ctx, claimed.job)) return;
	await queueLatePublishCleanup(ctx, claimed);
	throw new StaleAdmissionJob();
}

async function queueLatePublishCleanup(ctx: ActionCtx, claimed: DeliveryContext) {
	if (!claimed.interview) return;
	await ctx.runMutation(internal.admissions.delivery.cancellation.queueStalePublishCleanup, {
		periodId: claimed.period._id,
		interviewId: claimed.interview._id,
		publishedRevision: claimed.job.revision,
		recipient: claimed.job.recipient ?? claimed.applicant?.email,
	});
}

async function deliverEmail(
	ctx: ActionCtx,
	claimed: DeliveryContext,
	kind: Doc<"admissionDeliveries">["kind"],
	key: string,
	variant: Parameters<typeof renderMessage>[0]["kind"],
) {
	const { period, application, applicant, job } = claimed;
	if (!application || !applicant) throw new Error("Fant ikke søknaden eller søkeren.");
	const mail = await renderMessage({
		kind: variant,
		application,
		applicantName: applicant.name,
		periodTitle: period.title,
		interview: claimed.interview,
	});
	if (job.kind === "publish") await requireCurrentPublish(ctx, claimed);
	else if (!(await current(ctx, job))) throw new StaleAdmissionJob();
	const emailId = await trackedEmail.sendEmail(ctx, {
		from: `Navet <${INFO_EMAIL}>`,
		replyTo: [EVENT_CONTACT_EMAIL],
		to: job.recipient ?? applicant.email,
		...mail,
		idempotencyKey: key,
	});
	await ctx.runMutation(internal.admissions.delivery.tracking.recordQueued, {
		periodId: period._id,
		applicationId: application._id,
		kind,
		idempotencyKey: key,
		emailId,
	});
	return emailId;
}

type DeliveryContext = NonNullable<Awaited<ReturnType<typeof context>>>;

function interviewContacts(claimed: DeliveryContext) {
	const { period, interview, interviewers } = claimed;
	if (!interview) throw new Error("Fant ikke intervjuet.");
	if (interview.interviewerIds.length < 2)
		throw new Error("Et intervju må ha minst to intervjuere.");
	return interview.interviewerIds.map((userId) => {
		const person = interviewers.find((entry) => entry.userId === userId);
		const selection = period.interviewers.find((entry) => entry.userId === userId);
		if (!person || !selection?.selectedCalendarIds.length)
			throw new Error("En intervjuer mangler e-post eller en valgt kalender.");
		return { ...person, calendars: selection.selectedCalendarIds };
	});
}

async function assertInterviewerAvailability(
	config: ReturnType<typeof googleConfig>,
	person: ReturnType<typeof interviewContacts>[number],
	claimed: DeliveryContext,
) {
	const { interview, period } = claimed;
	if (!interview) throw new Error("Fant ikke intervjuet.");
	const endWithBuffer = interview.endAt + period.buffer * MINUTE_MS;
	const client = googleCalendarClient(config, person.email);
	const from = new Date(interview.startAt).toISOString();
	const to = new Date(endWithBuffer).toISOString();
	const ownedEvents = new Map([
		[
			interview._id,
			{
				eventId:
					interview.calendarEventId ?? (await calendarEventId(`navet-admissions:${interview._id}`)),
				interviewId: interview._id,
				periodId: period._id,
			},
		],
	]);
	const busy = await readExternalBusy(client, person.calendars, from, to, ownedEvents);
	if (busy.flat().some((interval) => overlapsBusy(interval, interview.startAt, endWithBuffer)))
		throw new Error(
			"En intervjuer er opptatt i en valgt kalender. Endre tidspunktet før publisering.",
		);
}

async function publish(ctx: ActionCtx, claimed: DeliveryContext) {
	const { period, application, interview, applicant, job } = claimed;
	if (!application || !interview || !applicant || interview.status !== "scheduled")
		throw new Error("Intervjuet finnes ikke lenger eller er avlyst.");
	if (!job.rescheduled) requireInterviewNotice(interview.startAt);
	const contacts = interviewContacts(claimed);
	const config = googleConfig();
	await Promise.all(
		contacts.map((person) => assertInterviewerAvailability(config, person, claimed)),
	);

	if (!(await current(ctx, job))) throw new StaleAdmissionJob();
	const owner = contacts[0];
	if (!owner) throw new Error("Fant ingen kalenderansvarlig for intervjuet.");
	const ownerChanged =
		interview.calendarEventId !== undefined &&
		interview.calendarOwnerId !== undefined &&
		interview.calendarOwnerId !== owner.userId;
	if (ownerChanged) await cancelCalendarEvent(ctx, claimed);
	const eventId = ownerChanged
		? await calendarEventId(`navet-admissions:${interview._id}:${interview.revision}`)
		: (interview.calendarEventId ?? (await calendarEventId(`navet-admissions:${interview._id}`)));
	const event = {
		summary: `Opptaksintervju, ${period.title}`,
		location: interview.room,
		description: interviewDetails(),
		start: { dateTime: new Date(interview.startAt).toISOString(), timeZone: period.timezone },
		end: { dateTime: new Date(interview.endAt).toISOString(), timeZone: period.timezone },
		attendees: [
			...new Map([
				[applicant.email.toLowerCase(), { email: applicant.email }],
				...contacts
					.filter((person) => person.userId !== owner.userId)
					.map((person) => [person.email.toLowerCase(), { email: person.email }] as const),
			]).values(),
		],
		visibility: "private",
		guestsCanModify: false,
		extendedProperties: {
			shared: {
				navetAdmissionsPeriodId: period._id,
				navetAdmissionsInterviewId: interview._id,
			},
		},
	};
	const reserved = await ctx.runMutation(internal.admissions.internal.reserveCalendarEvent, {
		operation: job,
		eventId,
		ownerId: owner.userId,
	});
	if (!reserved) throw new StaleAdmissionJob();
	try {
		await googleCalendarClient(config, owner.email).upsertEvent("primary", eventId, event);
	} catch (error) {
		if (!(await current(ctx, job))) await queueLatePublishCleanup(ctx, claimed);
		throw error;
	}
	await requireCurrentPublish(ctx, claimed);

	const invite = job.rescheduled ? "move" : "invite";
	const notice = job.rescheduled ? "Intervju flyttet til" : "Intervju publisert";
	const emailKey = `admission:interview:${interview._id}:${interview.revision}:invite`;
	await deliverEmail(
		ctx,
		claimed,
		"interview_invite",
		emailKey,
		job.roomChangedOnly ? "room" : invite,
	);
	await requireCurrentPublish(ctx, claimed);
	const slack = admissionsSlack();
	const tags = (await Promise.all(contacts.map((person) => slack.lookupByEmail(person.email))))
		.filter((id): id is string => id !== null)
		.map((id) => `<@${id}>`)
		.join(", ");
	await sendNotice(
		ctx,
		claimed,
		`${job.roomChangedOnly ? "Nytt intervjurom, samme tid" : notice} ${when(interview.startAt)} i ${interview.room} (${roomUrl(interview.room)}). Intervjuere: ${tags}`,
		`published:${interview._id}:${interview.revision}`,
	);
	return { eventId, ownerId: owner.userId };
}

async function sendDecision(ctx: ActionCtx, claimed: DeliveryContext) {
	const { application, applicant } = claimed;
	if (!application || !applicant) throw new Error("Fant ikke søknaden eller søkeren.");
	if (application.decision !== "accepted" && application.decision !== "rejected")
		throw new Error("Søknaden har ikke et endelig svar.");
	const offer = application.decision === "accepted";
	if (offer && application.offerDeadline !== undefined && application.offerDeadline <= Date.now())
		return;
	const kind = offer ? "offer" : "rejection";
	const key = `admission:decision:${application._id}:${application.decisionRevision}:${kind}`;
	if (await holdChangedRecipient(ctx, claimed.job, key)) throw new StaleAdmissionJob();
	await deliverEmail(ctx, claimed, kind, key, "decision");
}

async function remind(ctx: ActionCtx, claimed: DeliveryContext, days: 1 | 3) {
	const { application, interview, applicant } = claimed;
	if (!application || !interview || !applicant || interview.status !== "scheduled")
		throw new Error("Intervjuet finnes ikke lenger eller er avlyst.");
	const kind = days === 3 ? "reminder_3d" : "reminder_1d";
	const key = `admission:interview:${interview._id}:${interview.revision}:reminder-${days}d`;
	const email = deliverEmail(ctx, claimed, kind, key, "reminder");
	if (days === 3) {
		await email;
		return;
	}
	const results = await Promise.allSettled([
		email,
		sendNotice(
			ctx,
			claimed,
			`Påminnelse: intervjuet er ${when(interview.startAt)} i ${interview.room} (${roomUrl(interview.room)}).`,
			`reminder-1d:${interview._id}:${interview.revision}`,
		),
	]);
	for (const result of results) if (result.status === "rejected") throw result.reason;
}

async function cancelCalendarEvent(ctx: ActionCtx, claimed: DeliveryContext) {
	const { interview, interviewers, calendarOwner, job } = claimed;
	if (!interview) return;
	const owner =
		calendarOwner ?? interviewers.find((person) => person.userId === interview.interviewerIds[0]);
	if (!owner) throw new Error("Fant ikke kalenderansvarlig for avlysningen.");
	if (!(await current(ctx, job))) throw new StaleAdmissionJob();
	const config = googleConfig();
	const client = googleCalendarClient(config, owner.email);
	const eventId =
		interview.calendarEventId ?? (await calendarEventId(`navet-admissions:${interview._id}`));
	const event = await client.getEvent("primary", eventId);
	if (!event) return;
	if (
		event.extendedProperties?.shared?.navetAdmissionsPeriodId !== interview.periodId ||
		event.extendedProperties?.shared?.navetAdmissionsInterviewId !== interview._id
	)
		throw new Error("Kalenderhendelsen mangler opptakets eierskapsmetadata; den ble ikke slettet.");
	if (!(await current(ctx, job))) throw new StaleAdmissionJob();
	await client.cancelEvent("primary", eventId, job.silent ? "none" : "all");
}

async function cancelInterview(ctx: ActionCtx, claimed: DeliveryContext) {
	const { interview, applicant, application } = claimed;
	if (!interview) return;
	await cancelCalendarEvent(ctx, claimed);
	await sendNotice(
		ctx,
		claimed,
		`Et intervju i ${claimed.period.title} er avlyst. Kalenderinvitasjonen er oppdatert.`,
		`cancelled:${interview._id}:${interview.revision}`,
	);
	if (!claimed.job.notifyApplicant || interview.startAt <= Date.now() || !applicant || !application)
		return;
	const key = `admission:interview:${interview._id}:${interview.revision}:cancelled`;
	if (await holdChangedRecipient(ctx, claimed.job, key)) return;
	await deliverEmail(ctx, claimed, "cancelled", key, "cancel");
}

async function sendNotice(
	ctx: ActionCtx,
	claimed: DeliveryContext,
	message: string,
	key = claimed.job.idempotencyKey,
) {
	if (!(await current(ctx, claimed.job))) throw new StaleAdmissionJob();
	const slack = admissionsSlack();
	const channel = await admissionsChannel(ctx, slack, claimed.period, claimed.selectedInterviewers);
	await postSlackNotice(
		slack,
		channel,
		key,
		claimed.interview?._creationTime ?? claimed.period._creationTime,
		message,
	);
}

async function runJob(ctx: ActionCtx, claimed: DeliveryContext) {
	switch (claimed.job.kind) {
		case "publish":
			return publish(ctx, claimed);
		case "send_decision":
			return sendDecision(ctx, claimed);
		case "remind_3d":
			return remind(ctx, claimed, 3);
		case "remind_1d":
			return remind(ctx, claimed, 1);
		case "cancel_interview":
			return cancelInterview(ctx, claimed);
		case "offer_declined":
			await sendNotice(
				ctx,
				claimed,
				`En søker takket nei til tilbudet fra ${claimed.period.title}. Kandidaten er tilgjengelig for ny vurdering.`,
			);
			return;
		case "archive_channel":
			if (!(await current(ctx, claimed.job))) throw new StaleAdmissionJob();
			await archiveAdmissionsChannel(admissionsSlack(), claimed.period);
			return;
		case "delivery_failure":
			if (!claimed.delivery) throw new Error("Fant ikke den feilede e-postleveringen.");
			await sendNotice(
				ctx,
				claimed,
				`${EMAIL_DELIVERY_ERRORS[claimed.delivery.status] ?? "En e-post trenger oppfølging."} <${BIFROST_URL}/admissions|Følg opp i Bifrost>. Sjekk om søkeren har et kommende intervju eller en svarfrist.`,
			);
			return;
		case "sync_channel":
			if (!(await current(ctx, claimed.job))) throw new StaleAdmissionJob();
			await admissionsChannel(ctx, admissionsSlack(), claimed.period, claimed.selectedInterviewers);
			return;
	}
}

class StaleAdmissionJob extends Error {}

const context = (ctx: ActionCtx, operation: Operation) =>
	ctx.runQuery(internal.admissions.internal.deliveryContext, { operation });

export const execute = internalAction({
	args: { operation: operationValidator },
	handler: async (ctx, { operation }) => {
		const claimed = await context(ctx, operation);
		if (!claimed) return;
		try {
			const published = await runJob(ctx, claimed);
			await ctx.runMutation(internal.admissions.internal.completeDelivery, {
				operation,
				calendarEventId: published?.eventId,
				calendarOwnerId: published?.ownerId,
			});
		} catch (error) {
			if (!(error instanceof StaleAdmissionJob)) throw error;
		}
	},
});
export const preview = action({
	args: {
		applicationId: v.id("admissionApplications"),
		expectedRevision: v.number(),
		kind: literalUnion(["decision", "welcome", "invite", "room", "move", "reminder", "cancel"]),
		room: v.optional(v.string()),
		startAt: v.optional(v.number()),
		test: v.optional(v.boolean()),
	},
	handler: async (
		ctx,
		{ applicationId, expectedRevision, kind, room, startAt, test },
	): Promise<{ subject: string; recipient: string; html: string }> => {
		const input = await ctx.runQuery(internal.admissions.internal.previewContext, {
			applicationId,
			expectedRevision,
		});
		if (room !== undefined) validateRoom(room);
		if (startAt !== undefined && !Number.isSafeInteger(startAt))
			throw new ConvexError("Ugyldig intervjutid.");
		const interview = input.interview
			? {
					room: room?.trim() ?? input.interview.room,
					startAt: startAt ?? input.interview.startAt,
					endAt:
						(startAt ?? input.interview.startAt) +
						(input.interview.endAt - input.interview.startAt),
				}
			: null;
		const mail = await renderMessage({ ...input, kind, interview });
		if (test) {
			if (!input.adminEmail) throw new ConvexError("Kontoen mangler e-postadresse.");
			await trackedEmail.sendEmail(ctx, {
				from: `Navet <${INFO_EMAIL}>`,
				to: input.adminEmail,
				...mail,
				subject: `[TEST] ${mail.subject}`,
			});
		}
		return { subject: mail.subject, html: mail.html, recipient: input.recipient };
	},
});
