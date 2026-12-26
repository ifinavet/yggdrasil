import { EVENT_TEXT_PLACEHOLDER } from "@workspace/shared/events/checklist";
import { MAX_HELPERS } from "@workspace/shared/semester/limits";
import { proposeTeams } from "@workspace/shared/semester/team";
import { formatOsloDate, osloDateTimeToEpoch, osloToday } from "@workspace/shared/time";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { internalRoles, userHasRole } from "../auth/accessRights";
import { sponsorStatus } from "../companies/sponsorship";
import { type Deletion, requireDeletedRow } from "../deletions/rules";
import { type DeletionReceipt, softDelete } from "../deletions/softDelete";
import { insertEventWithOrganizers, setEventOrganizers } from "../events/helper";
import { patchEventTrackingChanges } from "../events/history";
import { syncFeedbackCampaign } from "../feedback/delivery/campaigns";
import type { MutationCtx } from "../functions";
import { cancelInvoice, exemptInvoice, invoiceFor, scheduleInvoice } from "../invoicing/schedule";
import { findProduct } from "../products/helpers";
import { toProductSnapshot } from "../products/sales";
import {
	type Actor,
	logApplicationActivity,
	reinstateConfirmation,
	requireAssignableDate,
} from "./applicationLifecycle";
import {
	applicationTeam,
	findCompanyProfile,
	listApplicationsInSemester,
	listEventOrganizers,
	organizersForTeam,
	requireValidHelpers,
	teamOfOrganizers,
} from "./applications/helper";
import { eventDate, findApplicationForEvent } from "./planEvents/helper";
import { isActiveApplicationStatus, isUnsettledApplicationStatus } from "./rules";
import { eventsInSemesterRange, requireSemester } from "./semesters/helper";

// Helpers for the events semester planning makes. They register no Convex functions.

const PLACEHOLDER = EVENT_TEXT_PLACEHOLDER;

/** The invoice for an application's presentation, sent after the event. */
const invoiceSource = (application: Doc<"companyApplications">) => ({
	kind: "companyApplication" as const,
	applicationId: application._id,
});

export async function syncEventInvoice(
	ctx: MutationCtx,
	application: Doc<"companyApplications">,
	hostingCompany: Id<"companies">,
	eventStart: number,
	options?: { newEvent: true },
): Promise<void> {
	const source = invoiceSource(application);
	const status = sponsorStatus(await ctx.db.get(hostingCompany), eventStart);
	if (status === "exempt") {
		await exemptInvoice(ctx, source, eventStart, options);
		return;
	}
	if (options?.newEvent) {
		await scheduleInvoice(ctx, source, eventStart);
		return;
	}
	await scheduleInvoice(ctx, source, eventStart, {
		keepCancelled: status === "reconcile" ? "all" : "manual",
	});
}

/** Well above how many members Navet has; keeps the reads bounded. */
const READ_LIMIT = 500;

/**
 * Fills in the Navet team for applications that have no event yet, with {@link proposeTeams}:
 * internal members are picked by how many events they organize in the semester's dates. Someone
 * already chosen is kept.
 *
 * @param {MutationCtx} ctx - The Convex mutation context.
 * @param {Doc<"semesters">} semester - The semester.
 * @param {Doc<"companyApplications">[]} applications - The applications to fill in.
 *
 * @returns {Promise<Doc<"companyApplications">[]>} - The applications, with their teams.
 */
export async function proposeNavetTeams(
	ctx: MutationCtx,
	semester: Doc<"semesters">,
	applications: Doc<"companyApplications">[],
): Promise<Doc<"companyApplications">[]> {
	const rights = await Promise.all(
		internalRoles.map((role) =>
			ctx.db
				.query("accessRights")
				.withIndex("by_role", (q) => q.eq("role", role))
				.take(READ_LIMIT),
		),
	);

	const load = new Map<Id<"users">, number>();
	for (const event of await eventsInSemesterRange(ctx, semester)) {
		const organizers = await ctx.db
			.query("eventOrganizers")
			.withIndex("by_eventId", (q) => q.eq("eventId", event._id))
			.take(READ_LIMIT);
		for (const { userId } of organizers) load.set(userId, (load.get(userId) ?? 0) + 1);
	}

	const needTeam = applications.filter((application) => !application.eventId);
	const teams = proposeTeams(
		needTeam.map(({ _id, responsibleUserId, orgResponsibleUserId, helperUserIds }) => ({
			id: _id,
			responsibleUserId,
			orgResponsibleUserId,
			helperUserIds,
		})),
		// Someone with several internal roles is one candidate.
		[...new Set(rights.flat().map((right) => right.userId))],
		load,
	);
	await Promise.all(teams.map(({ id, ...team }) => ctx.db.patch(id, team)));

	const byId = new Map(teams.map(({ id, ...team }) => [id, team]));
	return applications.map((application) => ({ ...application, ...byId.get(application._id) }));
}

