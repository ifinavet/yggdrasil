import {
	ATTENDANCE_STATUS_LABELS,
	POINT_LIMIT,
	sumPoints,
	UNDO_WINDOW_MS,
} from "@workspace/shared/constants";
import { formatDay, getOsloDay } from "@workspace/shared/time";
import { pluralize } from "@workspace/shared/utils";
import { ConvexError } from "convex/values";
import { z } from "zod";
import { api } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { isAdmin, isEditor } from "../../auth/accessRights";
import { getCurrentUserOrThrow } from "../../auth/currentUser";
import { countRegistrationsWithStatus } from "../../events/helper";
import {
	ATTENDANCE_POINTS,
	hasSentPointEmail,
	isLateSelfUnregistration,
	listAttendancePoints,
} from "../../events/registrations/attendancePoints";
import { canInviteAttendee, findOpenCampaign } from "../../feedback/delivery/campaigns";
import type { MutationCtx, QueryCtx } from "../../functions";
import { listActivePoints } from "../../points/queries";
import { formatFullName } from "../../users/names";
import { findStudentByUser, searchStudents } from "../../users/students/helper";
import {
	type Action,
	allowInternals,
	buildDeletionUndo,
	buildTextInput,
	dateInput,
	defineAction,
	getChange,
	listValues,
	requireMatch,
	requirePersonMatch,
} from "./define";
import { eventTarget, findRecentEvent } from "./targets";

const MAX_REGISTRATIONS = 1000;
const MAX_COMPLETED = 150;
const POINT_NOTICE = "Studenten får e-post om prikken etter et døgn";

const student = buildTextInput(100).describe("Navnet på studenten.");
const formatPoints = (count: number) => pluralize(count, "prikk", "prikker");
const formatPoint = ({ severity, _creationTime }: Doc<"points">) =>
	`${formatPoints(severity)} fra ${getOsloDay(_creationTime)}`;

type StudentRow = { user: Doc<"users"> | null };

const requireStudent = <Row extends StudentRow>(rows: readonly Row[], name: string) =>
	requirePersonMatch(
		rows.flatMap((row) =>
			row.user && !row.user.deleted ? [{ ...row, name: formatFullName(row.user) }] : [],
		),
		name,
		"Fant ingen student med det navnet.",
		"Flere studenter passer. Spør brukeren om hele navnet. Heter de det samme, må det gjøres i Bifrost.",
	);

async function buildPointNotice(
	ctx: QueryCtx,
	studentId: Id<"students">,
	addedPoints: number,
	replacedPoints: readonly Doc<"points">[] = [],
) {
	const total =
		sumPoints(await listActivePoints(ctx, studentId)) - sumPoints(replacedPoints) + addedPoints;
	return total >= POINT_LIMIT
		? `${POINT_NOTICE}. Med ${formatPoints(total)} får de også e-post om at de ikke kan melde seg på nye arrangementer`
		: POINT_NOTICE;
}

const listRegistrations = (ctx: QueryCtx, event: Doc<"events">) =>
	ctx.db
		.query("registrations")
		.withIndex("by_eventId", (q) => q.eq("eventId", event._id))
		.take(MAX_REGISTRATIONS);

async function findRegistration(ctx: QueryCtx, event: Doc<"events">, name: string) {
	const registrations = await listRegistrations(ctx, event);
	return requireStudent(
		await Promise.all(
			registrations.map(async (registration) => ({
				registration,
				user: await ctx.db.get(registration.userId),
			})),
		),
		name,
	);
}

async function findStudent(ctx: QueryCtx, name: string) {
	const students = await searchStudents(ctx, name);
	return requireStudent(
		await Promise.all(
			students.map(async ({ _id, userId }) => ({
				studentId: _id,
				user: await ctx.db.get(userId),
			})),
		),
		name,
	);
}

const getRegistrationsPath = ({ _id }: Doc<"events">) => `/events/${_id}/registrations`;
const getStudentPath = (studentId: Id<"students">) => `/students/${studentId}`;

async function requireActivePoint(ctx: MutationCtx, studentId: Id<"students">, date?: string) {
	const points = await listActivePoints(ctx, studentId);
	return requireMatch(
		points.filter((point) => !date || getOsloDay(point._creationTime) === date),
		formatPoint,
		"Fant ingen prikker på studenten.",
	);
}

