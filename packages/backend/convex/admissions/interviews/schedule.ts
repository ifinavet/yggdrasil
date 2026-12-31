import { isAwaitingInterview } from "@workspace/shared/admissions";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import { adminRoles, hasUserRole, internalRoles, requireRole } from "../../auth/accessRights";
import { internalMutation, internalQuery, type MutationCtx } from "../../functions";
import { findWorkspaceEmail } from "../../iam/accounts";
import { startDelivery } from "../delivery/workflow";
import { listActivePublishInterviewIds } from "../lifecycle";
import {
	listApplicationInterviews,
	listScheduledInterviews,
	listSubmittedApplications,
} from "../queries";
import {
	assertNoScheduleConflicts,
	isSameInterviewSchedule,
	listInterviewCalendarIds,
	MAX_APPLICATIONS,
	requireInterviewNotice,
	requireReconciledInterview,
	validateInterviewWindow,
	validateRoom,
} from "../rules";

export const scheduleContext = internalQuery({
	args: { periodId: v.id("admissionPeriods") },
	handler: async (ctx, { periodId }) => {
		await requireRole(ctx, adminRoles);
		const period = await ctx.db.get(periodId);
		if (!period || period.status === "closing")
			throw new ConvexError("Fant ikke en aktiv opptaksperiode.");
		const applications = await listSubmittedApplications(ctx, periodId, MAX_APPLICATIONS + 1);
		if (applications.length > MAX_APPLICATIONS)
			throw new ConvexError("For mange søknader til å lage en plan.");
		const allInterviews = await listApplicationInterviews(
			ctx,
			applications.map((application) => application._id),
		);
		const candidates = applications.filter(isAwaitingInterview).map((application) => ({
			applicationId: application._id,
			availability: application.availability,
			existingInterview:
				allInterviews.find(
					(row) => row.applicationId === application._id && row.status !== "discarded",
				) ?? null,
		}));
		const interviewers = await Promise.all(
			period.interviewers.map(async (selection) => {
				const user = await ctx.db.get(selection.userId);
				return user
					? {
							userId: user._id,
							email: await findWorkspaceEmail(ctx, user),
							selectedCalendarIds: selection.selectedCalendarIds,
						}
					: null;
			}),
		);
		const existingInterviews = allInterviews.filter((row) => row.status === "scheduled");
		return {
			period,
			candidates,
			interviewers: interviewers.filter(
				(person): person is NonNullable<typeof person> => person !== null,
			),
			existingInterviews,
		};
	},
});

export const saveSchedule = internalMutation({
	args: {
		periodId: v.id("admissionPeriods"),
		expectedRevision: v.number(),
		assignments: v.array(
			v.object({
				applicationId: v.id("admissionApplications"),
				startAt: v.number(),
				interviewerIds: v.array(v.id("users")),
				room: v.string(),
				candidateConfirmedOutsideForm: v.optional(v.boolean()),
				confirmPublishedReschedule: v.optional(v.boolean()),
			}),
		),
	},
	handler: async (ctx, { periodId, expectedRevision, assignments }) => {
		const period = await ctx.db.get(periodId);
		if (!period || period.status === "closing" || period.revision !== expectedRevision)
			throw new ConvexError("Opptaket er endret. Last inn på nytt før du lagrer planen.");
		if (
			assignments.length > MAX_APPLICATIONS ||
			new Set(assignments.map((row) => row.applicationId)).size !== assignments.length
		)
			throw new ConvexError("Ugyldig plan.");
		const applications = await listSubmittedApplications(ctx, periodId, MAX_APPLICATIONS + 1);
		if (applications.length > MAX_APPLICATIONS)
			throw new ConvexError("For mange søknader til å lagre en plan.");

		const result = await commitSchedule(ctx, period, applications, assignments);
		return { count: result.count };
	},
});

