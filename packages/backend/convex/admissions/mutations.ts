import {
	ADMISSION_SCHEDULING_DEFAULTS,
	ADMISSION_UNSURE_GROUP,
	calculateOfferDeadline,
	hasValidHours,
	isAwaitingInterview,
	isDecisionLocked,
	isPrivateDraft,
	MAX_NOTE_LENGTH,
	resolveConsentVersion,
} from "@workspace/shared/admissions";
import { getLocalDateMinute, HOUR_MS, OSLO_TIME_ZONE } from "@workspace/shared/time";
import { ConvexError, v } from "convex/values";
import { pick } from "convex-helpers";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { adminRoles, hasUserRole, internalRoles, requireRole } from "../auth/accessRights";
import { getCurrentUserOrThrow } from "../auth/currentUser";
import { type MutationCtx, mutation } from "../functions";
import { startAcceptedAdmissionOnboarding, validateAdmissionOffer } from "../iam/mutations";
import { findStudentByUser } from "../users/students/helper";
import { requireMutableApplication, requireMutablePeriod } from "./access";
import { findWorkflowByKey, readOperation, startDelivery } from "./delivery/workflow";
import { requireRecipient } from "./internal";
import { commitSchedule } from "./interviews/schedule";
import { beginClose, listActivePublishInterviewIds } from "./lifecycle";
import {
	findApplication,
	findCurrentInterview,
	findCurrentPeriod,
	listScheduledInterviews,
	listSubmittedApplications,
} from "./queries";
import {
	calculateRetentionTime,
	canWithdraw,
	hasReply,
	isAcceptingApplications,
	MAX_APPLICATIONS,
	MAX_INTERVIEWERS,
	requireInterviewNotice,
	validatePeriodWindow,
	validateSettings,
} from "./rules";
import {
	admissionGroupChoice,
	availabilityWindow,
	decisionValue,
	interviewerSelection,
} from "./schema";
import { buildSemesterFields, semesterChoice } from "./semester";

function parseApplicationAnswer(value: string) {
	const answer = value.trim();
	if (!answer || answer.length > 5000) throw new ConvexError("Fyll ut alle svar med gyldig tekst.");
	return answer;
}

async function requireOpenApplications(ctx: MutationCtx, periodId: Id<"admissionPeriods">) {
	const period = await ctx.db.get(periodId);
	const now = Date.now();
	if (!period || !isAcceptingApplications(period, now))
		throw new ConvexError("Søknadsperioden er ikke åpen.");
	return period;
}

async function validateGroupChoice(
	ctx: MutationCtx,
	group: Id<"internalGroups"> | typeof ADMISSION_UNSURE_GROUP,
) {
	if (group !== ADMISSION_UNSURE_GROUP && !(await ctx.db.get(group)))
		throw new ConvexError("Velg en arbeidsgruppe som fortsatt finnes.");
}

async function discardDraft(ctx: MutationCtx, interview: Doc<"admissionInterviews">) {
	if (interview.publishedAt !== undefined || interview.calendarEventId) return false;
	const approvedIds = await listActivePublishInterviewIds(ctx, interview.periodId, true);
	if (!isPrivateDraft(interview, approvedIds.has(interview._id))) return false;
	await ctx.db.patch(interview._id, { status: "discarded", revision: interview.revision + 1 });
	return true;
}