/**
 * Makes sure a confirmed application has an unpublished draft event on its date, hosted by the
 * company profile with the same org.nr. and run by its kontaktperson and medhjelpere. Safe to run
 * again: an existing event is moved to the application's date if needed.
 *
 * @param {MutationCtx} ctx - The Convex mutation context.
 * @param {Doc<"companyApplications">} application - The application as read in this transaction.
 * @param {Actor} actor - Who creates the event, for the history.
 *
 * @throws - A Norwegian error if the application is not confirmed, the semester has no default
 * start time, the company has no profile, or a medhjelper is not valid.
 * @returns {Promise<Id<"events">>} - The event.
 */
export async function ensureDraftEvent(
	ctx: MutationCtx,
	application: Doc<"companyApplications">,
	actor: Actor,
): Promise<Id<"events">> {
	const { assignedDate } = application;
	if (application.status !== "confirmed" || !assignedDate) {
		throw new ConvexError("Bare bekreftede søknader kan få et arrangement.");
	}
	const { defaultEventStartTime } = await requireSemester(ctx, application.semesterId);
	if (!defaultEventStartTime) {
		throw new ConvexError("Sett starttid for arrangementer i innstillingene først.");
	}
	const eventStart = osloDateTimeToEpoch(assignedDate, defaultEventStartTime);

	const existing = application.eventId ? await ctx.db.get(application.eventId) : null;
	if (existing) {
		if (osloToday(existing.eventStart) !== assignedDate) {
			await moveApplicationWithEvent(ctx, application, existing, assignedDate, actor);
		}
		return existing._id;
	}

	const company = await findCompanyProfile(ctx, application);
	if (!company) {
		throw new ConvexError(
			"Fant ingen bedriftsprofil med samme organisasjonsnummer. Opprett bedriften først.",
		);
	}
	const helperUserIds = application.helperUserIds ?? [];
	await requireValidHelpers(ctx, helperUserIds);

	const product = await findProduct(ctx, application);
	const eventId = await insertEventWithOrganizers(
		ctx,
		{
			...(product ? { product: toProductSnapshot(product) } : {}),
			title: EVENT_TEXT_PLACEHOLDER,
			teaser: PLACEHOLDER,
			description: PLACEHOLDER,
			// Replaced with the real opening time before the event is published.
			eventStart,
			registrationOpens: eventStart,
			participationLimit: application.maxStudents,
			location: PLACEHOLDER,
			language: "Norsk",
			ageRestriction: PLACEHOLDER,
			externalEvent: false,
			hostingCompany: company._id,
			published: false,
		},
		[
			...(application.responsibleUserId
				? [{ userId: application.responsibleUserId, role: "hovedansvarlig" as const }]
				: []),
			...(application.orgResponsibleUserId
				? [{ userId: application.orgResponsibleUserId, role: "organsvarlig" as const }]
				: []),
			...helperUserIds.map((userId) => ({ userId, role: "medhjelper" as const })),
		],
	);

	await ctx.db.patch(application._id, { eventId });
	await syncEventInvoice(ctx, application, company._id, eventStart, { newEvent: true });
	await logApplicationActivity(ctx, application._id, "event_linked", actor);
	return eventId;
}

/**
 * Frees an application from its event when the application gives up its date. An event that has
 * never been published is deleted with its organizers. One that has been published stays behind,
 * unpublished and no longer tied to the application.
 *
 * @param {MutationCtx} ctx - The Convex mutation context.
 * @param {Doc<"companyApplications">} application - The application.
 *
 * @throws - A Norwegian error if the event is published or has registrations.
 * @returns {Promise<DeletionReceipt | null>} - How to undo it, or null if no event was deleted.
 */
export async function detachEvent(
	ctx: MutationCtx,
	application: Doc<"companyApplications">,
	actorUserId: Id<"users">,
): Promise<DeletionReceipt | null> {
	const event = application.eventId ? await ctx.db.get(application.eventId) : null;
	if (!event) return null;

	const registration = await ctx.db
		.query("registrations")
		.withIndex("by_eventId", (q) => q.eq("eventId", event._id))
		.first();
	if (event.published || registration) {
		throw new ConvexError(
			`Arrangementet «${event.title}» er publisert eller har påmeldte. Avpubliser arrangementet og fjern påmeldingene først.`,
		);
	}

	// Only a published event gets feedback, so a campaign means it has been published.
	const campaign = await ctx.db
		.query("feedbackCampaigns")
		.withIndex("by_eventId", (q) => q.eq("eventId", event._id))
		.first();
	const invoice = await invoiceFor(ctx, invoiceSource(application));
	await cancelInvoice(ctx, invoiceSource(application));
	if (campaign) return null;

	const semester = await ctx.db.get(application.semesterId);
	return await softDelete(ctx, {
		kind: "draftEvent",
		actor: actorUserId,
		rows: { events: [event], eventOrganizers: await listEventOrganizers(ctx, event._id) },
		detachedApplication: {
			id: application._id,
			hadPendingInvoice: invoice?.status === "pending",
			planFinalizedAt: semester?.planFinalizedAt,
			planFinalizedBy: semester?.planFinalizedBy,
		},
	});
}