export const setAttendance: Action = defineAction({
	isPrivate: true,
	description:
		"Registrer eller rett oppmøtet til en student på et arrangement. confirmed = møtte, late = kom for sent og får 1 prikk, no_show = møtte ikke og får 2 prikker.",
	input: z.object({
		...eventTarget,
		student,
		status: z.enum(["confirmed", "late", "no_show"]),
	}),
	isAllowed: allowInternals,
	plan: async (ctx, { student, status, ...target }) => {
		const event = await findRecentEvent(ctx, target);
		if (status !== "confirmed" && event.eventStart > Date.now())
			throw new ConvexError("Arrangementet har ikke startet, så ingen kan få prikk ennå.");
		const { registration, name } = await findRegistration(ctx, event, student);
		if (registration.status !== "registered")
			throw new ConvexError("Studenten har ikke plass på arrangementet.");
		const { attendanceStatus } = registration;
		const studentRecord = await findStudentByUser(ctx, registration.userId);
		if (!studentRecord) throw new ConvexError("Fant ingen student med det navnet.");
		const previousPoints = await listAttendancePoints(
			ctx,
			registration,
			studentRecord._id,
			event.title,
		);
		const currentPoints = sumPoints(previousPoints);
		const points = ATTENDANCE_POINTS[status];
		const campaign = await findOpenCampaign(ctx, event._id);
		const notices =
			currentPoints === points
				? []
				: [
						...(hasSentPointEmail(previousPoints)
							? ["Studenten får med en gang e-post om at den gamle prikken er fjernet"]
							: []),
						...(points > 0
							? [await buildPointNotice(ctx, studentRecord._id, points, previousPoints)]
							: []),
					];
		if (
			campaign &&
			(await canInviteAttendee(ctx, campaign, { ...registration, attendanceStatus: status }))
		)
			notices.push("Studenten får tilbakemeldingsskjemaet på e-post");
		return {
			title: `Registrer oppmøte på ${event.title}`,
			changes:
				attendanceStatus === status
					? []
					: [
							{ label: "Student", to: name },
							...getChange(
								"Oppmøte",
								attendanceStatus && ATTENDANCE_STATUS_LABELS[attendanceStatus],
								ATTENDANCE_STATUS_LABELS[status],
							),
							...getChange("Prikker", formatPoints(currentPoints), formatPoints(points)),
							...listValues({ Varsel: notices.join(". ") }),
						],
			path: getRegistrationsPath(event),
			save: () =>
				ctx.runMutation(api.events.registrations.mutations.updateAttendance, {
					id: registration._id,
					newStatus: status,
				}),
		};
	},
});

export const completeAttendance: Action = defineAction({
	isPrivate: true,
	description:
		"Registrer det samme oppmøtet på alle påmeldte som ikke har fått oppmøtet ført ennå. confirmed = møtte, no_show = møtte ikke og får 2 prikker hver. Skal noen få noe annet, registrerer brukeren dem først. Du får bare vite antallet, aldri hvem det gjelder.",
	input: z.object({ ...eventTarget, status: z.enum(["confirmed", "no_show"]) }),
	isAllowed: allowInternals,
	plan: async (ctx, { status, ...target }) => {
		const event = await findRecentEvent(ctx, target);
		if (event.eventStart > Date.now()) throw new ConvexError("Arrangementet har ikke startet.");
		const registered = (await listRegistrations(ctx, event)).filter(
			(registration) => registration.status === "registered",
		);
		const unrecorded = registered.filter(({ attendanceStatus }) => !attendanceStatus);
		if (unrecorded.length > MAX_COMPLETED)
			throw new ConvexError(
				`Det mangler oppmøte på ${unrecorded.length} studenter. Det er for mange på én gang, så det må gjøres i Bifrost.`,
			);
		const points = ATTENDANCE_POINTS[status];
		const count = pluralize(unrecorded.length, "student", "studenter");
		return {
			title: `Registrer oppmøte for ${count} på ${event.title}`,
			changes:
				unrecorded.length === 0
					? []
					: listValues({
							Oppmøte: ATTENDANCE_STATUS_LABELS[status],
							"Allerede ført": pluralize(
								registered.length - unrecorded.length,
								"student",
								"studenter",
							),
							Prikker: points > 0 ? `${formatPoints(points)} til hver av dem` : undefined,
							Varsel: points > 0 ? "Studentene får e-post om prikkene etter et døgn" : undefined,
						}),
			path: getRegistrationsPath(event),
			save: async () => {
				for (const { _id } of unrecorded)
					await ctx.runMutation(api.events.registrations.mutations.updateAttendance, {
						id: _id,
						newStatus: status,
					});
			},
		};
	},
});

