import { MIDGARD_URL, totalPoints } from "@workspace/shared/constants";
import { DAY_MS } from "@workspace/shared/time";
import { ConvexError, v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { type MutationCtx, mutation } from "../../_generated/server";
import { getCurrentUserOrThrow } from "../../auth/currentUser";
import { isLocalDevelopment } from "../../auth/local";
import { markAttendance } from "../../engagement/attendance";
import { dropCheckpoints } from "../../engagement/checkpoints";
import { logRegistrationChange, refreshTouched, type TouchedEvents } from "../../engagement/log";
import { patchAttendanceStats } from "../../engagement/stats";
import { inviteLateAttendee } from "../../feedback/delivery/campaigns";
import { givePoints, softDeletePoints } from "../../points/mutations";
import {
	countRegistrationsWithStatus,
	isEventOrganizerOrAdmin,
	validateRegistrationTime,
	validateUserCanRegister,
} from "../helper";
import { sendEventEmail, senderFor } from "../planning/helpers";

/**
 * Accepts a pending registration for the current user.
 *
 * @param {Id<"registrations">} id - The id of the registration to accept.
 *
 * @throws - An error if the registration does not exist, does not belong to the current user, or the event already has as many registered participants as its participation limit.
 * @returns {null} - Returns null when the registration is accepted successfully.
 */
export const acceptPendingRegistration = mutation({
	args: {
		id: v.id("registrations"),
	},
	handler: async (ctx, { id }) => {
		const user = await getCurrentUserOrThrow(ctx);

		const registration = await ctx.db.get(id);
		if (!registration) {
			throw new ConvexError(`Registrering med ID ${id} ikke funnet. Kan ikke godta registrering.`);
		}

		if (registration.userId !== user._id) {
			throw new ConvexError(
				`Registrering med ID ${id} tilhører ikke deg. Kan ikke godta registreringen.`,
			);
		}

		if (registration.status !== "pending") {
			throw new ConvexError(
				`Registrering med ID ${id} har status "${registration.status}", og kan ikke godtas. Kun ventende påmeldinger kan godtas.`,
			);
		}

		const event = await ctx.db.get(registration.eventId);
		if (!event) {
			throw new ConvexError(
				`Arrangementet med ID ${registration.eventId} ikke funnet. Kan ikke godta registrering.`,
			);
		}

		if (Date.now() >= event.eventStart) {
			throw new ConvexError("Arrangementet har allerede startet.");
		}
		await validateUserCanRegister(ctx, user);

		const registeredCount = await countRegistrationsWithStatus(ctx, event._id, "registered");

		if (registeredCount >= event.participationLimit) {
			throw new ConvexError(
				`Arrangementet med ID ${event._id} er fullt (${registeredCount}/${event.participationLimit}). Kan ikke godta registreringen.`,
			);
		}

		await ctx.db.patch(id, {
			status: "registered",
			registrationTime: Date.now(),
		});
		await logRegistrationChange(ctx, registration, "accepted");
	},
});

const ATTENDANCE_POINTS = { confirmed: 0, late: 1, no_show: 2 } as const;

function attendancePointsReason(status: "late" | "no_show", eventTitle: string | undefined) {
	return status === "late"
		? `Du fikk 1 prikk for å være for sen til arrangementet "${eventTitle}".`
		: `Du fikk 2 prikker for å ikke møte til arrangementet "${eventTitle}".`;
}

async function sendRemovedPointEmail(
	ctx: MutationCtx,
	eventId: Id<"events">,
	participant: Doc<"users">,
	eventTitle: string | undefined,
) {
	if (isLocalDevelopment()) return;
	try {
		const { from, replyTo, signature } = await senderFor(ctx, eventId);
		await sendEventEmail(ctx, eventId, {
			sendToOrganizers: false,
			from,
			replyTo,
			to: participant.email,
			subject: `Prikken for ${eventTitle} er fjernet`,
			text: [
				`Halla ${participant.firstName.trim()}, du fikk en e-post av oss om at du har fått prikk for ${eventTitle}, men denne prikken har blitt fjernet fordi vi korrigerte oppmøtet ditt, beklager bryet. :)`,
				`Du kan alltid se prikkene dine under profilen din på ${MIDGARD_URL}/profile.`,
				`Med vennlig hilsen\n${signature || "Navet"}`,
			].join("\n\n"),
		});
	} catch (error) {
		console.error(`Could not email ${participant._id} about a removed point`, error);
	}
}

/**
 * Updates the attendance status for a registration and applies points when needed.
 *
 * @param {Id<"registrations">} id - The id of the registration to update.
 * @param {"confirmed" | "late" | "no_show"} newStatus - The new attendance status.
 *
 * @throws - An error if the registration or related student cannot be resolved.
 * @returns {null} - Returns null when the attendance status is updated successfully.
 */
export const updateAttendance = mutation({
	args: {
		id: v.id("registrations"),
		newStatus: v.union(v.literal("confirmed"), v.literal("late"), v.literal("no_show")),
	},
	handler: async (ctx, { id, newStatus }) => {
		const user = await getCurrentUserOrThrow(ctx);

		const registration = await ctx.db.get(id);
		if (!registration) {
			throw new ConvexError(
				`Registrering med ID ${id} ikke funnet. Kan ikke oppdatere deltakelsestatus.`,
			);
		}

		const isOrganizer = await isEventOrganizerOrAdmin(ctx, registration.eventId, user._id);
		if (!isOrganizer) {
			throw new ConvexError(
				"Unauthorized: Bare arrangører eller administratorer kan oppdatere oppmøte.",
			);
		}

		await markAttendance(ctx, registration, newStatus, user._id);
		await patchAttendanceStats(ctx, registration, newStatus);
		await dropCheckpoints(ctx, registration.eventId);
		await inviteLateAttendee(ctx, { ...registration, attendanceStatus: newStatus });

		const previousStatus = registration.attendanceStatus;
		if (previousStatus === newStatus) return;
		if (registration.status !== "registered") return;
		const participant = await ctx.db.get(registration.userId);
		if (!participant || participant.deleted) return;

		const student = await ctx.db
			.query("students")
			.withIndex("by_userId", (q) => q.eq("userId", registration.userId))
			.first();

		if (!student) {
			throw new ConvexError(
				`Bruker med ID ${registration.userId} ikke funnet. Kan ikke oppdatere deltakelsestatus.`,
			);
		}

		const event = await ctx.db.get(registration.eventId);
		const severity = ATTENDANCE_POINTS[newStatus];
		const previousPoints = await ctx.db
			.query("points")
			.withIndex("by_registrationId_removedAt", (q) =>
				q.eq("registrationId", id).eq("removedAt", undefined),
			)
			.take(10);
		if (
			previousPoints.length === 0 &&
			(previousStatus === "late" || previousStatus === "no_show")
		) {
			const legacyReason = attendancePointsReason(previousStatus, event?.title);
			const studentPoints = await ctx.db
				.query("points")
				.withIndex("by_studentId_removedAt", (q) =>
					q.eq("studentId", student._id).eq("removedAt", undefined),
				)
				.take(100);
			const legacyPoint = studentPoints.find(
				(point) =>
					point.registrationId === undefined &&
					point.reason === legacyReason &&
					point.severity === ATTENDANCE_POINTS[previousStatus],
			);
			if (legacyPoint) previousPoints.push(legacyPoint);
		}
		if (totalPoints(previousPoints) === severity) return;
		await softDeletePoints(ctx, previousPoints, "attendance_corrected", user._id);

		const studentWasEmailedAboutRemovedPoint = previousPoints.some(
			(point) => point._creationTime + DAY_MS <= Date.now(),
		);
		if (studentWasEmailedAboutRemovedPoint) {
			await sendRemovedPointEmail(ctx, registration.eventId, participant, event?.title);
		}

		if (newStatus === "late" || newStatus === "no_show") {
			await givePoints(ctx, {
				studentId: student._id,
				severity,
				reason: attendancePointsReason(newStatus, event?.title),
				registrationId: id,
			});
		}
	},
});

/**
 * Registers the current user for an event, or places them at the back of the waitlist when the event is full or already has a waitlist.
 *
 * @param {Id<"events">} eventId - The id of the event to register for.
 * @param {string | undefined} note - The optional registration note.
 *
 * @throws - An error if the event does not exist.
 * @returns {"registered" | "waitlist" | undefined} - The resulting registration status, or undefined if the user was already registered.
 */
export const register = mutation({
	args: {
		eventId: v.id("events"),
		note: v.optional(v.string()),
	},
	handler: async (ctx, { eventId, note }) => {
		const user = await getCurrentUserOrThrow(ctx);

		const event = await ctx.db.get(eventId);
		if (!event) {
			throw new ConvexError(
				`Arrangementet med ID ${eventId} ble ikke funnet. Kan ikke registrere deg.`,
			);
		}

		const registrations = await ctx.db
			.query("registrations")
			.withIndex("by_eventIdStatusAndRegistrationTime", (q) => q.eq("eventId", eventId))
			.collect();

		if (registrations.some((registration) => registration.userId === user._id)) return;

		validateRegistrationTime(event);
		await validateUserCanRegister(ctx, user);

		const registrationCount = registrations.filter(
			(reg) => reg.status === "registered" || reg.status === "pending",
		).length;

		const hasWaitlist = registrations.some((registration) => registration.status === "waitlist");

		const status =
			registrationCount < event.participationLimit && !hasWaitlist ? "registered" : "waitlist";

		await ctx.db.insert("registrations", {
			eventId,
			userId: user._id,
			status,
			note: note,
			registrationTime: Date.now(),
		});
		await logRegistrationChange(
			ctx,
			{ eventId, userId: user._id },
			status === "registered" ? "registered" : "waitlisted",
		);

		return status;
	},
});

/**
 * Updates the note on a registration.
 *
 * @param {Id<"registrations">} id - The id of the registration to update.
 * @param {string | undefined} note - The updated optional note.
 *
 * @throws - An error if the current user cannot be resolved.
 * @returns {null} - Returns null when the note is updated successfully.
 */
export const updateNote = mutation({
	args: {
		id: v.id("registrations"),
		note: v.optional(v.string()),
	},
	handler: async (ctx, { id, note }) => {
		const user = await getCurrentUserOrThrow(ctx);

		const registration = await ctx.db.get(id);
		if (!registration) {
			throw new ConvexError(`Registrering med ID ${id} ikke funnet.`);
		}

		const isOwner = registration.userId === user._id;
		const isOrganizer = await isEventOrganizerOrAdmin(ctx, registration.eventId, user._id);

		if (!isOwner && !isOrganizer) {
			throw new ConvexError("Unauthorized: Du kan ikke endre notatet til en annen bruker.");
		}

		await ctx.db.patch(id, { note });
	},
});

/**
 * Unregisters the current user from an event and advances the waitlist when needed.
 *
 * @param {Id<"registrations">} id - The id of the registration to remove.
 *
 * @throws - An error if the registration or event does not exist.
 * @returns {{ deletedRegistration: Doc<"registrations">, event: Doc<"events">, person: Doc<"users"> }} - Information about the removed registration.
 */
export const unregister = mutation({
	args: {
		id: v.id("registrations"),
	},
	handler: async (ctx, { id }) => {
		const currentUser = await getCurrentUserOrThrow(ctx);

		const registration = await ctx.db.get(id);
		if (!registration) {
			throw new ConvexError(`Registrering med ID ${id} ble ikke funnet. Avbryter avregistrering.`);
		}

		const isOwner = registration.userId === currentUser._id;
		const isOrganizer = await isEventOrganizerOrAdmin(ctx, registration.eventId, currentUser._id);

		if (!isOwner && !isOrganizer) {
			throw new ConvexError(
				"Unauthorized: Du har ikke tilgang til å melde av denne registreringen.",
			);
		}

		const event = await ctx.db.get(registration.eventId);
		if (!event) {
			throw new ConvexError(
				`Arrangementet med ID ${registration.eventId} ble ikke funnet. Kan ikke behandle ventelisten.`,
			);
		}

		await ctx.db.delete(id);
		await logRegistrationChange(ctx, registration, "unregistered");

		const returnData = {
			deletedRegistration: registration,
			event: event,
			person: currentUser,
		};

		if (registration.status === "waitlist") return returnData;

		await fillOpenSeats(ctx, event);

		if (isOwner && event.eventStart - Date.now() < DAY_MS && registration.status === "registered") {
			const student = await ctx.db
				.query("students")
				.withIndex("by_userId", (q) => q.eq("userId", registration.userId))
				.first();

			if (student) {
				await givePoints(ctx, {
					studentId: student._id,
					severity: 1,
					reason: `Avregistrering fra arrangementet ${event.title} mindre enn 24 timer før start.`,
				});
			}
		}

		return returnData;
	},
});

/**
 * Moves a registration to pending status and schedules the seat notification email.
 * Does nothing when registered and pending registrations already fill the participation limit.
 *
 * @param {MutationCtx} ctx - The Convex mutation context.
 * @param {Doc<"registrations">} registrationToMakePending - The registration to update.
 * @param {Doc<"events">} event - The event the registration belongs to.
 *
 * @throws - An error if the user for the registration cannot be resolved.
 * @returns {Promise<void>} - Resolves when the registration has been updated and the email scheduled.
 */
export const makeStatusPending = async (
	ctx: MutationCtx,
	registrationToMakePending: Doc<"registrations">,
	event: Doc<"events">,
	touched?: TouchedEvents,
) => {
	const user = await ctx.db.get(registrationToMakePending.userId);
	if (!user || user.deleted) {
		throw new ConvexError(
			`Bruker med ID ${registrationToMakePending.userId} ikke funnet. Kan ikke oppdatere registrering.`,
		);
	}

	const registeredCount = await countRegistrationsWithStatus(ctx, event._id, "registered");
	const pendingCount = await countRegistrationsWithStatus(ctx, event._id, "pending");
	if (registeredCount + pendingCount >= event.participationLimit) return;

	await ctx.db.patch(registrationToMakePending._id, {
		status: "pending",
		registrationTime: Date.now(),
	});
	await logRegistrationChange(ctx, registrationToMakePending, "offered", undefined, touched);

	await ctx.scheduler.runAfter(0, internal.emails.sendAvailableSeatEmail, {
		participantEmail: user.email,
		eventTitle: event.title,
		eventId: event._id,
		registrationId: registrationToMakePending._id,
	});
};

/**
 * Offers every open seat on an event to the front of its waitlist, one registration at a time.
 * Waitlisted registrations whose user no longer exists are deleted instead of offered a seat.
 *
 * @param {MutationCtx} ctx - The Convex mutation context.
 * @param {Doc<"events">} event - The event whose open seats should be filled.
 *
 * @returns {Promise<void>} - Resolves when the open seats have been offered or the waitlist is empty.
 */
export const fillOpenSeats = async (
	ctx: MutationCtx,
	event: Doc<"events">,
	touched?: TouchedEvents,
) => {
	const own: TouchedEvents = touched ?? new Set();
	await offerOpenSeats(ctx, event, own);
	if (!touched) await refreshTouched(ctx, own);
};

const offerOpenSeats = async (ctx: MutationCtx, event: Doc<"events">, touched: TouchedEvents) => {
	const registeredCount = await countRegistrationsWithStatus(ctx, event._id, "registered");
	const pendingCount = await countRegistrationsWithStatus(ctx, event._id, "pending");
	let openSeats = event.participationLimit - registeredCount - pendingCount;
	if (openSeats <= 0) return;

	const waitlist = await ctx.db
		.query("registrations")
		.withIndex("by_eventIdStatusAndRegistrationTime", (q) =>
			q.eq("eventId", event._id).eq("status", "waitlist"),
		)
		.order("asc")
		.collect();

	for (const registration of waitlist) {
		if (openSeats <= 0) return;

		const user = await ctx.db.get(registration.userId);
		if (!user || user.deleted) {
			await ctx.db.delete(registration._id);
			await logRegistrationChange(ctx, registration, "cleared", undefined, touched);
			continue;
		}

		await makeStatusPending(ctx, registration, event, touched);
		openSeats--;
	}
};