async function cancelScheduledInterview(
	ctx: MutationCtx,
	application: Doc<"admissionApplications">,
	idempotencyKey: string,
	source: "board" | "applicant" | "withdrawal",
	recipient?: string,
) {
	const period = await ctx.db.get(application.periodId);
	if (!period || period.status === "closing") throw new ConvexError("Opptaksperioden er stengt.");
	const interview = await findCurrentInterview(ctx, application._id);
	if (interview?.status !== "scheduled" || (source === "applicant" && !interview.publishedAt))
		throw new ConvexError(
			source === "board"
				? "Fant ikke et planlagt intervju."
				: "Du har ikke et publisert intervju å avbestille.",
		);
	if (source === "board" && (await discardDraft(ctx, interview))) {
		await ctx.db.patch(application._id, { revision: application.revision + 1 });
		await ctx.db.patch(period._id, { revision: period.revision + 1 });
		return { revision: application.revision + 1, refillEligible: false };
	}
	const now = Date.now();
	const notifyApplicant = source === "board" && interview.publishedAt !== undefined;
	const isApplicantEmailed = notifyApplicant && interview.startAt > now;
	if (isApplicantEmailed) requireRecipient(await ctx.db.get(application.userId), recipient);
	const revision = interview.revision + 1;
	const refillEligible = interview.startAt - now >= 48 * HOUR_MS;
	await ctx.db.patch(interview._id, { status: "cancelled", revision, publishedAt: undefined });
	await ctx.db.patch(application._id, { revision: application.revision + 1 });
	await startDelivery(ctx, {
		kind: "cancel_interview",
		periodId: period._id,
		applicationId: application._id,
		interviewId: interview._id,
		revision,
		idempotencyKey,
		dueAt: now,
		refillEligible,
		withdrawal: source === "withdrawal",
		notifyApplicant,
		recipient: isApplicantEmailed ? recipient : undefined,
	});
	return { revision: application.revision + 1, refillEligible };
}

function validateAvailability(
	windows: readonly { day: string; start: number; end: number }[],
	period: Doc<"admissionPeriods">,
) {
	if (!hasValidHours(windows, period))
		throw new ConvexError("Velg gyldige, ikke-overlappende tider.");
	const firstDay = getLocalDateMinute(period.interviewStartAt, period.timezone).day;
	const lastDay = getLocalDateMinute(period.interviewEndAt, period.timezone).day;
	if (windows.some((window) => window.day < firstDay || window.day > lastDay))
		throw new ConvexError("Tilgjengeligheten må ligge i intervjuperioden.");
}

export async function validateInterviewers(
	ctx: Parameters<typeof hasUserRole>[0],
	selections: readonly { userId: Id<"users">; selectedCalendarIds: string[] }[],
) {
	const userIds = selections.map((item) => item.userId);
	if (
		userIds.length < 2 ||
		userIds.length > MAX_INTERVIEWERS ||
		new Set(userIds).size !== userIds.length
	)
		throw new ConvexError("Velg minst to ulike intervjuere, maksimalt 30.");
	const internalFlags = await Promise.all(userIds.map((id) => hasUserRole(ctx, id, internalRoles)));
	if (internalFlags.some((value) => !value))
		throw new ConvexError("Alle intervjuere må være aktive interne medlemmer.");
}

export const createPeriod = mutation({
	args: {
		semester: semesterChoice,
		applicationStartAt: v.number(),
		applicationEndAt: v.number(),
		interviewStartAt: v.number(),
		interviewEndAt: v.number(),
		hidden: v.optional(v.boolean()),
		interviewers: v.array(interviewerSelection),
		duration: v.optional(v.number()),
		buffer: v.optional(v.number()),
		breakEvery: v.optional(v.number()),
		breakMinutes: v.optional(v.number()),
		lunch: v.optional(v.boolean()),
		room: v.optional(v.string()),
		additionalRooms: v.optional(v.array(v.string())),
		dayStart: v.optional(v.number()),
		dayEnd: v.optional(v.number()),
		breaks: v.optional(v.array(availabilityWindow)),
		timezone: v.optional(v.string()),
	},
	handler: async (ctx, { semester, ...args }) => {
		const creator = await requireRole(ctx, adminRoles);
		const fields = {
			...ADMISSION_SCHEDULING_DEFAULTS,
			...args,
			retentionAt: calculateRetentionTime(args.interviewEndAt),
			timezone: args.timezone ?? OSLO_TIME_ZONE,
		};
		validatePeriodWindow(fields);
		if (fields.applicationEndAt <= Date.now())
			throw new ConvexError("Søknadsfristen må ligge frem i tid.");
		validateSettings(fields);
		await validateInterviewers(ctx, args.interviewers);
		if (await findCurrentPeriod(ctx))
			throw new ConvexError("En annen opptaksperiode pågår allerede.");
		const periodId = await ctx.db.insert("admissionPeriods", {
			...fields,
			...(await buildSemesterFields(ctx, semester)),
			status: "open",
			hidden: args.hidden ?? true,
			revision: 1,
			breaks: args.breaks ?? [],
			roundHistory: [],
			createdBy: creator._id,
			updatedBy: creator._id,
		});
		await ctx.scheduler.runAt(fields.retentionAt, internal.admissions.internal.closeExpiredPeriod, {
			periodId,
		});
		return periodId;
	},
});

