import { calculateOfferDeadline, isAwaitingInterview } from "@workspace/shared/admissions";
import { ADMISSIONS_PATH } from "@workspace/shared/constants/urls";
import {
	listAdmissionsChannelAliases,
	SYSTEM_ALERTS_CHANNEL,
} from "@workspace/shared/slack/channels";
import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { adminRoles, hasUserRole, internalRoles, requireRole } from "../auth/accessRights";
import { internalMutation, internalQuery, type MutationCtx } from "../functions";
import { findWorkspaceEmail } from "../iam/accounts";
import { enqueueSystemMessage } from "../iam/notifications";
import { isEmailDeliveryFailure } from "../lib/emailDelivery";
import { getBifrostOrigin } from "../lib/origins";
import { findOfferedGroup } from "../users/organization/membership";
import { type Operation, startDelivery } from "./delivery/workflow";
import { beginClose, finishClose, purgeBatch as purgeRecordsBatch } from "./lifecycle";
import { notifyApplicationDeadline } from "./notices";
import { findCurrentInterview, findCurrentPeriod } from "./queries";
import { operationValidator } from "./schema";

async function loadCurrentResources(ctx: Parameters<typeof requireRole>[0], job: Operation) {
	const period = await ctx.db.get(job.periodId);
	if (!period || period.deletedAt !== undefined) return null;
	if (
		period.status === "closing" &&
		!["archive_channel", "cancel_interview", "offer_declined"].includes(job.kind)
	)
		return null;
	const application = job.applicationId ? await ctx.db.get(job.applicationId) : null;
	const interview = job.interviewId ? await ctx.db.get(job.interviewId) : null;
	const delivery = job.deliveryId ? await ctx.db.get(job.deliveryId) : null;
	const scheduled = interview?.status === "scheduled" && interview.revision === job.revision;
	const reminder =
		scheduled &&
		interview?.publishedAt !== undefined &&
		application?.status === "submitted" &&
		application.decisionSentAt === undefined;
	const isDecisionCurrent = application?.decisionRevision === job.revision;
	const current = {
		archive_channel: period.status === "closing",
		sync_channel: period.status !== "closing",
		cancel_interview: interview?.status === "cancelled" && interview.revision === job.revision,
		delivery_failure:
			delivery?.periodId === job.periodId &&
			isEmailDeliveryFailure(delivery.status) &&
			job.idempotencyKey === `delivery-failure:${delivery._id}:${delivery.status}`,
		publish:
			scheduled &&
			application?.status === "submitted" &&
			application.decisionSentAt === undefined &&
			(job.rescheduled === true || isAwaitingInterview(application)),
		remind_3d: reminder,
		remind_1d: reminder,
		send_decision: isDecisionCurrent && application?.decisionQueuedAt !== undefined,
		offer_declined: isDecisionCurrent && application?.offerStatus === "declined",
	}[job.kind];
	return current ? { period, application, interview, delivery } : null;
}

function describeExhaustedResource(
	job: Operation,
	period: Doc<"admissionPeriods"> | null,
	interview: Doc<"admissionInterviews"> | null,
) {
	if (job.kind === "cancel_interview" || job.kind === "publish") {
		if (interview?.calendarEventId)
			return `Hendelse i Google Kalender ${interview.calendarEventId}`;
		return `Intervju i Google Kalender ${job.interviewId ?? "ukjent"}. Søk i delte metadata etter navetAdmissionsInterviewId=${job.interviewId ?? "ukjent"} og navetAdmissionsPeriodId=${job.periodId}`;
	}
	if (job.kind === "send_decision" || job.kind === "remind_3d" || job.kind === "remind_1d")
		return `E-post ${job.idempotencyKey}`;
	if (!period) return `Slack-kanal eid av admissions:${job.periodId}`;
	const names = listAdmissionsChannelAliases(period.applicationStartAt, period._id);
	return `Slack-kanal ${names.join(" eller ")}, eier admissions:${period._id}`;
}

function matchesRecipient(user: Doc<"users"> | null, recipient: string | undefined) {
	return Boolean(user?.email) && !user?.deleted && user?.email === recipient;
}

export function requireRecipient(user: Doc<"users"> | null, recipient: string | undefined) {
	if (!matchesRecipient(user, recipient))
		throw new ConvexError("Mottakeren er endret. Kontroller e-postadressen før utsending.");
}