async function requireDetachedApplication(ctx: MutationCtx, deletion: Deletion) {
	const detached = deletion.detachedApplication;
	const application = detached && (await ctx.db.get(detached.id));
	const untouched =
		application &&
		!application.eventId &&
		(application.status === "withdrawn" ||
			(application.status === "applied" && !application.assignedDate));
	if (!untouched) {
		throw new ConvexError(
			"Søknaden er endret i mellomtiden, så arrangementet kan ikke gjenopprettes.",
		);
	}
	return { ...detached, application };
}

export async function requireDraftEventRelinkable(
	ctx: MutationCtx,
	deletion: Deletion,
): Promise<void> {
	const { application } = await requireDetachedApplication(ctx, deletion);
	const event = await requireDeletedRow(ctx, deletion, "events");
	if (!(await ctx.db.get(event.hostingCompany))) {
		throw new ConvexError("Bedriften til arrangementet er slettet. Gjenopprett den først.");
	}
	await requireAssignableDate(ctx, application, eventDate(event));
}

export async function relinkDraftEvent(ctx: MutationCtx, deletion: Deletion): Promise<void> {
	const { application, hadPendingInvoice, planFinalizedAt, planFinalizedBy } =
		await requireDetachedApplication(ctx, deletion);
	const event = await requireDeletedRow(ctx, deletion, "events");
	await reinstateConfirmation(
		ctx,
		application,
		{ type: "internal", userId: deletion.actor },
		{ assignedDate: eventDate(event), eventId: event._id },
	);
	if (hadPendingInvoice) {
		await syncEventInvoice(ctx, application, event.hostingCompany, event.eventStart, {
			newEvent: true,
		});
	}
	if (planFinalizedAt === undefined) return;
	const applications = await listApplicationsInSemester(ctx, application.semesterId);
	if (!applications.some(({ status }) => isUnsettledApplicationStatus(status))) {
		await ctx.db.patch(application.semesterId, { planFinalizedAt, planFinalizedBy });
	}
}

/**
 * Records that an application's event is on a new day: the application gets the date, the invoice
 * follows the event, and the history says so. Shared by moving from the plan and from the event
 * editor.
 */
async function recordNewEventDate(
	ctx: MutationCtx,
	application: Doc<"companyApplications">,
	event: Doc<"events">,
	eventStart: number,
	actor: Actor,
): Promise<void> {
	const date = osloToday(eventStart);
	await ctx.db.patch(application._id, { assignedDate: date });
	await syncEventInvoice(ctx, application, event.hostingCompany, eventStart);
	await logApplicationActivity(ctx, application._id, "date_assigned", actor, { date });
}

/**
 * Gives an application with an event a new date by moving the event with it, to the same Oslo
 * time on the new day, as the event editor would. The application stays confirmed: the plan and
 * the event are one booking, so it needs no new offer.
 *
 * @param {MutationCtx} ctx - The Convex mutation context.
 * @param {Doc<"companyApplications">} application - The application, with its date already checked.
 * @param {Doc<"events">} event - The application's event.
 * @param {string} date - The new day, as YYYY-MM-DD.
 * @param {Actor} actor - Who moves it, for the history.
 *
 * @returns {Promise<void>} - Resolves when both are on the new day.
 */
export async function moveApplicationWithEvent(
	ctx: MutationCtx,
	application: Doc<"companyApplications">,
	event: Doc<"events">,
	date: string,
	actor: Actor,
): Promise<void> {
	const eventStart = osloDateTimeToEpoch(date, formatOsloDate(event.eventStart, "HH:mm"));
	await patchEventTrackingChanges(
		ctx,
		event,
		{
			eventStart,
			registrationOpens: Math.min(event.registrationOpens, eventStart),
		},
		actor.type === "internal" ? actor.userId : undefined,
	);
	await syncFeedbackCampaign(ctx, event._id);
	await recordNewEventDate(ctx, application, event, eventStart, actor);
}

/**
 * Sets who from Navet runs an application's event. Before the event exists the application holds
 * the team; after, the event's organizers are changed too, so the plan and the event editor show
 * the same people.
 *
 * @param {MutationCtx} ctx - The Convex mutation context.
 * @param {Doc<"companyApplications">} application - The application.
 * @param {{ responsibleUserId?: Id<"users"> | null, helperUserIds?: Id<"users">[] }} changes - The
 * kontaktperson (null clears it) and the medhjelpere; a field left out is kept.
 *
 * @throws - A Norwegian error if someone is not an internal member, or is picked twice.
 * @returns {Promise<void>} - Resolves when the team is saved.
 */