function requireEditableDraft(
	existing: Doc<"admissionApplications"> | null,
	expectedRevision: number,
) {
	if (existing?.status === "submitted") throw new ConvexError("Søknaden er allerede sendt.");
	if (!existing && expectedRevision !== 0) throw new ConvexError("Fant ikke søknaden.");
	if ((existing?.revision ?? 0) !== expectedRevision)
		throw new ConvexError("Søknaden er endret. Last den inn på nytt.");
	if (existing && hasReply(existing))
		throw new ConvexError("Søknaden kan ikke endres etter at svar er sendt eller lagt i kø.");
}

async function resetSubmission(
	ctx: MutationCtx,
	period: Doc<"admissionPeriods">,
	id: Id<"admissionApplications">,
) {
	const interview = await findCurrentInterview(ctx, id);
	if (interview?.status === "cancelled") await ctx.db.patch(interview._id, { superseded: true });
	if (!period.roundHistory.some((round) => round.decisions.some((row) => row.applicationId === id)))
		return;
	await ctx.db.patch(period._id, {
		revision: period.revision + 1,
		roundHistory: period.roundHistory.map((round) => ({
			decisions: round.decisions.filter((row) => row.applicationId !== id),
		})),
	});
}

export const saveApplication = mutation({
	args: {
		periodId: v.id("admissionPeriods"),
		expectedRevision: v.number(),
		submit: v.boolean(),
		consent: v.boolean(),
		consentVersion: v.optional(v.string()),
		about: v.string(),
		motivation: v.string(),
		group: admissionGroupChoice,
		availability: v.array(availabilityWindow),
	},
	handler: async (ctx, args) => {
		const user = await getCurrentUserOrThrow(ctx);
		const period = await requireOpenApplications(ctx, args.periodId);
		const student = await findStudentByUser(ctx, user._id);
		if (!student) throw new ConvexError("Fant ingen studentprofil for brukeren din.");
		const about = parseApplicationAnswer(args.about);
		const motivation = parseApplicationAnswer(args.motivation);
		await validateGroupChoice(ctx, args.group);
		validateAvailability(args.availability, period);
		const profile = pick(student, ["studyProgram", "year", "degree"]);
		const existing = await findApplication(ctx, args.periodId, user._id);
		requireEditableDraft(existing, args.expectedRevision);
		if (args.submit && !args.consent)
			throw new ConvexError("Bekreft samtykke før du sender søknaden.");
		const consentVersion = resolveConsentVersion(args.consentVersion);
		if (args.submit && !consentVersion)
			throw new ConvexError("Teksten du godtar er endret. Last siden på nytt og les den igjen.");
		if (!existing || args.submit) {
			const submitted = await listSubmittedApplications(ctx, args.periodId);
			if (submitted.length >= MAX_APPLICATIONS) throw new ConvexError("Søknadsperioden er full.");
		}
		const fields = {
			studentProfile: profile,
			about,
			motivation,
			group: args.group,
			availability: args.availability,
			status: args.submit ? ("submitted" as const) : ("draft" as const),
			...(args.submit && { consentedAt: Date.now(), consentVersion }),
			revision: args.expectedRevision + 1,
		};
		if (existing) {
			if (args.submit) await resetSubmission(ctx, period, existing._id);
			await ctx.db.patch(existing._id, {
				...fields,
				...(args.submit && {
					decision: "pending",
					decisionRevision: existing.decisionRevision + 1,
					decisionAt: undefined,
					decisionBy: undefined,
					reviewedGroupId: undefined,
					reviewedWorkspaceEmail: undefined,
					offerDeadline: undefined,
				}),
			});
			return { applicationId: existing._id, revision: fields.revision };
		}
		const applicationId = await ctx.db.insert("admissionApplications", {
			periodId: args.periodId,
			userId: user._id,
			...fields,
			decisionRevision: 0,
			decision: "pending",
			offerStatus: "none",
		});
		return { applicationId, revision: 1 };
	},
});