function checkRecipient(job: Operation, user: Doc<"users"> | null) {
	if (job.recipient && job.kind === "publish") requireRecipient(user, job.recipient);
}

export const deliveryContext = internalQuery({
	args: { operation: operationValidator },
	handler: async (ctx, { operation: job }) => {
		const resources = await loadCurrentResources(ctx, job);
		if (!resources) return null;
		const { period, application, interview, delivery } = resources;
		const applicantUser = application ? await ctx.db.get(application.userId) : null;
		checkRecipient(job, applicantUser);
		const interviewerIds =
			job.kind === "sync_channel"
				? period.interviewers.map(({ userId }) => userId)
				: (interview?.interviewerIds ?? []);
		const selectedIds = period.interviewers.map(({ userId }) => userId);
		const ownerIds = interview?.calendarOwnerId ? [interview.calendarOwnerId] : [];
		const people = (
			await Promise.all(
				[...new Set([...selectedIds, ...interviewerIds, ...ownerIds])].map(async (userId) => {
					const user = await ctx.db.get(userId);
					return user && !user.deleted
						? {
								userId,
								email: await findWorkspaceEmail(ctx, user),
								name: `${user.firstName} ${user.lastName}`.trim(),
							}
						: null;
				}),
			)
		).filter((user) => user !== null);
		return {
			job,
			period,
			application: application && {
				...application,
				reviewedGroup: await findOfferedGroup(ctx, application),
			},
			interview,
			delivery,
			selectedInterviewers: people.filter((person) => selectedIds.includes(person.userId)),
			applicant:
				application && applicantUser
					? {
							userId: application.userId,
							email: applicantUser.email,
							name: `${applicantUser.firstName} ${applicantUser.lastName}`.trim(),
						}
					: null,
			interviewers: people.filter((person) => interviewerIds.includes(person.userId)),
			calendarOwner: people.find((person) => person.userId === interview?.calendarOwnerId) ?? null,
		};
	},
});

export const isOperationCurrent = internalQuery({
	args: { operation: operationValidator },
	handler: async (ctx, { operation }) => {
		const resources = await loadCurrentResources(ctx, operation);
		if (operation.recipient && resources?.application)
			checkRecipient(operation, await ctx.db.get(resources.application.userId));
		return resources !== null;
	},
});

export const holdChangedRecipient = internalMutation({
	args: { operation: operationValidator, emailKey: v.string() },
	handler: async (ctx, { operation, emailKey }) => {
		if (!operation.recipient && operation.kind !== "cancel_interview") return false;
		const resources = await loadCurrentResources(ctx, operation);
		if (!resources?.application) return false;
		const { application, period } = resources;
		if (matchesRecipient(await ctx.db.get(application.userId), operation.recipient)) return false;
		const queued = await ctx.db
			.query("admissionDeliveries")
			.withIndex("by_idempotencyKey", (q) => q.eq("idempotencyKey", emailKey))
			.unique();
		if (queued) return false;
		const decision = operation.kind === "send_decision";
		if (decision)
			await ctx.db.patch(application._id, {
				decisionQueuedAt: undefined,
				decisionRevision: application.decisionRevision + 1,
				revision: application.revision + 1,
			});
		const message = decision ? "Et svar" : "En avlysning av et intervju";
		const followUp = decision
			? "Kontroller mottakeren og send svaret på nytt"
			: "Kontroller mottakeren og gi søkeren beskjed";
		await enqueueSystemMessage(ctx, {
			channel: SYSTEM_ALERTS_CHANNEL,
			text: `${message} i ${period.title} er ikke sendt på e-post fordi søkerens e-postadresse er endret eller ikke bekreftet. <${getBifrostOrigin()}${ADMISSIONS_PATH}|${followUp}>.`,
			clientMsgId: `admissions-recipient-changed:${operation.idempotencyKey}`,
		});
		return true;
	},
});

export const reserveCalendarEvent = internalMutation({
	args: { operation: operationValidator, eventId: v.string(), ownerId: v.id("users") },
	handler: async (ctx, { operation, eventId, ownerId }) => {
		if (operation.kind !== "publish") return false;
		const resources = await loadCurrentResources(ctx, operation);
		if (!resources?.interview) return false;
		await ctx.db.patch(resources.interview._id, {
			calendarEventId: eventId,
			calendarOwnerId: ownerId,
		});
		return true;
	},
});