export async function commitSchedule(
	ctx: MutationCtx,
	period: Doc<"admissionPeriods">,
	applications: Doc<"admissionApplications">[],
	assignments: ScheduleAssignment[],
	updatedBy?: Id<"users">,
) {
	const scheduled = await listScheduledInterviews(ctx, period._id, MAX_APPLICATIONS + 1);
	if (scheduled.length > MAX_APPLICATIONS)
		throw new ConvexError("For mange intervjuer i opptaket.");
	const bookedIds = new Set(scheduled.map((row) => row.applicationId));
	const unbookedIds = assignments
		.map((row) => row.applicationId)
		.filter((id) => !bookedIds.has(id));
	const previous = scheduled.concat(await listApplicationInterviews(ctx, unbookedIds));
	const publishing = await listActivePublishInterviewIds(ctx, period._id);
	const interviewerActivity = await Promise.all(
		period.interviewers.map(async ({ userId }) => ({
			userId,
			active: await hasUserRole(ctx, userId, internalRoles),
		})),
	);
	const active = new Set(
		interviewerActivity.filter((item) => item.active).map((item) => item.userId),
	);
	const changes = assignments.flatMap((assignment) => {
		const previousInterview = previous.find(
			(interview) => interview.applicationId === assignment.applicationId,
		);

		const calendarOwnerId = previousInterview?.calendarEventId
			? (previousInterview.calendarOwnerId ?? previousInterview.interviewerIds[0])
			: undefined;
		const interviewerIds =
			calendarOwnerId && assignment.interviewerIds.includes(calendarOwnerId)
				? [calendarOwnerId, ...assignment.interviewerIds.filter((id) => id !== calendarOwnerId)]
				: assignment.interviewerIds;
		const desired = {
			...assignment,
			interviewerIds,
			selectedCalendarIds: listInterviewCalendarIds(period, interviewerIds),
			endAt: assignment.startAt + period.duration * 60_000,
			room: assignment.room.trim() || period.room,
		};
		if (
			previousInterview?.status === "scheduled" &&
			isSameInterviewSchedule(previousInterview, desired)
		)
			return [];
		validateScheduleEdit(previousInterview, desired, publishing);
		const normalized = validateAssignment(
			desired,
			period,
			applications,
			active,
			assignment.candidateConfirmedOutsideForm,
		);
		return [
			{
				...normalized,
				manualRoom: Boolean(updatedBy),
				periodId: period._id,
				status: "scheduled" as const,
				revision: (previousInterview?.revision ?? 0) + 1,
				calendarEventId: previousInterview?.calendarEventId,
				calendarOwnerId,
				publishedAt: undefined,
				candidateConfirmedOutsideForm: assignment.candidateConfirmedOutsideForm || undefined,
			},
		];
	});
	const pinned = previous.filter(
		(interview) =>
			interview.status === "scheduled" &&
			!changes.some((item) => item.applicationId === interview.applicationId),
	);
	assertNoScheduleConflicts([...pinned, ...changes], period.buffer, pinned.length);
	const republished = new Set<Id<"admissionApplications">>();
	await Promise.all(
		changes.map(async (fields) => {
			const previousInterview = previous.find(
				(interview) => interview.applicationId === fields.applicationId,
			);
			if (previousInterview) await ctx.db.replace(previousInterview._id, fields);
			else await ctx.db.insert("admissionInterviews", fields);
			const application = applications.find((item) => item._id === fields.applicationId);
			if (application) await ctx.db.patch(application._id, { revision: application.revision + 1 });
			if (previousInterview?.status !== "scheduled" || previousInterview.publishedAt === undefined)
				return;
			republished.add(fields.applicationId);
			await startDelivery(ctx, {
				kind: "publish",
				periodId: period._id,
				applicationId: fields.applicationId,
				interviewId: previousInterview._id,
				revision: fields.revision,
				idempotencyKey: `publish:${previousInterview._id}:${fields.revision}`,
				dueAt: Date.now(),
				rescheduled: true,
				roomChangedOnly:
					previousInterview.room !== fields.room &&
					previousInterview.startAt === fields.startAt &&
					previousInterview.endAt === fields.endAt,
			});
		}),
	);
	await ctx.db.patch(period._id, {
		status: changes.some((item) => !republished.has(item.applicationId)) ? "open" : period.status,
		revision: period.revision + 1,
		...(updatedBy && { updatedBy }),
	});
	return {
		count: pinned.length + changes.length,
		changes,
	};
}

function validateScheduleEdit(
	previous: Doc<"admissionInterviews"> | undefined,
	desired: ScheduleAssignment,
	publishing: Set<Id<"admissionInterviews">>,
) {
	if (previous && publishing.has(previous._id))
		throw new ConvexError("Intervjuet publiseres nå. Vent før du endrer planen.");
	if (previous) requireReconciledInterview(previous);
	if (previous?.status === "cancelled" && !desired.candidateConfirmedOutsideForm)
		throw new ConvexError(
			"Bekreft at søkeren har avtalt et nytt tidspunkt før et avlyst intervju bookes på nytt.",
		);
	requireInterviewNotice(desired.startAt);
	if (previous?.publishedAt && !desired.confirmPublishedReschedule)
		throw new ConvexError("Bekreft endring av det publiserte intervjuet før du lagrer.");
}

type ScheduleAssignment = Pick<
	Doc<"admissionInterviews">,
	"applicationId" | "startAt" | "interviewerIds" | "room"
> & { candidateConfirmedOutsideForm?: boolean; confirmPublishedReschedule?: boolean };
function validateAssignment(
	assignment: ScheduleAssignment &
		Pick<Doc<"admissionInterviews">, "endAt" | "selectedCalendarIds">,
	period: Doc<"admissionPeriods">,
	applications: Doc<"admissionApplications">[],
	active: Set<Id<"users">>,
	isManuallyConfirmed = false,
) {
	const application = applications.find((entry) => entry._id === assignment.applicationId);
	if (!application || application.periodId !== period._id || application.status !== "submitted")
		throw new ConvexError("En søknad i planen finnes ikke lenger.");
	if (!isAwaitingInterview(application))
		throw new ConvexError("Søkeren har allerede fått et vedtak.");
	const interviewerIds = [...new Set(assignment.interviewerIds)];
	if (interviewerIds.length !== 2 || interviewerIds.length !== assignment.interviewerIds.length)
		throw new ConvexError("Velg nøyaktig to ulike intervjuere.");
	if (interviewerIds.some((userId) => !active.has(userId)))
		throw new ConvexError("En intervjuer er ikke lenger valgt eller aktiv.");
	validateInterviewWindow(assignment.startAt, period, application, isManuallyConfirmed);
	const room = assignment.room.trim() || period.room;
	validateRoom(room);
	return {
		applicationId: assignment.applicationId,
		startAt: assignment.startAt,
		endAt: assignment.endAt,
		interviewerIds,
		selectedCalendarIds: assignment.selectedCalendarIds,
		room,
	};
}