export const withdrawApplication = mutation({
	args: { applicationId: v.id("admissionApplications"), expectedRevision: v.number() },
	handler: async (ctx, { applicationId, expectedRevision }) => {
		const user = await getCurrentUserOrThrow(ctx);
		const application = await ctx.db.get(applicationId);
		if (
			!application ||
			application.userId !== user._id ||
			application.revision !== expectedRevision ||
			!canWithdraw(application)
		)
			throw new ConvexError("Søknaden kan ikke trekkes nå. Last inn siden på nytt.");
		const period = await ctx.db.get(application.periodId);
		if (!period || period.status === "closing") throw new ConvexError("Opptaket er stengt.");
		const interview = await findCurrentInterview(ctx, applicationId);
		if (interview?.status === "scheduled" && !(await discardDraft(ctx, interview))) {
			await cancelScheduledInterview(
				ctx,
				application,
				`withdraw:${applicationId}:${expectedRevision}`,
				"withdrawal",
			);
		}
		await ctx.db.patch(applicationId, { status: "withdrawn", revision: expectedRevision + 1 });
		await ctx.db.patch(period._id, { revision: period.revision + 1 });
	},
});
export const reopenApplication = mutation({
	args: { periodId: v.id("admissionPeriods"), expectedRevision: v.number() },
	handler: async (ctx, { periodId, expectedRevision }) => {
		const user = await getCurrentUserOrThrow(ctx);
		const period = await requireOpenApplications(ctx, periodId);
		const application = await findApplication(ctx, periodId, user._id);
		if (!application || application.revision !== expectedRevision)
			throw new ConvexError("Søknaden er endret. Last den inn på nytt.");
		if (!canWithdraw(application)) throw new ConvexError("Søknaden kan ikke åpnes for endring.");
		const interview = await findCurrentInterview(ctx, application._id);
		if (interview?.status === "scheduled") {
			if (!(await discardDraft(ctx, interview)))
				throw new ConvexError("Søknaden kan ikke endres etter at intervju er planlagt.");
			await ctx.db.patch(periodId, { revision: period.revision + 1 });
		}
		await ctx.db.patch(application._id, {
			status: "draft",
			revision: application.revision + 1,
		});
		return { revision: application.revision + 1 };
	},
});