export const completeDelivery = internalMutation({
	args: {
		operation: operationValidator,
		calendarEventId: v.optional(v.string()),
		calendarOwnerId: v.optional(v.id("users")),
	},
	handler: async (ctx, { operation: job, calendarEventId, calendarOwnerId }) => {
		const resources = await loadCurrentResources(ctx, job);
		if (!resources) return { stale: true };
		if (job.kind === "publish" && resources.interview)
			await completePublication(ctx, resources.interview, calendarEventId, calendarOwnerId);
		if (job.kind === "cancel_interview" && job.withdrawal && resources.interview)
			await ctx.db.patch(resources.interview._id, {
				status: "discarded",
				calendarEventId: undefined,
				calendarOwnerId: undefined,
			});
		if (job.kind === "send_decision" && resources.application)
			await completeDecision(ctx, resources.application, resources.period);
		return { stale: false };
	},
});

export const reportFailure = internalMutation({
	args: { operation: operationValidator },
	handler: async (ctx, { operation: job }) => {
		const resources = await loadCurrentResources(ctx, job);
		if (!resources) return;
		const { period, interview } = resources;
		await enqueueSystemMessage(ctx, {
			channel: SYSTEM_ALERTS_CHANNEL,
			text: `Opptaket trenger oppfølging. Alle forsøk er brukt opp for ${period?.title ?? job.periodId} (${job.periodId}). ${describeExhaustedResource(job, period, interview)}. Sjekk status i Bifrost og fullfør oppryddingen manuelt ved behov.`,
			clientMsgId: `admissions-integration-exhausted:${job.idempotencyKey}`,
		});
	},
});

export const calendarAccess = internalQuery({
	args: { periodId: v.id("admissionPeriods"), interviewerId: v.id("users") },
	handler: async (ctx, { periodId, interviewerId }) => {
		await requireRole(ctx, adminRoles);
		const period = await ctx.db.get(periodId);
		if (!period || period.status === "closing") throw new ConvexError("Fant ikke opptaksperioden.");
		const interviewer = period.interviewers.find((item) => item.userId === interviewerId);
		if (!interviewer || !(await hasUserRole(ctx, interviewerId, internalRoles)))
			throw new ConvexError("Intervjueren er ikke valgt i denne perioden.");
		const user = await ctx.db.get(interviewerId);
		return { period, interviewer, email: user ? await findWorkspaceEmail(ctx, user) : "" };
	},
});

const MAX_MANAGED_SLACK_MEMBERS = 1000;

export const saveSlackManagedMembers = internalMutation({
	args: {
		periodId: v.id("admissionPeriods"),
		expectedRevision: v.number(),
		memberIds: v.array(v.string()),
	},
	handler: async (ctx, { periodId, expectedRevision, memberIds }) => {
		const members = [...new Set(memberIds)];
		if (members.length > MAX_MANAGED_SLACK_MEMBERS || members.some((member) => !member))
			throw new ConvexError("Medlemslisten for opptakskanalen er ugyldig.");
		const period = await ctx.db.get(periodId);
		if (
			!period ||
			period.deletedAt !== undefined ||
			(period.status !== "closing" && period.revision !== expectedRevision)
		)
			throw new ConvexError("Opptaket ble endret mens Slack-kanalen ble oppdatert.");
		await ctx.db.patch(periodId, { slackManagedMemberIds: members });
	},
});

export const purgeBatch = internalMutation({
	args: { periodId: v.id("admissionPeriods") },
	handler: async (ctx, { periodId }) => {
		const period = await ctx.db.get(periodId);
		if (period?.status !== "closing" || period.deletedAt !== undefined) return false;
		return await purgeRecordsBatch(ctx, periodId);
	},
});

export const notifyDeadline = internalMutation({
	args: {},
	handler: async (ctx) => {
		const period = await findCurrentPeriod(ctx);
		if (period) await notifyApplicationDeadline(ctx, period);
	},
});
export const closeExpiredPeriod = internalMutation({
	args: { periodId: v.id("admissionPeriods") },
	handler: async (ctx, { periodId }) => {
		const period = await ctx.db.get(periodId);
		if (!period || period.deletedAt !== undefined || Date.now() < period.retentionAt) return false;
		if (period.status === "closing") return await finishClose(ctx, period);
		await beginClose(ctx, period, true, `retention:${periodId}`);
		return true;
	},
});