export async function setApplicationTeam(
	ctx: MutationCtx,
	application: Doc<"companyApplications">,
	changes: {
		responsibleUserId?: Id<"users"> | null;
		orgResponsibleUserId?: Id<"users"> | null;
		helperUserIds?: Id<"users">[];
	},
): Promise<void> {
	const event = application.eventId ? await ctx.db.get(application.eventId) : null;
	const current = await applicationTeam(ctx, application);
	const responsibleUserId =
		changes.responsibleUserId === undefined
			? current.responsibleUserId
			: (changes.responsibleUserId ?? undefined);
	const orgResponsibleUserId =
		changes.orgResponsibleUserId === undefined
			? current.orgResponsibleUserId
			: (changes.orgResponsibleUserId ?? undefined);
	const next = {
		...(responsibleUserId ? { responsibleUserId } : {}),
		...(orgResponsibleUserId ? { orgResponsibleUserId } : {}),
		helperUserIds: changes.helperUserIds ?? current.helperUserIds,
	};

	if (responsibleUserId && !(await userHasRole(ctx, responsibleUserId, internalRoles))) {
		throw new ConvexError("Kontaktpersonen fra Navet må være et internt medlem.");
	}
	if (orgResponsibleUserId && !(await userHasRole(ctx, orgResponsibleUserId, internalRoles))) {
		throw new ConvexError("Org-ansvarlig må være et internt medlem.");
	}
	if (
		next.responsibleUserId &&
		(next.responsibleUserId === next.orgResponsibleUserId ||
			next.helperUserIds.includes(next.responsibleUserId))
	) {
		throw new ConvexError("Samme person kan ikke ha flere roller i teamet.");
	}
	if (next.orgResponsibleUserId && next.helperUserIds.includes(next.orgResponsibleUserId)) {
		throw new ConvexError("Samme person kan ikke ha flere roller i teamet.");
	}
	if (changes.helperUserIds !== undefined) {
		await requireValidHelpers(
			ctx,
			changes.helperUserIds,
			Math.max(MAX_HELPERS, current.helperUserIds.length),
		);
	}

	if (event) {
		const organizers = await listEventOrganizers(ctx, event._id);
		await setEventOrganizers(ctx, event._id, organizersForTeam(organizers, current, next));
	}
	await ctx.db.patch(application._id, {
		responsibleUserId: next.responsibleUserId,
		orgResponsibleUserId: next.orgResponsibleUserId,
		helperUserIds: next.helperUserIds.length ? next.helperUserIds : undefined,
	});
}

/**
 * Brings the application an event was made from in line with the event after the event editor
 * saved it: the day the event starts, with the invoice, its organizers and its product.
 * Nothing happens for an event without a live application.
 *
 * @param {MutationCtx} ctx - The Convex mutation context.
 * @param {Actor} actor - Who saved it, for the history.
 *
 * @throws - A Norwegian error if the event was moved to a day the application cannot have.
 * @returns {Promise<void>} - Resolves when the application matches the event.
 */
export async function syncApplicationWithEvent(
	ctx: MutationCtx,
	previous: Doc<"events">,
	actor: Actor,
): Promise<void> {
	const eventId = previous._id;
	const application = await findApplicationForEvent(ctx, eventId);
	const event = await ctx.db.get(eventId);
	if (!application || !event || !isActiveApplicationStatus(application.status)) return;

	const date = osloToday(event.eventStart);
	if (date !== application.assignedDate) {
		try {
			await requireAssignableDate(ctx, application, date);
		} catch (error) {
			if (!(error instanceof ConvexError)) throw error;
			throw new ConvexError(
				`Arrangementet hører til søknaden fra ${application.registry.name} i semesterplanen, og datoen må passe der. ${error.data}`,
			);
		}
		await recordNewEventDate(ctx, application, event, event.eventStart, actor);
	} else if (
		previous.hostingCompany !== event.hostingCompany ||
		previous.eventStart !== event.eventStart
	) {
		await syncEventInvoice(ctx, application, event.hostingCompany, event.eventStart);
	}

	const team = teamOfOrganizers(
		await listEventOrganizers(ctx, eventId),
		application.responsibleUserId,
	);
	await ctx.db.patch(application._id, {
		productId: event.product?.productId ?? application.productId,
		responsibleUserId: team.responsibleUserId,
		orgResponsibleUserId: team.orgResponsibleUserId,
		helperUserIds: team.helperUserIds.length ? team.helperUserIds : undefined,
	});
}
