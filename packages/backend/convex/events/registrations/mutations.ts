import { sumPoints } from "@workspace/shared/constants";
import { DAY_MS } from "@workspace/shared/time";
import { ConvexError, v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { getCurrentUserOrThrow } from "../../auth/currentUser";
import { isLocalDevelopment } from "../../auth/local";
import { purge } from "../../deletions/database";
import { softDelete } from "../../deletions/softDelete";
import { markAttendance } from "../../engagement/attendance";
import { logRegistrationChange, refreshTouched, type TouchedEvents } from "../../engagement/log";
import { patchAttendanceStats } from "../../engagement/stats";
import { inviteLateAttendee } from "../../feedback/delivery/campaigns";
import { type MutationCtx, mutation, type QueryCtx } from "../../functions";
import { getMidgardOrigin } from "../../lib/origins";
import { givePoints, reviseExpiredPoints, softDeletePoints } from "../../points/mutations";
import { listActivePoints } from "../../points/queries";
import { findStudentByUser } from "../../users/students/helper";
import {
	assertCanRegister,
	assertRegistrationEnabled,
	countRegistrationsWithStatus,
	hasStarted,
	isEventOrganizerOrAdmin,
	validateRegistrationTime,
} from "../helper";
import { getSender, sendEventEmail } from "../planning/helpers";
import { countHeldSeats, countTakenSeats } from "./seats";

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

		if (hasStarted(event)) {
			throw new ConvexError("Arrangementet har allerede startet.");
		}
		await assertCanRegister(ctx, user);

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

export const ATTENDANCE_POINTS = { confirmed: 0, late: 1, no_show: 2 } as const;

function formatAttendancePointsReason(status: "late" | "no_show", eventTitle: string | undefined) {
	return status === "late"
		? `Du fikk 1 prikk for å være for sen til arrangementet "${eventTitle}".`
		: `Du fikk 2 prikker for å ikke møte til arrangementet "${eventTitle}".`;
}

export async function listAttendancePoints(
	ctx: QueryCtx,
	{ _id, attendanceStatus }: Doc<"registrations">,
	studentId: Id<"students">,
	eventTitle: string | undefined,
) {
	const points = await ctx.db
		.query("points")
		.withIndex("by_registrationId_removedAt", (q) =>
			q.eq("registrationId", _id).eq("removedAt", undefined),
		)
		.take(10);
	if (points.length > 0 || !attendanceStatus || attendanceStatus === "confirmed") return points;
	const legacyReason = formatAttendancePointsReason(attendanceStatus, eventTitle);
	const studentPoints = await listActivePoints(ctx, studentId);
	const legacyPoint = studentPoints.find(
		(point) =>
			point.registrationId === undefined &&
			point.reason === legacyReason &&
			point.severity === ATTENDANCE_POINTS[attendanceStatus],
	);
	return legacyPoint ? [legacyPoint] : [];
}

export const hasSentPointEmail = (points: readonly Doc<"points">[]) =>
	points.some((point) => point._creationTime + DAY_MS <= Date.now());

async function sendRemovedPointEmail(
	ctx: MutationCtx,
	eventId: Id<"events">,
	participant: Doc<"users">,
	eventTitle: string | undefined,
) {
	if (isLocalDevelopment()) return;
	try {
		const { from, replyTo, signature } = await getSender(ctx, eventId);
		await sendEventEmail(ctx, eventId, {
			sendToOrganizers: false,
			from,
			replyTo,
			to: participant.email,
			subject: `Prikken for ${eventTitle} er fjernet`,
			text: [
				`Halla ${participant.firstName.trim()}, du fikk en e-post av oss om at du har fått prikk for ${eventTitle}, men denne prikken har blitt fjernet fordi vi korrigerte oppmøtet ditt, beklager bryet. :)`,
				`Du kan alltid se prikkene dine under profilen din på ${getMidgardOrigin()}/profile.`,
				`Med vennlig hilsen\n${signature || "Navet"}`,
			].join("\n\n"),
		});
	} catch (error) {
		console.error(`Could not email ${participant._id} about a removed point`, error);
	}
}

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
		await inviteLateAttendee(ctx, { ...registration, attendanceStatus: newStatus });

		const previousStatus = registration.attendanceStatus;
		if (previousStatus === newStatus) return;
		if (registration.status !== "registered") return;
		const participant = await ctx.db.get(registration.userId);
		if (!participant || participant.deleted) return;

		const student = await findStudentByUser(ctx, registration.userId);

		if (!student) {
			throw new ConvexError(
				`Bruker med ID ${registration.userId} ikke funnet. Kan ikke oppdatere deltakelsestatus.`,
			);
		}

		const event = await ctx.db.get(registration.eventId);
		const severity = ATTENDANCE_POINTS[newStatus];
		const previousPoints = await listAttendancePoints(ctx, registration, student._id, event?.title);
		await reviseExpiredPoints(ctx, id, user._id);
		if (sumPoints(previousPoints) === severity) return;
		await softDeletePoints(ctx, previousPoints, "attendance_corrected", user._id);

		if (hasSentPointEmail(previousPoints)) {
			await sendRemovedPointEmail(ctx, registration.eventId, participant, event?.title);
		}

		if (newStatus === "late" || newStatus === "no_show") {
			await givePoints(ctx, {
				studentId: student._id,
				severity,
				reason: formatAttendancePointsReason(newStatus, event?.title),
				registrationId: id,
			});
		}
	},
});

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

		assertRegistrationEnabled(event);
		validateRegistrationTime(event);
		await assertCanRegister(ctx, user);

		const occupied = registrations.filter(
			(reg) => reg.status === "registered" || reg.status === "pending",
		).length;
		const takenSeats = occupied + (await countHeldSeats(ctx, eventId, user._id));

		const hasWaitlist = registrations.some((registration) => registration.status === "waitlist");

		const status =
			takenSeats < event.participationLimit && !hasWaitlist ? "registered" : "waitlist";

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

		if (!isOrganizer && hasStarted(event)) {
			throw new ConvexError("Arrangementet har startet, så du kan ikke melde deg av.");
		}

		const receipt = await softDelete(ctx, {
			kind: "registration",
			actor: currentUser._id,
			rows: { registrations: [registration] },
		});
		await logRegistrationChange(ctx, registration, "unregistered");

		return {
			...receipt,
			registrationId: registration._id,
			eventId: registration.eventId,
			status: registration.status,
		};
	},
});

