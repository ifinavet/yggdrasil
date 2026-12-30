import { EVENT_TEXT_PLACEHOLDER } from "@workspace/shared/events/checklist";
import { isActiveStatus } from "@workspace/shared/semester/labels";
import { MAX_HELPERS } from "@workspace/shared/semester/limits";
import { proposeTeams } from "@workspace/shared/semester/team";
import {
	convertOsloDateTime,
	DATE_PATTERNS,
	formatOsloDate,
	getOsloDay,
} from "@workspace/shared/time";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { hasUserRole, internalRoles } from "../auth/accessRights";
import { claimBilling } from "../companies/billingAddresses";
import { upsertContact } from "../companies/contacts";
import { registerCompany } from "../companies/newCompany";
import { getSponsorStatus } from "../companies/sponsorship";
import { type Deletion, requireDeletedRow } from "../deletions/rules";
import { type DeletionReceipt, softDelete } from "../deletions/softDelete";
import { requireFoodItem } from "../events/food";
import {
	insertEventWithOrganizers,
	scheduleRegistrationPhase,
	setEventOrganizers,
} from "../events/helper";
import { patchEventTrackingChanges } from "../events/history";
import { syncFeedbackCampaign } from "../feedback/delivery/campaigns";
import type { MutationCtx } from "../functions";
import { cancelInvoice, exemptInvoice, findInvoice, scheduleInvoice } from "../invoicing/schedule";
import { findProduct } from "../products/helpers";
import { toProductSnapshot } from "../products/sales";
import {
	type Actor,
	logApplicationActivity,
	reinstateConfirmation,
	requireAssignableDate,
} from "./applicationLifecycle";
import {
	buildOrganizerTeam,
	buildTeamOrganizers,
	findCompanyProfile,
	listApplicationsInSemester,
	listEventOrganizers,
	loadApplicationTeam,
	requireValidHelpers,
} from "./applications/helper";
import { findApplicationForEvent, getEventDate } from "./planEvents/helper";
import { isUnsettledApplicationStatus } from "./rules";
import { listSemesterEvents, requireSemester } from "./semesters/helper";

const PLACEHOLDER = EVENT_TEXT_PLACEHOLDER;

const buildInvoiceSource = (application: Doc<"companyApplications">) => ({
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
	const source = buildInvoiceSource(application);
	const status = getSponsorStatus(await ctx.db.get(hostingCompany), eventStart);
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

const READ_LIMIT = 500;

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
	for (const event of await listSemesterEvents(ctx, semester._id)) {
		const organizers = await ctx.db
			.query("eventOrganizers")
			.withIndex("by_eventId", (q) => q.eq("eventId", event._id))
			.take(READ_LIMIT);
		for (const { userId } of organizers) load.set(userId, (load.get(userId) ?? 0) + 1);
	}

	const unlinkedApplications = applications.filter((application) => !application.eventId);
	const teams = proposeTeams(
		unlinkedApplications.map(({ _id, responsibleUserId, orgResponsibleUserId, helperUserIds }) => ({
			id: _id,
			responsibleUserId,
			orgResponsibleUserId,
			helperUserIds,
		})),
		[...new Set(rights.flat().map((right) => right.userId))],
		load,
	);
	await Promise.all(teams.map(({ id, ...team }) => ctx.db.patch(id, team)));

	const teamById = new Map(teams.map(({ id, ...team }) => [id, team]));
	return applications.map((application) => ({ ...application, ...teamById.get(application._id) }));
}

async function ensureHostingCompany(
	ctx: MutationCtx,
	application: Doc<"companyApplications">,
): Promise<Id<"companies">> {
	const company = await findCompanyProfile(ctx, application);
	if (company) return company._id;
	const { newCompany, orgNumber, registry } = application;
	if (!newCompany) {
		throw new ConvexError(
			"Fant ingen bedriftsprofil med samme organisasjonsnummer. Opprett bedriften først.",
		);
	}
	return await registerCompany(ctx, { ...newCompany, orgNumber, registryName: registry.name });
}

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
	const eventStart = convertOsloDateTime(assignedDate, defaultEventStartTime);

	const existing = application.eventId ? await ctx.db.get(application.eventId) : null;
	if (existing) {
		if (getOsloDay(existing.eventStart) !== assignedDate) {
			await moveApplicationWithEvent(ctx, application, existing, assignedDate, actor);
		}
		return existing._id;
	}

	const companyId = await ensureHostingCompany(ctx, application);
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
			eventStart,
			registrationOpens: eventStart,
			participationLimit: application.maxStudents,
			location: PLACEHOLDER,
			...(application.foodItem ? { foodItem: application.foodItem } : {}),
			language: "Norsk",
			ageRestriction: PLACEHOLDER,
			externalEvent: false,
			hostingCompany: companyId,
			semesterId: application.semesterId,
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

	await ctx.db.patch(application._id, {
		eventId,
		billing: await claimBilling(ctx, companyId, application.billing),
	});
	await upsertContact(ctx, companyId, application.contact);
	await syncEventInvoice(ctx, application, companyId, eventStart, { newEvent: true });
	await logApplicationActivity(ctx, application._id, "event_linked", actor);
	return eventId;
}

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

	const campaign = await ctx.db
		.query("feedbackCampaigns")
		.withIndex("by_eventId", (q) => q.eq("eventId", event._id))
		.first();
	const invoice = await findInvoice(ctx, buildInvoiceSource(application));
	await cancelInvoice(ctx, buildInvoiceSource(application));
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