async function checkOffer(
	ctx: MutationCtx,
	application: Doc<"admissionApplications">,
	approval: {
		reviewedGroupId?: Id<"internalGroups">;
		reviewedWorkspaceEmail?: string;
		offerDeadline?: number;
	},
	adminId: Id<"users"> | undefined,
	period: Doc<"admissionPeriods">,
) {
	if (!approval.reviewedWorkspaceEmail?.trim() || !adminId)
		throw new ConvexError("Godkjenn Navet-adressen før du sender et tilbud.");
	const deadline = approval.offerDeadline;
	if (
		deadline !== undefined &&
		(!Number.isSafeInteger(deadline) || deadline <= Date.now() || deadline > period.retentionAt)
	)
		throw new ConvexError("Svarfristen må være i fremtiden og senest på slettetidspunktet.");
	const details = await validateAdmissionOffer(
		ctx,
		application.userId,
		approval.reviewedGroupId,
		approval.reviewedWorkspaceEmail,
		adminId,
	);
	const offers = await ctx.db
		.query("admissionApplications")
		.withIndex("by_periodId_and_reviewedWorkspaceEmail", (q) =>
			q.eq("periodId", period._id).eq("reviewedWorkspaceEmail", details.workspaceEmail),
		)
		.take(MAX_APPLICATIONS);
	if (
		offers.some(
			(row) =>
				row._id !== application._id &&
				row.status === "submitted" &&
				row.decision === "accepted" &&
				row.offerStatus !== "expired" &&
				row.offerStatus !== "declined",
		)
	)
		throw new ConvexError("Navet-adressen brukes i et annet tilbud.");
	return details;
}
export const setDecision = mutation({
	args: {
		applicationId: v.id("admissionApplications"),
		decision: decisionValue,
		reviewedGroupId: v.optional(v.id("internalGroups")),
		reviewedWorkspaceEmail: v.optional(v.string()),
		offerDeadline: v.optional(v.number()),
		expectedRevision: v.number(),
	},
	handler: async (ctx, args) => {
		const { caller, application, period } = await requireMutableApplication(
			ctx,
			args.applicationId,
			args.expectedRevision,
		);
		if (application.status !== "submitted" || isDecisionLocked(application))
			throw new ConvexError("Søknaden kan ikke vurderes nå.");
		const offerDetails =
			args.decision === "accepted"
				? await checkOffer(ctx, application, args, caller._id, period)
				: undefined;
		const decisionRevision = application.decisionRevision + 1;
		const revision = application.revision + 1;
		await ctx.db.patch(application._id, {
			decision: args.decision,
			decisionRevision,
			revision,
			decisionBy: caller._id,
			decisionAt: Date.now(),
			reviewedGroupId: args.decision === "accepted" ? args.reviewedGroupId : undefined,
			reviewedWorkspaceEmail: offerDetails?.workspaceEmail,
			decisionQueuedAt: undefined,
			decisionSentAt: undefined,
			offerStatus: "none",
			offerDeadline: offerDetails
				? (args.offerDeadline ?? calculateOfferDeadline(Date.now(), period.retentionAt))
				: undefined,
			offerRespondedAt: undefined,
		});
		return { revision, decisionRevision };
	},
});

export const addNote = mutation({
	args: {
		applicationId: v.id("admissionApplications"),
		note: v.string(),
		expectedRevision: v.number(),
	},
	handler: async (ctx, { applicationId, note, expectedRevision }) => {
		await requireRole(ctx, adminRoles);
		const application = await ctx.db.get(applicationId);
		if (!application || application.revision !== expectedRevision)
			throw new ConvexError("Søknaden er endret. Last den inn på nytt.");
		await requireMutablePeriod(ctx, application.periodId);
		if (note.length > MAX_NOTE_LENGTH) throw new ConvexError("Notatet er for langt.");
		await ctx.db.patch(application._id, {
			notes: note.trim() || undefined,
			revision: application.revision + 1,
		});
		return { revision: application.revision + 1 };
	},
});

export const sendDecision = mutation({
	args: {
		applicationId: v.id("admissionApplications"),
		expectedRevision: v.number(),
		recipient: v.string(),
	},
	handler: async (ctx, { applicationId, expectedRevision, recipient }) => {
		const { application, period } = await requireMutableApplication(
			ctx,
			applicationId,
			expectedRevision,
		);
		if (
			application.status !== "submitted" ||
			(application.decision !== "accepted" && application.decision !== "rejected")
		)
			throw new ConvexError("Velg endelig opptaksbeslutning først.");
		if (application.decisionSentAt || application.decisionQueuedAt)
			return { revision: application.revision };
		requireRecipient(await ctx.db.get(application.userId), recipient);
		let offerDeadline: number | undefined;
		if (application.decision === "accepted") {
			offerDeadline =
				application.offerDeadline ??
				calculateOfferDeadline(
					application.decisionAt ?? application._creationTime,
					period.retentionAt,
				);
			await checkOffer(
				ctx,
				application,
				{ ...application, offerDeadline },
				application.decisionBy,
				period,
			);
		}
		const kind = "send_decision" as const;
		await startDelivery(ctx, {
			kind,
			periodId: period._id,
			applicationId,
			revision: application.decisionRevision,
			idempotencyKey: `decision:${application._id}:${application.decisionRevision}`,
			dueAt: Date.now(),
			recipient,
		});
		await ctx.db.patch(application._id, { decisionQueuedAt: Date.now(), offerDeadline });
		return { revision: application.revision };
	},
});