export const makeStatusPending = async (
	ctx: MutationCtx,
	demotedRegistration: Doc<"registrations">,
	event: Doc<"events">,
	touched?: TouchedEvents,
) => {
	if (hasStarted(event)) return;

	const user = await ctx.db.get(demotedRegistration.userId);
	if (!user || user.deleted) {
		throw new ConvexError(
			`Bruker med ID ${demotedRegistration.userId} ikke funnet. Kan ikke oppdatere registrering.`,
		);
	}

	if ((await countTakenSeats(ctx, event._id)) >= event.participationLimit) return;

	await ctx.db.patch(demotedRegistration._id, {
		status: "pending",
		registrationTime: Date.now(),
	});
	await logRegistrationChange(ctx, demotedRegistration, "offered", undefined, touched);

	await ctx.scheduler.runAfter(0, internal.emails.sendAvailableSeatEmail, {
		participantEmail: user.email,
		eventTitle: event.title,
		eventId: event._id,
		registrationId: demotedRegistration._id,
	});
};

export const fillOpenSeats = async (
	ctx: MutationCtx,
	event: Doc<"events">,
	touched?: TouchedEvents,
) => {
	const touchedEvents: TouchedEvents = touched ?? new Set();
	await offerOpenSeats(ctx, event, touchedEvents);
	if (!touched) await refreshTouched(ctx, touchedEvents);
};

const offerOpenSeats = async (ctx: MutationCtx, event: Doc<"events">, touched: TouchedEvents) => {
	let openSeats = event.participationLimit - (await countTakenSeats(ctx, event._id));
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
			await purge(ctx, registration._id);
			await logRegistrationChange(ctx, registration, "cleared", undefined, touched);
			continue;
		}

		await makeStatusPending(ctx, registration, event, touched);
		openSeats--;
	}
};
