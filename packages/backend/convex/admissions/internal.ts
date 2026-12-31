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
import { formatFullName } from "../users/names";
import { findOfferedGroup } from "../users/organization/membership";
import { type Operation, startDelivery } from "./delivery/workflow";
import { beginClose, finishClose, purgeBatch as purgeRecordsBatch } from "./lifecycle";
import { notifyApplicationDeadline } from "./notices";
import { findCurrentInterview, findCurrentPeriod } from "./queries";
import { operationValidator } from "./schema";

async function loadOperationContext(ctx: Parameters<typeof requireRole>[0], operation: Operation) {
	const period = await ctx.db.get(operation.periodId);
	if (!period || period.deletedAt !== undefined) return null;
	if (
		period.status === "closing" &&
		!["archive_channel", "cancel_interview", "offer_declined"].includes(operation.kind)
	)
		return null;
	const application = operation.applicationId ? await ctx.db.get(operation.applicationId) : null;
	const interview = operation.interviewId ? await ctx.db.get(operation.interviewId) : null;
	const delivery = operation.deliveryId ? await ctx.db.get(operation.deliveryId) : null;
	const isScheduled =
		interview?.status === "scheduled" && interview.revision === operation.revision;
	const isReminderDue =
		isScheduled &&
		interview?.publishedAt !== undefined &&
		application?.status === "submitted" &&
		application.decisionSentAt === undefined;
	const isDecisionCurrent = application?.decisionRevision === operation.revision;
	const isCurrentByKind = {
		archive_channel: period.status === "closing",
		sync_channel: period.status !== "closing",
		cancel_interview:
			interview?.status === "cancelled" && interview.revision === operation.revision,
		delivery_failure:
			delivery?.periodId === operation.periodId &&
			isEmailDeliveryFailure(delivery.status) &&
			operation.idempotencyKey === `delivery-failure:${delivery._id}:${delivery.status}`,
		publish:
			isScheduled &&
			application?.status === "submitted" &&
			application.decisionSentAt === undefined &&
			(operation.rescheduled === true || isAwaitingInterview(application)),
		remind_3d: isReminderDue,
		remind_1d: isReminderDue,
		send_decision: isDecisionCurrent && application?.decisionQueuedAt !== undefined,
		offer_declined: isDecisionCurrent && application?.offerStatus === "declined",
	}[operation.kind];
	return isCurrentByKind ? { period, application, interview, delivery } : null;
}

function describeExhaustedResource(
	operation: Operation,
	period: Doc<"admissionPeriods"> | null,
	interview: Doc<"admissionInterviews"> | null,
) {
	if (operation.kind === "cancel_interview" || operation.kind === "publish") {
		if (interview?.calendarEventId)
			return `Hendelse i Google Kalender ${interview.calendarEventId}`;
		return `Intervju i Google Kalender ${operation.interviewId ?? "ukjent"}. Søk i delte metadata etter navetAdmissionsInterviewId=${operation.interviewId ?? "ukjent"} og navetAdmissionsPeriodId=${operation.periodId}`;
	}
	if (
		operation.kind === "send_decision" ||
		operation.kind === "remind_3d" ||
		operation.kind === "remind_1d"
	)
		return `E-post ${operation.idempotencyKey}`;
	if (!period) return `Slack-kanal eid av admissions:${operation.periodId}`;
	const names = listAdmissionsChannelAliases(period.applicationStartAt, period._id);
	return `Slack-kanal ${names.join(" eller ")}, eier admissions:${period._id}`;
}

function isRecipientMatch(user: Doc<"users"> | null, recipient: string | undefined) {
	return Boolean(user?.email) && !user?.deleted && user?.email === recipient;
}

export function requireRecipient(user: Doc<"users"> | null, recipient: string | undefined) {
	if (!isRecipientMatch(user, recipient))
		throw new ConvexError("Mottakeren er endret. Kontroller e-postadressen før utsending.");
}

function checkRecipient(operation: Operation, user: Doc<"users"> | null) {
	if (operation.recipient && operation.kind === "publish")
		requireRecipient(user, operation.recipient);
}

export const deliveryContext = internalQuery({
	args: { operation: operationValidator },
	handler: async (ctx, { operation }) => {
		const operationContext = await loadOperationContext(ctx, operation);
		if (!operationContext) return null;
		const { period, application, interview, delivery } = operationContext;
		const applicantUser = application ? await ctx.db.get(application.userId) : null;
		checkRecipient(operation, applicantUser);
		const interviewerIds =
			operation.kind === "sync_channel"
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
								name: formatFullName(user),
							}
						: null;
				}),
			)
		).filter((user) => user !== null);
		return {
			job: operation,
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
							name: formatFullName(applicantUser),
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
		const operationContext = await loadOperationContext(ctx, operation);
		if (operation.recipient && operationContext?.application)
			checkRecipient(operation, await ctx.db.get(operationContext.application.userId));
		return operationContext !== null;
	},
});

export const holdChangedRecipient = internalMutation({
	args: { operation: operationValidator, emailKey: v.string() },
	handler: async (ctx, { operation, emailKey }) => {
		if (!operation.recipient && operation.kind !== "cancel_interview") return false;
		const operationContext = await loadOperationContext(ctx, operation);
		if (!operationContext?.application) return false;
		const { application, period } = operationContext;
		if (isRecipientMatch(await ctx.db.get(application.userId), operation.recipient)) return false;
		const queued = await ctx.db
			.query("admissionDeliveries")
			.withIndex("by_idempotencyKey", (q) => q.eq("idempotencyKey", emailKey))
			.unique();
		if (queued) return false;
		const isDecision = operation.kind === "send_decision";
		if (isDecision)
			await ctx.db.patch(application._id, {
				decisionQueuedAt: undefined,
				decisionRevision: application.decisionRevision + 1,
				revision: application.revision + 1,
			});
		const message = isDecision ? "Et svar" : "En avlysning av et intervju";
		const followUp = isDecision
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
		const operationContext = await loadOperationContext(ctx, operation);
		if (!operationContext?.interview) return false;
		await ctx.db.patch(operationContext.interview._id, {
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
	handler: async (ctx, { operation, calendarEventId, calendarOwnerId }) => {
		const operationContext = await loadOperationContext(ctx, operation);
		if (!operationContext) return { stale: true };
		if (operation.kind === "publish" && operationContext.interview)
			await completePublication(ctx, operationContext.interview, calendarEventId, calendarOwnerId);
		if (operation.kind === "cancel_interview" && operation.withdrawal && operationContext.interview)
			await ctx.db.patch(operationContext.interview._id, {
				status: "discarded",
				calendarEventId: undefined,
				calendarOwnerId: undefined,
			});
		if (operation.kind === "send_decision" && operationContext.application)
			await completeDecision(ctx, operationContext.application, operationContext.period);
		return { stale: false };
	},
});

export const reportFailure = internalMutation({
	args: { operation: operationValidator },
	handler: async (ctx, { operation }) => {
		const operationContext = await loadOperationContext(ctx, operation);
		if (!operationContext) return;
		const { period, interview } = operationContext;
		await enqueueSystemMessage(ctx, {
			channel: SYSTEM_ALERTS_CHANNEL,
			text: `Opptaket trenger oppfølging. Alle forsøk er brukt opp for ${period?.title ?? operation.periodId} (${operation.periodId}). ${describeExhaustedResource(operation, period, interview)}. Sjekk status i Bifrost og fullfør oppryddingen manuelt ved behov.`,
			clientMsgId: `admissions-integration-exhausted:${operation.idempotencyKey}`,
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
			applicantName: formatFullName(applicant),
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
