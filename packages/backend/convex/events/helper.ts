import { type OrganizerRole, POINT_LIMIT } from "@workspace/shared/constants";
import { type EventSemester, getEventSemesterRange } from "@workspace/shared/time";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { hasUserRole, internalRoles } from "../auth/accessRights";
import { purge } from "../deletions/database";
import type { MutationCtx, QueryCtx } from "../functions";
import { findContactEmail } from "../iam/accounts";
import { hasTooManyPoints } from "../points/queries";
import { resolveEventSemester } from "../semesterPlanning/semesters/helper";
import { buildInitialSlug, findEventBySlug } from "./slugs";

export function getLeadingRole(roles: readonly OrganizerRole[]): OrganizerRole | null {
	return roles.includes("hovedansvarlig") ? "hovedansvarlig" : (roles[0] ?? null);
}

export async function findOrganizerRole(
	ctx: QueryCtx,
	eventId: Id<"events">,
	userId: Id<"users">,
): Promise<OrganizerRole | null> {
	const assignments = await ctx.db
		.query("eventOrganizers")
		.withIndex("by_eventId_and_userId", (q) => q.eq("eventId", eventId).eq("userId", userId))
		.collect();
	return getLeadingRole(assignments.map(({ role }) => role));
}

export async function findRecipientEmail(ctx: QueryCtx, eventId: Id<"events">, user: Doc<"users">) {
	return (await findOrganizerRole(ctx, eventId, user._id))
		? await findContactEmail(ctx, user._id, user.email)
		: user.email;
}

export async function findLeadOrganizer(ctx: QueryCtx, eventId: Id<"events">) {
	const organizers = await ctx.db
		.query("eventOrganizers")
		.withIndex("by_eventId", (index) => index.eq("eventId", eventId))
		.take(20);
	const lead = organizers.find(({ role }) => role === "hovedansvarlig");
	const user = lead && (await ctx.db.get(lead.userId));
	return user && !user.deleted ? user : null;
}

export function createOrganizerRoleLoader(ctx: QueryCtx, userId: Id<"users">) {
	const roles = new Map<Id<"events">, Promise<OrganizerRole | null>>();
	return (eventId: Id<"events">) => {
		const cached = roles.get(eventId) ?? findOrganizerRole(ctx, eventId, userId);
		roles.set(eventId, cached);
		return cached;
	};
}

export function pickPublicEventFields(event: Doc<"events">) {
	const {
		_id,
		_creationTime,
		title,
		teaser,
		description,
		eventStart,
		registrationOpens,
		participationLimit,
		location,
		foodItem,
		language,
		ageRestriction,
		externalEvent,
		externalUrl,
		hostingCompany,
		published,
		slug,
	} = event;
	return {
		_id,
		_creationTime,
		title,
		teaser,
		description,
		eventStart,
		registrationOpens,
		participationLimit,
		location,
		foodItem,
		language,
		ageRestriction,
		externalEvent,
		externalUrl,
		hostingCompany,
		published,
		slug,
	};
}

export async function getEventByIdentifier(
	ctx: QueryCtx,
	identifier: string,
): Promise<Doc<"events">> {
	let event: Doc<"events"> | null = null;

	try {
		event = await ctx.db.get(identifier as Id<"events">);
	} catch {}

	event ??= await findEventBySlug(ctx, identifier);

	if (!event) {
		throw new ConvexError("Arrangementet ble ikke funnet.");
	}

	return event;
}

export function validateRegistrationTime(event: Doc<"events">) {
	const now = Date.now();
	if (now < event.registrationOpens) {
		throw new ConvexError(`Påmelding til arrangementet "${event.title}" har ikke åpnet ennå.`);
	}
	if (now >= event.eventStart) {
		throw new ConvexError(`Påmelding til arrangementet "${event.title}" er stengt.`);
	}
}