export const expireOffer = internalMutation({
	args: {
		applicationId: v.id("admissionApplications"),
		decisionRevision: v.number(),
	},
	handler: async (ctx, { applicationId, decisionRevision }) => {
		const application = await ctx.db.get(applicationId);
		if (
			!application ||
			application.decisionRevision !== decisionRevision ||
			application.offerStatus !== "pending" ||
			application.offerDeadline === undefined ||
			application.offerDeadline > Date.now()
		)
			return false;
		await ctx.db.patch(applicationId, {
			offerStatus: "expired",
			revision: application.revision + 1,
		});
		return true;
	},
});

async function completePublication(
	ctx: MutationCtx,
	interview: Doc<"admissionInterviews">,
	calendarEventId: string | undefined,
	calendarOwnerId: Id<"users"> | undefined,
) {
	await ctx.db.patch(interview._id, {
		calendarEventId: calendarEventId ?? interview.calendarEventId,
		calendarOwnerId: calendarOwnerId ?? interview.calendarOwnerId,
		publishedAt: Date.now(),
	});
	await Promise.all(
		(
			[
				["remind_3d", 3 * 86400000],
				["remind_1d", 86400000],
			] as const
		).map(async ([kind, offset]) => {
			const dueAt = interview.startAt - offset;
			if (dueAt > Date.now())
				await startDelivery(ctx, {
					kind,
					periodId: interview.periodId,
					applicationId: interview.applicationId,
					interviewId: interview._id,
					revision: interview.revision,
					idempotencyKey: `${kind}:${interview._id}:${interview.revision}`,
					dueAt,
				});
		}),
	);
}

async function completeDecision(
	ctx: MutationCtx,
	application: Doc<"admissionApplications">,
	currentPeriod: Doc<"admissionPeriods">,
) {
	if (application.decisionSentAt) return;
	const decisionSentAt = Date.now();
	let offerDeadline: number | undefined;
	let offerStatus: Doc<"admissionApplications">["offerStatus"] = "none";
	if (application.decision === "accepted") {
		offerDeadline =
			application.offerDeadline ??
			calculateOfferDeadline(decisionSentAt, currentPeriod.retentionAt);
		offerStatus = offerDeadline <= decisionSentAt ? "expired" : "pending";
	}
	await ctx.db.patch(application._id, {
		decisionQueuedAt: undefined,
		decisionSentAt: offerStatus === "expired" ? undefined : decisionSentAt,
		offerStatus,
		offerDeadline,
		revision: application.revision + 1,
	});
	if (offerStatus === "pending" && offerDeadline !== undefined)
		await ctx.scheduler.runAt(offerDeadline, internal.admissions.internal.expireOffer, {
			applicationId: application._id,
			decisionRevision: application.decisionRevision,
		});
}

export const previewContext = internalQuery({
	args: { applicationId: v.id("admissionApplications"), expectedRevision: v.number() },
	handler: async (ctx, { applicationId, expectedRevision }) => {
		const admin = await requireRole(ctx, adminRoles);
		const application = await ctx.db.get(applicationId);
		if (application?.status !== "submitted" || application.revision !== expectedRevision)
			throw new ConvexError("Søknaden er endret. Kontroller mottakeren på nytt.");
		const period = await ctx.db.get(application.periodId);
		if (!period || period.status === "closing") throw new ConvexError("Opptaket er stengt.");
		const applicant = await ctx.db.get(application.userId);
		if (!applicant || applicant.deleted || !applicant.email)
			throw new ConvexError("Søkeren mangler e-postadresse.");
		const interview = await findCurrentInterview(ctx, applicationId);
		return {
			adminEmail: admin.email,
			recipient: applicant.email,
			applicantName: `${applicant.firstName} ${applicant.lastName}`.trim(),
			periodTitle: period.title,
			application: {
				decision: application.decision,
				reviewedWorkspaceEmail: application.reviewedWorkspaceEmail,
				reviewedGroup: await findOfferedGroup(ctx, application),
				offerDeadline:
					application.offerDeadline ??
					calculateOfferDeadline(
						application.decisionAt ?? application._creationTime,
						period.retentionAt,
					),
			},
			interview:
				interview?.status === "scheduled"
					? { startAt: interview.startAt, endAt: interview.endAt, room: interview.room }
					: null,
		};
	},
});

export { isOperationCurrent as operationIsCurrent };
