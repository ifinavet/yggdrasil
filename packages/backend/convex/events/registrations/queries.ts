import { ConvexError, v } from "convex/values";
import {
	adminRoles,
	hasCurrentUserRole,
	internalRoles,
	requireRole,
} from "../../auth/accessRights";
import {
	getCurrentUser as getCurrentUserOrNull,
	getCurrentUserOrThrow,
} from "../../auth/currentUser";
import { query } from "../../functions";
import { formatFullName } from "../../users/names";
import { isOnBoard } from "../../users/organization/heldPosition";
import { findCallerInternal } from "../../users/organization/helper";
import { findStudentByUser } from "../../users/students/helper";
import { getEventByIdentifier, isEventOrganizerOrAdmin } from "../helper";
import { attendanceStatusValidator, registrationStatusValidator } from "../schema";
import { OFFER_ANSWER_WINDOW_MS } from "../waitlist/offer";
import { getRegistrantStatistics } from "./statistics";

export const getByEventId = query({
	args: {
		eventIdentifier: v.string(),
	},
	handler: async (ctx, { eventIdentifier }) => {
		const currentUser = await getCurrentUserOrThrow(ctx);
		const event = await getEventByIdentifier(ctx, eventIdentifier);

		if (!(await isEventOrganizerOrAdmin(ctx, event._id, currentUser._id))) {
			throw new ConvexError("Bare arrangører eller administratorer kan se påmeldingslisten.");
		}

		const registrations = await ctx.db
			.query("registrations")
			.withIndex("by_eventIdAndRegistrationTime", (q) => q.eq("eventId", event._id))
			.collect();

		const canViewStudentProfiles = await hasCurrentUserRole(ctx, adminRoles);
		const registrationsWithUsers = await Promise.all(
			registrations.map(async (registration) => {
				const user = await ctx.db.get(registration.userId);
				const student = canViewStudentProfiles
					? await findStudentByUser(ctx, registration.userId)
					: null;
				return {
					...registration,
					studentId: student?._id,
					userName: user ? formatFullName(user) : "Ukjent bruker",
					userEmail: user ? user.email : "Ukjent e-post",
				};
			}),
		);

		const registeredPending = registrationsWithUsers.filter(
			(reg) => reg.status === "pending" || reg.status === "registered",
		);
		const waitlist = registrationsWithUsers.filter((reg) => reg.status === "waitlist");

		return {
			registered: registeredPending,
			waitlist: waitlist,
		};
	},
});

export const getByStudentId = query({
	args: { studentId: v.id("students") },
	returns: v.union(
		v.null(),
		v.array(
			v.object({
				eventId: v.id("events"),
				title: v.string(),
				eventStart: v.number(),
				status: registrationStatusValidator,
				attendanceStatus: v.optional(attendanceStatusValidator),
			}),
		),
	),
	handler: async (ctx, { studentId }) => {
		const viewer = await requireRole(ctx, adminRoles);
		const internal = await findCallerInternal(ctx, viewer._id);
		if (!internal || !isOnBoard(internal)) return null;

		const student = await ctx.db.get(studentId);
		if (!student) return null;

		const registrations = await ctx.db
			.query("registrations")
			.withIndex("by_userId", (q) => q.eq("userId", student.userId))
			.collect();
		const events = await Promise.all(
			registrations.map(async ({ eventId, status, attendanceStatus }) => {
				const event = await ctx.db.get(eventId);
				if (!event) return [];
				const { title, eventStart } = event;
				return [{ eventId, title, eventStart, status, attendanceStatus }];
			}),
		);
		return events.flat().sort((a, b) => b.eventStart - a.eventStart);
	},
});