export const respondToOffer = mutation({
	args: { periodId: v.id("admissionPeriods"), accept: v.boolean(), expectedRevision: v.number() },
	handler: async (ctx, { periodId, accept, expectedRevision }) => {
		const user = await getCurrentUserOrThrow(ctx);
		const application = await findApplication(ctx, periodId, user._id);
		if (application?.decision !== "accepted" || !application.decisionSentAt)
			throw new ConvexError("Fant ikke et aktivt tilbud.");
		if (application.offerStatus === "accepted") {
			if (accept) return { offerStatus: application.offerStatus, revision: application.revision };
			throw new ConvexError("Tilbudet er allerede akseptert.");
		}
		if (application.offerStatus === "declined") {
			if (!accept) return { offerStatus: application.offerStatus, revision: application.revision };
			throw new ConvexError("Et avslått tilbud kan ikke aksepteres senere.");
		}
		if (application.revision !== expectedRevision || application.offerStatus !== "pending")
			throw new ConvexError("Fant ikke et aktivt tilbud.");
		if (application.offerDeadline !== undefined && Date.now() >= application.offerDeadline) {
			await ctx.db.patch(application._id, {
				offerStatus: "expired",
				revision: application.revision + 1,
			});
			return { offerStatus: "expired" as const, revision: application.revision + 1 };
		}
		const offerStatus = accept ? "accepted" : "declined";
		await ctx.db.patch(application._id, {
			offerStatus,
			offerRespondedAt: Date.now(),
			revision: application.revision + 1,
		});
		if (accept) {
			try {
				await startAcceptedAdmissionOnboarding(ctx, application._id);
			} catch {
				throw new ConvexError(
					"Svaret kunne ikke registreres akkurat nå. Kontakt opptaksansvarlig for hjelp.",
				);
			}
		} else
			await startDelivery(ctx, {
				kind: "offer_declined",
				periodId,
				applicationId: application._id,
				revision: application.decisionRevision,
				idempotencyKey: `offer-declined:${application._id}:${application.decisionRevision}`,
				dueAt: Date.now(),
			});
		return { offerStatus, revision: application.revision + 1 };
	},
});

export const scheduleInterview = mutation({
	args: {
		applicationId: v.id("admissionApplications"),
		startAt: v.number(),
		interviewerIds: v.array(v.id("users")),
		expectedPeriodRevision: v.number(),
		room: v.optional(v.string()),
		candidateConfirmedOutsideForm: v.optional(v.boolean()),
		confirmPublishedReschedule: v.optional(v.boolean()),
		expectedRevision: v.number(),
	},
	handler: async (ctx, args) => {
		const { caller, application, period } = await requireMutableApplication(
			ctx,
			args.applicationId,
			args.expectedRevision,
		);

		if (period.revision !== args.expectedPeriodRevision)
			throw new ConvexError("Opptaket er endret. Last inn på nytt før du lagrer planen.");
		const result = await commitSchedule(
			ctx,
			period,
			[application],
			[
				{
					applicationId: application._id,
					startAt: args.startAt,
					interviewerIds: args.interviewerIds,
					room: args.room ?? period.room,
					candidateConfirmedOutsideForm: args.candidateConfirmedOutsideForm,
					confirmPublishedReschedule: args.confirmPublishedReschedule,
				},
			],
			caller._id,
		);
		return {
			revision: application.revision + result.changes.length,
			interviewRevision: result.changes[0]?.revision,
		};
	},
});