export async function assertCanRegister(ctx: MutationCtx, user: Doc<"users">) {
	if (user.locked) {
		throw new ConvexError("Kontoen din er låst fra å melde seg på arrangementer.");
	}

	const student = await ctx.db
		.query("students")
		.withIndex("by_userId", (q) => q.eq("userId", user._id))
		.first();

	if (student && (await hasTooManyPoints(ctx, student._id))) {
		throw new ConvexError(
			`Du har ${POINT_LIMIT} eller flere prikker og kan ikke melde deg på arrangementer.`,
		);
	}
}

export function hasStarted(event: Pick<Doc<"events">, "eventStart">) {
	return Date.now() >= event.eventStart;
}

export function assertRegistrationEnabled(event: Doc<"events">) {
	if (!event.published) {
		throw new ConvexError("Arrangementet er ikke publisert, så du kan ikke melde deg på.");
	}
	if (event.externalEvent) {
		throw new ConvexError(
			"Påmeldingen til dette arrangementet skjer utenfor Navet, så du kan ikke melde deg på her.",
		);
	}
}

export async function isEventOrganizerOrAdmin(
	ctx: QueryCtx | MutationCtx,
	eventId: Id<"events">,
	userId: Id<"users">,
): Promise<boolean> {
	if (await hasUserRole(ctx, userId, internalRoles)) {
		return true;
	}

	const organizer = await ctx.db
		.query("eventOrganizers")
		.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
		.filter((q) => q.eq(q.field("userId"), userId))
		.first();

	return organizer !== null;
}

export type NewEvent = Omit<
	Doc<"events">,
	"_id" | "_creationTime" | "slug" | "formId" | "semesterId"
> & { semesterId?: Id<"semesters"> };

export async function insertEventWithOrganizers(
	ctx: MutationCtx,
	event: NewEvent,
	organizers: { userId: Id<"users">; role: OrganizerRole }[],
): Promise<Id<"events">> {
	const eventId = await ctx.db.insert("events", {
		...event,
		semesterId: event.semesterId ?? (await resolveEventSemester(ctx, event.eventStart)),
		feedbackEnabled: event.feedbackEnabled ?? true,
		remindersEnabled: event.remindersEnabled ?? true,
	});
	await ctx.db.patch(eventId, { slug: await buildInitialSlug(ctx, eventId, event) });

	await Promise.all(
		organizers.map(({ userId, role }) =>
			ctx.db.insert("eventOrganizers", { eventId, userId, role }),
		),
	);

	return eventId;
}

export async function loadSemesterEvents(ctx: QueryCtx, semester: EventSemester, year: number) {
	const { start, end } = getEventSemesterRange(semester, year);

	return await ctx.db
		.query("events")
		.withIndex("by_eventStart", (q) => q.gte("eventStart", start).lt("eventStart", end))
		.order("asc")
		.collect();
}

export async function countRegistrationsWithStatus(
	ctx: QueryCtx,
	eventId: Doc<"events">["_id"],
	status: Doc<"registrations">["status"],
) {
	const registrationsWithStatus = await ctx.db
		.query("registrations")
		.withIndex("by_eventIdStatusAndRegistrationTime", (q) =>
			q.eq("eventId", eventId).eq("status", status),
		)
		.collect();

	return registrationsWithStatus.length;
}

export async function setEventOrganizers(
	ctx: MutationCtx,
	eventId: Id<"events">,
	organizers: readonly { userId: Id<"users">; role: OrganizerRole }[],
): Promise<void> {
	const existing = await ctx.db
		.query("eventOrganizers")
		.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
		.collect();

	const removed = existing
		.filter((organizer) => !organizers.some(({ userId }) => userId === organizer.userId))
		.map((organizer) => purge(ctx, organizer._id));
	const added = organizers
		.filter(({ userId }) => !existing.some((organizer) => organizer.userId === userId))
		.map(({ userId, role }) => ctx.db.insert("eventOrganizers", { eventId, userId, role }));
	const changed = organizers.flatMap(({ userId, role }) => {
		const current = existing.find((organizer) => organizer.userId === userId);
		return current && current.role !== role ? [ctx.db.patch(current._id, { role })] : [];
	});

	await Promise.all([...removed, ...added, ...changed]);
}