export async function requireRelinkableEvent(ctx: MutationCtx, deletion: Deletion): Promise<void> {
	const { application } = await requireDetachedApplication(ctx, deletion);
	const event = await requireDeletedRow(ctx, deletion, "events");
	if (!(await ctx.db.get(event.hostingCompany))) {
		throw new ConvexError("Bedriften til arrangementet er slettet. Gjenopprett den først.");
	}
	await requireAssignableDate(ctx, application, getEventDate(event));
}

export async function relinkDraftEvent(ctx: MutationCtx, deletion: Deletion): Promise<void> {
	const { application, hadPendingInvoice, planFinalizedAt, planFinalizedBy } =
		await requireDetachedApplication(ctx, deletion);
	const event = await requireDeletedRow(ctx, deletion, "events");
	await reinstateConfirmation(
		ctx,
		application,
		{ type: "internal", userId: deletion.actor },
		{ assignedDate: getEventDate(event), eventId: event._id },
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

async function recordNewEventDate(
	ctx: MutationCtx,
	application: Doc<"companyApplications">,
	event: Doc<"events">,
	eventStart: number,
	actor: Actor,
): Promise<void> {
	const date = getOsloDay(eventStart);
	await ctx.db.patch(application._id, { assignedDate: date });
	await syncEventInvoice(ctx, application, event.hostingCompany, eventStart);
	await logApplicationActivity(ctx, application._id, "date_assigned", actor, { date });
}

export async function moveApplicationWithEvent(
	ctx: MutationCtx,
	application: Doc<"companyApplications">,
	event: Doc<"events">,
	date: string,
	actor: Actor,
): Promise<void> {
	const eventStart = convertOsloDateTime(
		date,
		formatOsloDate(event.eventStart, DATE_PATTERNS.time),
	);
	await patchEventTrackingChanges(
		ctx,
		event,
		{
			eventStart,
			registrationOpens: Math.min(event.registrationOpens, eventStart),
		},
		actor.type === "internal" ? actor.userId : undefined,
	);
	await scheduleRegistrationPhase(ctx, event._id);
	await syncFeedbackCampaign(ctx, event._id);
	await recordNewEventDate(ctx, application, event, eventStart, actor);
}

function chooseMember(change: Id<"users"> | null | undefined, current: Id<"users"> | undefined) {
	return change === undefined ? current : (change ?? undefined);
}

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
	const current = await loadApplicationTeam(ctx, application);
	const responsibleUserId = chooseMember(changes.responsibleUserId, current.responsibleUserId);
	const orgResponsibleUserId = chooseMember(
		changes.orgResponsibleUserId,
		current.orgResponsibleUserId,
	);
	const next = {
		...(responsibleUserId ? { responsibleUserId } : {}),
		...(orgResponsibleUserId ? { orgResponsibleUserId } : {}),
		helperUserIds: changes.helperUserIds ?? current.helperUserIds,
	};

	if (responsibleUserId && !(await hasUserRole(ctx, responsibleUserId, internalRoles))) {
		throw new ConvexError("Kontaktpersonen fra Navet må være et internt medlem.");
	}
	if (orgResponsibleUserId && !(await hasUserRole(ctx, orgResponsibleUserId, internalRoles))) {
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
		await setEventOrganizers(ctx, event._id, buildTeamOrganizers(organizers, current, next));
	}
	await ctx.db.patch(application._id, {
		responsibleUserId: next.responsibleUserId,
		orgResponsibleUserId: next.orgResponsibleUserId,
		helperUserIds: next.helperUserIds.length ? next.helperUserIds : undefined,
	});
}

export async function setApplicationFood(
	ctx: MutationCtx,
	{ _id, eventId }: Doc<"companyApplications">,
	foodItem: Id<"foodItems">,
): Promise<void> {
	await requireFoodItem(ctx, foodItem);
	const event = eventId ? await ctx.db.get(eventId) : null;
	if (event) await ctx.db.patch(event._id, { foodItem });
	await ctx.db.patch(_id, { foodItem });
}

export async function syncApplicationWithEvent(
	ctx: MutationCtx,
	previous: Doc<"events">,
	actor: Actor,
): Promise<void> {
	const eventId = previous._id;
	const application = await findApplicationForEvent(ctx, eventId);
	const event = await ctx.db.get(eventId);
	if (!application || !event || !isActiveStatus(application.status)) return;

	const date = getOsloDay(event.eventStart);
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

	const team = buildOrganizerTeam(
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