export const unregister: Action = defineAction({
	destructiveLabel: "Meld av",
	isPrivate: true,
	description:
		"Meld en student av et arrangement. Plassen går til den neste på ventelisten. Studenten får ingen prikk, med mindre brukeren melder av seg selv mindre enn 24 timer før start.",
	input: z.object({ ...eventTarget, student }),
	isAllowed: allowInternals,
	plan: async (ctx, { student, ...target }) => {
		const event = await findRecentEvent(ctx, target);
		const { registration, name } = await findRegistration(ctx, event, student);
		const hasWaitlistOffer =
			registration.status !== "waitlist" &&
			Date.now() + UNDO_WINDOW_MS < event.eventStart &&
			(await countRegistrationsWithStatus(ctx, event._id, "waitlist")) > 0;
		const { _id: userId } = await getCurrentUserOrThrow(ctx);
		const penalizedStudent = isLateSelfUnregistration(registration, event, userId, Date.now())
			? await findStudentByUser(ctx, userId)
			: null;
		return {
			title: `Meld av fra ${event.title}`,
			changes: listValues({
				Student: name,
				Prikker: penalizedStudent
					? `${formatPoints(1)}. ${await buildPointNotice(ctx, penalizedStudent._id, 1)}`
					: undefined,
				Varsel: hasWaitlistOffer
					? "Den neste på ventelisten får e-post med tilbud om plassen"
					: undefined,
			}),
			path: getRegistrationsPath(event),
			saveWithUndo: async () =>
				buildDeletionUndo(
					await ctx.runMutation(api.events.registrations.mutations.unregister, {
						id: registration._id,
					}),
				),
		};
	},
});

export const givePoints: Action = defineAction({
	isPrivate: true,
	description:
		"Gi en student prikker for noe annet enn oppmøte. Bruk setAttendance når det gjelder oppmøte.",
	input: z.object({
		student,
		count: z.number().int().min(1).max(3).describe("Antall prikker."),
		reason: buildTextInput(300).describe("Begrunnelsen studenten får lese på e-post."),
	}),
	isAllowed: isEditor,
	plan: async (ctx, input) => {
		const { studentId, name, user } = await findStudent(ctx, input.student);
		return {
			title: `Gi ${formatPoints(input.count)}`,
			changes: [
				{ label: "Student", to: name },
				{ label: "Studentens e-post", to: user?.email ?? "" },
				{ label: "Begrunnelse", to: input.reason },
				{ label: "Varsel", to: await buildPointNotice(ctx, studentId, input.count) },
			],
			path: getStudentPath(studentId),
			save: () =>
				ctx.runMutation(api.points.mutations.giveManualPoints, {
					id: studentId,
					reason: input.reason,
					severity: input.count,
				}),
		};
	},
});

export const removePoint: Action = defineAction({
	destructiveLabel: "Slett",
	isPrivate: true,
	description: "Slett en prikk fra en student.",
	input: z.object({
		student,
		date: dateInput
			.optional()
			.describe("Datoen prikken ble gitt. Bruk den når studenten har flere."),
	}),
	isAllowed: isAdmin,
	plan: async (ctx, input) => {
		const { studentId, name } = await findStudent(ctx, input.student);
		const point = await requireActivePoint(ctx, studentId, input.date);
		return {
			title: `Slett ${formatPoints(point.severity)}`,
			changes: listValues({
				Student: name,
				Gitt: formatDay(getOsloDay(point._creationTime), "long"),
				Begrunnelse: point.reason,
			}),
			path: getStudentPath(studentId),
			saveWithUndo: async () =>
				buildDeletionUndo(await ctx.runMutation(api.points.mutations.remove, { id: point._id })),
		};
	},
});