export const cancelInterviewByBoard = mutation({
	args: {
		applicationId: v.id("admissionApplications"),
		expectedRevision: v.number(),
		idempotencyKey: v.string(),
		recipient: v.optional(v.string()),
	},
	handler: async (ctx, { applicationId, expectedRevision, idempotencyKey, recipient }) => {
		await requireRole(ctx, adminRoles);
		const application = await ctx.db.get(applicationId);
		if (!application) throw new ConvexError("Fant ikke søknaden.");
		const existingWorkflow = await findWorkflowByKey(ctx, idempotencyKey);
		if (existingWorkflow) {
			const existingOperation = await readOperation(ctx, existingWorkflow);
			if (
				existingOperation.kind !== "cancel_interview" ||
				existingOperation.applicationId !== application._id
			)
				throw new ConvexError("Idempotensnøkkelen er allerede brukt.");
			return {
				revision: application.revision,
				refillEligible: existingOperation.refillEligible ?? false,
			};
		}
		if (application.revision !== expectedRevision)
			throw new ConvexError("Søknaden er endret. Last den inn på nytt.");
		return await cancelScheduledInterview(ctx, application, idempotencyKey, "board", recipient);
	},
});

export const cancelInterview = mutation({
	args: {
		applicationId: v.id("admissionApplications"),
		expectedRevision: v.number(),
		idempotencyKey: v.string(),
	},
	handler: async (ctx, { applicationId, expectedRevision, idempotencyKey }) => {
		const user = await getCurrentUserOrThrow(ctx);
		const application = await ctx.db.get(applicationId);
		if (
			!application ||
			application.userId !== user._id ||
			application.revision !== expectedRevision
		)
			throw new ConvexError("Fant ikke intervjuet ditt.");
		return await cancelScheduledInterview(ctx, application, idempotencyKey, "applicant");
	},
});

export const publish = mutation({
	args: {
		periodId: v.id("admissionPeriods"),
		expectedRevision: v.number(),
	},
	handler: async (ctx, { periodId, expectedRevision }) => {
		const period = await requireMutablePeriod(ctx, periodId);
		if (period.revision !== expectedRevision)
			throw new ConvexError("Opptaksperioden er endret. Last den inn på nytt.");
		const interviews = await listScheduledInterviews(ctx, periodId);
		if (!interviews.length) throw new ConvexError("Planlegg minst ett intervju før publisering.");
		const awaitingIds = new Set(
			(await listSubmittedApplications(ctx, periodId))
				.filter(isAwaitingInterview)
				.map((application) => application._id),
		);
		if (
			interviews.some((row) => row.publishedAt === undefined && !awaitingIds.has(row.applicationId))
		)
			throw new ConvexError("En kandidat har fått vedtak. Avlys utkastet før du publiserer.");
		for (const interview of interviews) {
			if (interview.publishedAt === undefined && !interview.calendarEventId)
				requireInterviewNotice(interview.startAt);
			if (interview.startAt < period.interviewStartAt || interview.endAt > period.interviewEndAt)
				throw new ConvexError("Et intervju ligger utenfor vinduet.");
		}
		await ctx.db.patch(periodId, { status: "published", revision: period.revision + 1 });
		await Promise.all(
			interviews.map((interview) =>
				startDelivery(ctx, {
					kind: "publish",
					periodId,
					applicationId: interview.applicationId,
					interviewId: interview._id,
					revision: interview.revision,
					idempotencyKey: `publish:${interview._id}:${interview.revision}`,
					dueAt: Date.now(),
				}),
			),
		);
		return { revision: period.revision + 1, count: interviews.length };
	},
});

export const closePeriod = mutation({
	args: {
		periodId: v.id("admissionPeriods"),
		force: v.optional(v.boolean()),
		expectedReview: v.optional(v.string()),
		expectedCounts: v.optional(
			v.object({
				undecided: v.number(),
				pendingOffers: v.number(),
				futureInterviews: v.number(),
				unsentDecisions: v.number(),
			}),
		),
	},
	handler: async (ctx, { periodId, force = false, expectedCounts, expectedReview }) => {
		await requireRole(ctx, adminRoles);
		const period = await ctx.db.get(periodId);
		if (period && period.status !== "closing")
			await beginClose(ctx, period, force, `close:${periodId}`, expectedCounts, expectedReview);
	},
});
