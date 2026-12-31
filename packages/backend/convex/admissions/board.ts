import { buildRoomKey, isPrivateDraft } from "@workspace/shared/admissions";
import { buildAdmissionsChannelNames } from "@workspace/shared/slack/channels";
import { ConvexError, type Infer, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { mutation, type QueryCtx } from "../functions";
import schema from "../schema";
import { requireMutablePeriod } from "./access";
import { startDelivery } from "./delivery/workflow";
import { listActivePublishInterviewIds } from "./lifecycle";
import { validateInterviewers } from "./mutations";
import { listScheduledInterviews, listSubmittedApplications } from "./queries";
import {
	assertNoScheduleConflicts,
	hasReply,
	MAX_APPLICATIONS,
	MAX_ROUNDS,
	requireReconciledInterview,
	validateInterviewHours,
	validatePeriodWindow,
	validateRoom,
	validateSettings,
} from "./rules";
import { interviewerSelection } from "./schema";
import { buildSemesterFields, semesterChoice } from "./semester";

const settings = schema
	.doc("admissionPeriods")
	.pick(
		"applicationStartAt",
		"applicationEndAt",
		"duration",
		"buffer",
		"breakEvery",
		"breakMinutes",
		"lunch",
		"room",
		"additionalRooms",
		"dayStart",
		"dayEnd",
	)
	.partial();

function requireRevision(period: Doc<"admissionPeriods">, revision: number) {
	if (period.revision !== revision)
		throw new ConvexError("Opptaket er endret av noen andre. Oppdater siden og prøv igjen.");
}

type Period = Doc<"admissionPeriods">;
function checkApplicationDates(period: Period, updatedPeriod: Period) {
	if (
		period.applicationStartAt !== updatedPeriod.applicationStartAt ||
		period.applicationEndAt !== updatedPeriod.applicationEndAt
	) {
		const now = Date.now();
		validatePeriodWindow(updatedPeriod, now);
		if (period.applicationEndAt <= now || updatedPeriod.applicationEndAt <= now)
			throw new ConvexError("Søknadsfristen må endres før den utløper og ligge frem i tid.");
		if (period.applicationStartAt !== updatedPeriod.applicationStartAt) {
			if (period.applicationStartAt <= now || updatedPeriod.applicationStartAt < now)
				throw new ConvexError("Åpningstiden kan bare endres før opptaket åpner.");
			if (
				buildAdmissionsChannelNames(period.applicationStartAt, period._id).name !==
				buildAdmissionsChannelNames(updatedPeriod.applicationStartAt, period._id).name
			)
				throw new ConvexError("Velg en åpningsdato i samme semester som opptaket.");
		}
	}
}
function checkUpcomingInterviews(
	period: Period,
	updatedPeriod: Period,
	upcoming: Doc<"admissionInterviews">[],
) {
	if (
		upcoming.length &&
		(updatedPeriod.duration !== period.duration ||
			updatedPeriod.breakEvery !== period.breakEvery ||
			updatedPeriod.breakMinutes !== period.breakMinutes ||
			updatedPeriod.dayStart !== period.dayStart ||
			updatedPeriod.dayEnd !== period.dayEnd ||
			updatedPeriod.lunch !== period.lunch)
	)
		throw new ConvexError(
			"Endringen påvirker planlagte intervjuer. Fjern utkastene eller flytt intervjuene først.",
		);
	if (updatedPeriod.buffer !== period.buffer) {
		for (const row of upcoming) validateInterviewHours(row.startAt, updatedPeriod);
		assertNoScheduleConflicts(upcoming, updatedPeriod.buffer);
	}

	const rooms = new Set(
		[updatedPeriod.room, ...(updatedPeriod.additionalRooms ?? [])].map((room) =>
			buildRoomKey(room),
		),
	);
	if (
		upcoming.some(
			(row) =>
				row.publishedAt === undefined &&
				row.manualRoom === false &&
				!rooms.has(buildRoomKey(row.room)),
		)
	)
		throw new ConvexError(
			"Rommet brukes i et utkast. Bytt rom i planen eller fjern utkastene først.",
		);
}
export const discardDrafts = mutation({
	args: { periodId: v.id("admissionPeriods"), expectedRevision: v.number() },
	handler: async (ctx, { periodId, expectedRevision }) => {
		const period = await requireMutablePeriod(ctx, periodId);
		requireRevision(period, expectedRevision);
		const approvedIds = await listActivePublishInterviewIds(ctx, periodId, true);
		const interviews = await listScheduledInterviews(ctx, periodId);
		const drafts = interviews.filter((row) => isPrivateDraft(row, approvedIds.has(row._id)));
		if (!drafts.length) throw new ConvexError("Ingen upubliserte utkast å fjerne.");
		await Promise.all(
			drafts.map((row) =>
				ctx.db.patch(row._id, { status: "discarded", revision: row.revision + 1 }),
			),
		);
		await ctx.db.patch(periodId, { revision: period.revision + 1 });
	},
});
export const updateSettings = mutation({
	args: {
		periodId: v.id("admissionPeriods"),
		expectedRevision: v.number(),
		settings,
		semester: v.optional(semesterChoice),
		interviewers: v.optional(v.array(interviewerSelection)),
	},
	handler: async (ctx, args) => {
		const period = await requireMutablePeriod(ctx, args.periodId);
		requireRevision(period, args.expectedRevision);
		const updatedPeriod = { ...period, ...args.settings };
		validateSettings(updatedPeriod);
		checkApplicationDates(period, updatedPeriod);
		const upcoming = (await listScheduledInterviews(ctx, period._id)).filter(
			(row) => row.endAt > Date.now(),
		);
		const { interviewers } = args;
		let isMembershipChanged = false;
		if (interviewers) {
			await validateInterviewers(ctx, interviewers);
			if (
				interviewers.some(
					(person) =>
						person.selectedCalendarIds.length > 30 ||
						person.selectedCalendarIds.some((id) => !id.trim() || id.length > 320),
				)
			)
				throw new ConvexError("Velg gyldige kalendere, maksimalt 30 per intervjuer.");
			const nextInterviewerIds = new Set(interviewers.map((person) => person.userId));
			isMembershipChanged =
				nextInterviewerIds.size !== period.interviewers.length ||
				period.interviewers.some((person) => !nextInterviewerIds.has(person.userId));
			if (upcoming.some((row) => row.interviewerIds.some((id) => !nextInterviewerIds.has(id))))
				throw new ConvexError(
					"Intervjuere kan ikke fjernes når de er tildelt publiserte intervjuer eller utkast. Flytt intervjuene først.",
				);
		}
		const changes = {
			...args.settings,
			room: updatedPeriod.room.trim(),
			...(args.semester && (await buildSemesterFields(ctx, args.semester))),
			...(interviewers && { interviewers }),
		};
		if (
			Object.entries(changes).every(
				([key, value]) =>
					JSON.stringify(value) ===
					JSON.stringify(
						key === "additionalRooms"
							? (period.additionalRooms ?? [])
							: period[key as keyof typeof changes],
					),
			)
		)
			return;

		checkUpcomingInterviews(period, updatedPeriod, upcoming);
		const revision = period.revision + 1;
		await ctx.db.patch(period._id, {
			...changes,
			revision,
		});
		if (isMembershipChanged)
			await startDelivery(ctx, {
				kind: "sync_channel",
				periodId: period._id,
				revision,
				idempotencyKey: `sync-channel:${period._id}:${revision}`,
				dueAt: Date.now(),
			});
	},
});

const reviewedRecipient = v.object({
	applicationId: v.id("admissionApplications"),
	revision: v.number(),
	email: v.string(),
});

async function verifyRecipients(
	ctx: QueryCtx,
	changed: Doc<"admissionInterviews">[],
	recipients: Infer<typeof reviewedRecipient>[],
) {
	const reviewed = new Map(recipients.map((recipient) => [recipient.applicationId, recipient]));
	const published = changed.filter((row) => row.publishedAt !== undefined);
	const changedRecipientsMessage = "Mottakerlisten er endret. Se gjennom romendringen på nytt.";
	if (reviewed.size !== recipients.length || reviewed.size !== published.length)
		throw new ConvexError(changedRecipientsMessage);
	await Promise.all(
		published.map(async ({ applicationId }) => {
			const recipient = reviewed.get(applicationId);
			const application = await ctx.db.get(applicationId);
			if (
				!recipient ||
				application?.status !== "submitted" ||
				application.revision !== recipient.revision
			)
				throw new ConvexError(changedRecipientsMessage);
			const user = await ctx.db.get(application.userId);
			if (!user?.email || user.deleted || user.email !== recipient.email)
				throw new ConvexError(changedRecipientsMessage);
		}),
	);
	return reviewed;
}

export const assignRooms = mutation({
	args: {
		periodId: v.id("admissionPeriods"),
		expectedRevision: v.number(),
		applicationIds: v.array(v.id("admissionApplications")),
		recipients: v.optional(v.array(reviewedRecipient)),
		room: v.string(),
	},
	handler: async (ctx, args) => {
		const period = await requireMutablePeriod(ctx, args.periodId);
		requireRevision(period, args.expectedRevision);
		const room = args.room.trim();
		validateRoom(room);
		const selectedIds = new Set(args.applicationIds);
		if (!selectedIds.size || selectedIds.size > MAX_APPLICATIONS)
			throw new ConvexError("Velg intervjuer først.");
		const interviews = await listScheduledInterviews(ctx, period._id, MAX_APPLICATIONS + 1);
		if (
			interviews.length > MAX_APPLICATIONS ||
			[...selectedIds].some((id) => !interviews.some((row) => row.applicationId === id))
		)
			throw new ConvexError("Et valgt intervju finnes ikke i dette opptaket.");
		const proposedInterviews = interviews.map((row) =>
			selectedIds.has(row.applicationId) ? { ...row, room } : row,
		);
		assertNoScheduleConflicts(proposedInterviews, period.buffer, 0, true);
		const changed = interviews.filter(
			(row) => selectedIds.has(row.applicationId) && row.room !== room,
		);
		for (const row of changed) requireReconciledInterview(row);
		const reviewed = await verifyRecipients(ctx, changed, args.recipients ?? []);
		if (!changed.length) return;
		const publishingIds = await listActivePublishInterviewIds(ctx, period._id);
		if (changed.some((row) => publishingIds.has(row._id)))
			throw new ConvexError("Vent til intervjuet er publisert før du bytter rom.");
		const hasDraft = interviews.some((row) => isPrivateDraft(row, publishingIds.has(row._id)));
		await Promise.all(
			changed.map(async (row) => {
				const revision = row.revision + 1;
				await ctx.db.patch(row._id, {
					room,
					manualRoom: true,
					revision,
					publishedAt: undefined,
				});
				if (row.publishedAt !== undefined)
					await startDelivery(ctx, {
						kind: "publish",
						periodId: period._id,
						applicationId: row.applicationId,
						interviewId: row._id,
						revision,
						idempotencyKey: `publish:${row._id}:${revision}`,
						dueAt: Date.now(),
						rescheduled: true,
						roomChangedOnly: true,
						recipient: reviewed.get(row.applicationId)?.email,
					});
			}),
		);
		await ctx.db.patch(period._id, {
			revision: period.revision + 1,
			status: hasDraft ? "open" : "published",
		});
	},
});

export const changeRound = mutation({
	args: {
		periodId: v.id("admissionPeriods"),
		expectedRevision: v.number(),
		direction: v.union(v.literal("next"), v.literal("previous")),
		expectedCandidates: v.optional(
			v.array(
				v.object({
					applicationId: v.id("admissionApplications"),
					decisionRevision: v.number(),
				}),
			),
		),
	},
	handler: async (ctx, args) => {
		const period = await requireMutablePeriod(ctx, args.periodId);
		requireRevision(period, args.expectedRevision);
		const applications = await listSubmittedApplications(ctx, period._id, MAX_APPLICATIONS + 1);
		if (applications.length > MAX_APPLICATIONS)
			throw new ConvexError("For mange kandidater i opptaket.");

		if (!args.expectedCandidates)
			throw new ConvexError("Last inn siden på nytt og kontroller utvalget før du bytter runde.");
		const expected = new Map(
			args.expectedCandidates.map((row) => [row.applicationId, row.decisionRevision]),
		);
		if (
			expected.size !== applications.length ||
			applications.some(
				(application) => expected.get(application._id) !== application.decisionRevision,
			)
		)
			throw new ConvexError("Kandidatlisten er endret. Kontroller utvalget på nytt.");
		const previousRound = period.roundHistory.at(-1);
		if (args.direction === "previous" && !previousRound)
			throw new ConvexError("Du er allerede i første runde.");
		if (args.direction === "next") {
			if (period.roundHistory.length >= MAX_ROUNDS)
				throw new ConvexError("Maksimalt antall runder er nådd.");
			if (!applications.some((application) => application.decision === "shortlist"))
				throw new ConvexError("Flytt kandidater til Videre først.");
		}
		await Promise.all(
			applications.map(async (application) => {
				const decision = calculateRoundDecision(application, args.direction, previousRound);
				if (decision !== application.decision)
					await ctx.db.patch(application._id, {
						decision,
						revision: application.revision + 1,
						decisionRevision: application.decisionRevision + 1,
					});
			}),
		);
		await ctx.db.patch(period._id, {
			revision: period.revision + 1,
			roundHistory:
				args.direction === "previous"
					? period.roundHistory.slice(0, -1)
					: [
							...period.roundHistory,
							{
								decisions: applications.map((application) => ({
									applicationId: application._id,
									decision: application.decision,
								})),
							},
						],
		});
	},
});

function calculateRoundDecision(
	application: Doc<"admissionApplications">,
	direction: "next" | "previous",
	previousRound: Doc<"admissionPeriods">["roundHistory"][number] | undefined,
): Doc<"admissionApplications">["decision"] {
	if (hasReply(application) || application.decision === "accepted") return application.decision;
	if (direction === "previous") {
		const savedDecision = previousRound?.decisions.find(
			(row) => row.applicationId === application._id,
		);
		return !savedDecision || savedDecision.decision === "accepted"
			? application.decision
			: savedDecision.decision;
	}
	if (application.decision === "shortlist") return "pending";
	return application.decision === "pending" ? "rejected" : application.decision;
}

export const setHidden = mutation({
	args: { periodId: v.id("admissionPeriods"), hidden: v.boolean() },
	handler: async (ctx, { periodId, hidden }) => {
		const period = await requireMutablePeriod(ctx, periodId);
		await ctx.db.patch(period._id, { hidden });
	},
});
