import { DAY_MS } from "@workspace/shared/time";
import { ConvexError } from "convex/values";
import type { Doc } from "../../_generated/dataModel";
import { getCurrentUserOrThrow } from "../../auth/currentUser";
import {
	type Deletion,
	type KindRules,
	loadDeletedRows,
	requireDeletedRow,
} from "../../deletions/rules";
import { refreshEventStats } from "../../engagement/stats";
import type { MutationCtx } from "../../functions";
import { givePoints } from "../../points/mutations";
import { findStudentByUser } from "../../users/students/helper";
import { isEventOrganizerOrAdmin } from "../helper";
import { fillOpenSeats } from "./mutations";
import { countTakenSeats, findRegistration } from "./seats";

async function requireOwnerOrOrganizer(ctx: MutationCtx, deletion: Deletion) {
	const user = await getCurrentUserOrThrow(ctx);
	const { eventId, userId } = await requireDeletedRow(ctx, deletion, "registrations");
	if (userId !== user._id && !(await isEventOrganizerOrAdmin(ctx, eventId, user._id))) {
		throw new ConvexError("Unauthorized: Du har ikke tilgang til å angre denne avmeldingen.");
	}
}

async function requireReturnSeat(ctx: MutationCtx, deletion: Deletion) {
	const { eventId, userId, status } = await requireDeletedRow(ctx, deletion, "registrations");
	const event = await ctx.db.get(eventId);
	if (!event) throw new ConvexError("Arrangementet finnes ikke lenger.");
	if (await findRegistration(ctx, eventId, userId)) {
		throw new ConvexError("Påmeldingen kan ikke gjenopprettes, for det finnes allerede en ny.");
	}
	if (status !== "registered" && (event.waitlistClearedAt ?? 0) >= deletion.deletedAt) {
		throw new ConvexError(
			"Ventelisten er tømt i mellomtiden, så påmeldingen kan ikke gjenopprettes.",
		);
	}
	if (
		status !== "waitlist" &&
		(await countTakenSeats(ctx, eventId, userId)) >= event.participationLimit
	) {
		throw new ConvexError("Arrangementet er fullt, så påmeldingen kan ikke gjenopprettes.");
	}
}

async function offerSeatsBeforeStart(ctx: MutationCtx, event: Doc<"events">) {
	if (Date.now() < event.eventStart) await fillOpenSeats(ctx, event);
}

async function restoreRegistration(ctx: MutationCtx, deletion: Deletion) {
	const { eventId, userId, status } = await requireDeletedRow(ctx, deletion, "registrations");
	const log = await ctx.db
		.query("registrationLog")
		.withIndex("by_eventId_and_userId", (q) => q.eq("eventId", eventId).eq("userId", userId))
		.collect();
	const entry = log.find(({ change, at }) => change === "unregistered" && at >= deletion.deletedAt);
	if (entry) await ctx.db.delete(entry._id);
	await refreshEventStats(ctx, eventId);
	const event = await ctx.db.get(eventId);
	if (event && status === "waitlist") await offerSeatsBeforeStart(ctx, event);
}

async function givePointForLeavingLate(
	ctx: MutationCtx,
	deletion: Deletion,
	registration: Doc<"registrations">,
	event: Doc<"events">,
) {
	const isSelfUnregistered = deletion.actor === registration.userId;
	const late = event.eventStart - deletion.deletedAt < DAY_MS;
	if (!isSelfUnregistered || !late || registration.status !== "registered") return;
	const current = await findRegistration(ctx, event._id, registration.userId);
	if (current?.status === "registered") return;

	const student = await findStudentByUser(ctx, registration.userId);
	if (!student) return;
	await givePoints(ctx, {
		studentId: student._id,
		severity: 1,
		reason: `Avregistrering fra arrangementet ${event.title} mindre enn 24 timer før start.`,
		registrationId: registration._id,
	});
}

async function reassignSeat(ctx: MutationCtx, deletion: Deletion) {
	const [registration] = await loadDeletedRows(ctx, deletion, "registrations");
	if (!registration || registration.status === "waitlist") return;
	const event = await ctx.db.get(registration.eventId);
	if (!event) return;
	await offerSeatsBeforeStart(ctx, event);
	await givePointForLeavingLate(ctx, deletion, registration, event);
}

export const registrationRules: KindRules = {
	requireRightToUndo: requireOwnerOrOrganizer,
	requireRestorable: requireReturnSeat,
	afterRestore: restoreRegistration,
	consequences: reassignSeat,
	erasedFields: { note: undefined },
};