export const getEventRegistrationSummary = query({
	args: {
		eventIdentifier: v.string(),
	},
	handler: async (ctx, { eventIdentifier }) => {
		const event = await getEventByIdentifier(ctx, eventIdentifier);

		if (!event.published && !(await hasCurrentUserRole(ctx, internalRoles))) {
			throw new ConvexError("Arrangementet ble ikke funnet.");
		}

		const registrations = await ctx.db
			.query("registrations")
			.withIndex("by_eventIdAndRegistrationTime", (q) => q.eq("eventId", event._id))
			.collect();

		const registeredOrPending = registrations.filter(
			(registration) => registration.status === "pending" || registration.status === "registered",
		);
		const waitlist = registrations.filter((registration) => registration.status === "waitlist");

		const currentUser = await getCurrentUserOrNull(ctx);
		const ownRegistration = currentUser
			? (registrations.find((registration) => registration.userId === currentUser._id) ?? null)
			: null;
		const ownWaitlistIndex = currentUser
			? waitlist.findIndex((registration) => registration.userId === currentUser._id)
			: -1;

		return {
			registeredCount: registeredOrPending.length,
			waitlistCount: waitlist.length,
			ownRegistration,
			ownWaitlistPosition: ownWaitlistIndex === -1 ? null : ownWaitlistIndex + 1,
		};
	},
});

export const getById = query({
	args: {
		id: v.string(),
	},
	handler: async (ctx, args) => {
		const user = await getCurrentUserOrThrow(ctx);

		const id = ctx.db.normalizeId("registrations", args.id);
		const registration = id ? await ctx.db.get(id) : null;
		if (!registration) {
			throw new ConvexError(`Registrering med ID ${args.id} ikke funnet.`);
		}

		const isOwner = registration.userId === user._id;
		const isOrganizer = await isEventOrganizerOrAdmin(ctx, registration.eventId, user._id);
		if (!isOwner && !isOrganizer) {
			throw new ConvexError("Unauthorized: Du har ikke tilgang til denne registreringen.");
		}

		return registration;
	},
});

export const getCurrentUser = query({
	handler: async (ctx) => {
		const user = await getCurrentUserOrThrow(ctx);

		const registrations = await ctx.db
			.query("registrations")
			.withIndex("by_userId", (q) => q.eq("userId", user._id))
			.collect();

		const registrationsWithEvents = await Promise.all(
			registrations.map(async (reg) => {
				const event = await ctx.db.get(reg.eventId);
				if (!event) {
					throw new ConvexError(
						`Arrangementet med ID ${reg.eventId} ble ikke funnet. Kan ikke hente registreringen.`,
					);
				}

				return {
					...reg,
					eventTitle: event.title,
					eventStart: event.eventStart,
				};
			}),
		);

		return registrationsWithEvents;
	},
});

export const getUserByRegistrationId = query({
	args: {
		id: v.id("registrations"),
	},
	handler: async (ctx, { id }) => {
		const currentUser = await getCurrentUserOrThrow(ctx);

		const registration = await ctx.db.get(id);
		if (!registration) return null;

		const isOrganizer = await isEventOrganizerOrAdmin(ctx, registration.eventId, currentUser._id);
		if (!isOrganizer) {
			throw new ConvexError("Unauthorized: Du har ikke tilgang til denne registreringen.");
		}

		const user = await ctx.db.get(registration.userId);
		if (!user) return null;

		return { firstName: user.firstName, lastName: user.lastName };
	},
});

export const getRegistrantsInfo = query({
	args: {
		eventIdentifier: v.string(),
	},
	handler: async (ctx, { eventIdentifier }) => {
		await requireRole(ctx, internalRoles);

		const event = await getEventByIdentifier(ctx, eventIdentifier);

		return getRegistrantStatistics(ctx, event._id);
	},
});

export const listPendingOffers = query({
	args: {},
	handler: async (ctx) => {
		const user = await getCurrentUserOrNull(ctx);
		if (!user) return [];
		const now = Date.now();
		const registrations = await ctx.db
			.query("registrations")
			.withIndex("by_userIdAndStatus", (q) => q.eq("userId", user._id).eq("status", "pending"))
			.take(20);
		const offers = await Promise.all(
			registrations.map(async (registration) => {
				const answerBy = registration.registrationTime + OFFER_ANSWER_WINDOW_MS;
				if (answerBy <= now) return null;
				const event = await ctx.db.get(registration.eventId);
				if (!event?.published || event.eventStart <= now) return null;
				return {
					registrationId: registration._id,
					eventId: event._id,
					title: event.title,
					answerBy,
				};
			}),
		);
		return offers.filter((offer) => offer !== null);
	},
});

export { listPendingOffers as myPendingOffers };
