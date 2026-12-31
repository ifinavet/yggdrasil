import { maskEmail } from "@workspace/shared/companies/billing-address";
import { COMPANY_CONTACT_EMAIL } from "@workspace/shared/constants/contact";
import {
	type ApplicationForm,
	applicationFormSchema,
	getStudentCapIssue,
	MISSING_PRODUCT_MESSAGE,
} from "@workspace/shared/semester/application";
import { createConfirmEmail } from "@workspace/shared/semester/confirm-email";
import { formatOrderAlert } from "@workspace/shared/slack/alerts";
import { SYSTEM_ALERTS_CHANNEL } from "@workspace/shared/slack/channels";
import { getOsloDay } from "@workspace/shared/time";
import { ConvexError, type Infer, v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import {
	linkBilling,
	requireBillingAddress,
	resolveBilling,
	resolvedBilling,
} from "../../companies/billingAddresses";
import { deleteUnreferencedLogo } from "../../companies/logos";
import { requireCompanyProfile } from "../../companies/newCompany";
import { openUpdateRequest, sanitizeCompanyChanges } from "../../companies/updateRequests";
import { purge, withDeleted } from "../../deletions/database";
import {
	type DatabaseReader,
	internalMutation,
	type MutationCtx,
	mutation,
	type QueryCtx,
	query,
} from "../../functions";
import { NAVET_SENDER } from "../../lib/emailAddress";
import {
	buildClosedLinkStates,
	buildConfirmationFields,
	getConfirmationState,
	isValidEmailToken,
} from "../../lib/emailConfirmation";
import { getBifrostOrigin } from "../../lib/origins";
import { hashLinkToken } from "../../lib/tokens";
import { parseOrThrow } from "../../lib/validators";
import { sendCompanyEmail } from "../../mail/company";
import { removeEmail } from "../../mail/erasure";
import { requireProduct } from "../../products/helpers";
import { logApplicationActivity } from "../applicationLifecycle";
import { CONSENT_VERSION, FORM_VERSION } from "../rules";
import { applicationForm, brregSnapshotAtSubmission, venue, wantsToUseEscape } from "../schema";
import { isAcceptingApplications, listSemesterDates } from "../semesters/helper";
import { findCompanyProfile } from "./helper";

const MISSING_COMPANY_PROFILE =
	"Bedriften mangler visningsnavn, beskrivelse eller logo. Last inn siden på nytt, og velg bedriften igjen.";

export function parseApplicationForm(form: unknown): ApplicationForm {
	return parseOrThrow(applicationFormSchema, form, "Søknaden er ugyldig.");
}

async function findRefusalReason(
	ctx: QueryCtx,
	semester: Doc<"semesters"> | null,
	dates: readonly string[],
	day: string,
): Promise<string | null> {
	if (semester?.status !== "open") return "Søknadene er stengt.";
	if (!isAcceptingApplications(semester, day)) return "Søknadsfristen har gått ut.";
	const openDates = new Set(
		(await listSemesterDates(ctx, semester._id))
			.filter((date) => date.closedLabel === undefined)
			.map((date) => date.date),
	);
	if (!dates.every((date) => openDates.has(date))) {
		return "Én eller flere av datoene er ikke åpne lenger. Last inn siden på nytt.";
	}
	return null;
}

async function addConfirmation(
	ctx: MutationCtx,
	pendingId: Id<"pendingCompanyApplications">,
	token: string,
) {
	const fields = await buildConfirmationFields(token, Date.now());
	await ctx.db.insert("companyApplicationConfirmations", { pendingId, ...fields });
	await ctx.scheduler.runAt(
		fields.expiresAt,
		internal.semesterPlanning.applications.confirmation.purgeExpiredConfirmations,
		{ pendingId },
	);
}

const emailRecipient = v.union(
	v.null(),
	v.object({
		email: v.string(),
		companyName: v.string(),
		subject: v.string(),
		paragraphs: v.array(v.string()),
	}),
);

async function buildConfirmEmail(
	ctx: MutationCtx,
	semesterId: Id<"semesters">,
	email: string,
	companyName: string,
) {
	const semester = await ctx.db.get(semesterId);
	return { email, companyName, ...createConfirmEmail(semester, companyName) };
}

async function deleteFormLogos(
	ctx: MutationCtx,
	{ form }: Pick<Doc<"pendingCompanyApplications">, "form">,
) {
	await deleteUnreferencedLogo(ctx, form.newCompany?.logo);
	await deleteUnreferencedLogo(ctx, form.companyChanges?.logo);
}

export const savePendingApplication = internalMutation({
	args: {
		semesterId: v.id("semesters"),
		form: applicationForm,
		submissionId: v.string(),
		registry: brregSnapshotAtSubmission,
		token: v.string(),
	},
	returns: emailRecipient,
	handler: async (ctx, { semesterId, form, submissionId, registry, token }) => {
		const received = await ctx.db
			.query("companyApplications")
			.withIndex("by_submissionId", (q) => q.eq("submissionId", submissionId))
			.first();
		if (received) return null;

		const pendingSubmission = await ctx.db
			.query("pendingCompanyApplications")
			.withIndex("by_submissionId", (q) => q.eq("submissionId", submissionId))
			.unique();
		if (pendingSubmission?.applicationId) return null;

		const parsedForm = parseApplicationForm(form);
		const now = Date.now();
		const refusalReason = await findRefusalReason(
			ctx,
			await ctx.db.get(semesterId),
			parsedForm.availableDates,
			getOsloDay(now),
		);
		if (refusalReason) throw new ConvexError(refusalReason);

		const product = form.productId ? await ctx.db.get(form.productId) : null;
		if (!product?.active || product.category !== "event" || product.unitPriceOre === undefined) {
			throw new ConvexError(MISSING_PRODUCT_MESSAGE);
		}
		const capIssue = getStudentCapIssue(product, parsedForm.maxStudents);
		if (capIssue) throw new ConvexError(capIssue);

		const company = await findCompanyProfile(ctx, parsedForm);
		if (!company && !parsedForm.newCompany) throw new ConvexError(MISSING_COMPANY_PROFILE);
		const newCompany =
			parsedForm.newCompany && (await requireCompanyProfile(ctx, parsedForm.newCompany));
		const companyChanges = await sanitizeCompanyChanges(ctx, parsedForm.companyChanges);

		const { addressId } = form.billing;
		if (addressId) await requireBillingAddress(ctx, company?._id, addressId);
		const answers = {
			semesterId,
			form: {
				...parsedForm,
				newCompany,
				companyChanges,
				productId: product._id,
				billing: { ...parsedForm.billing, addressId },
			},
			registry,
			submittedAt: now,
			productPriceOre: product.unitPriceOre,
		};
		let pendingId: Id<"pendingCompanyApplications">;
		if (pendingSubmission) {
			if (pendingSubmission.form.contact.email !== parsedForm.contact.email) {
				await eraseConfirmations(ctx, pendingSubmission._id);
			}
			await ctx.db.patch(pendingSubmission._id, answers);
			await deleteFormLogos(ctx, pendingSubmission);
			pendingId = pendingSubmission._id;
		} else {
			pendingId = await ctx.db.insert("pendingCompanyApplications", { submissionId, ...answers });
		}
		await addConfirmation(ctx, pendingId, token);
		return await buildConfirmEmail(ctx, semesterId, parsedForm.contact.email, registry.name);
	},
});

export function listConfirmations(db: DatabaseReader, pendingId: Id<"pendingCompanyApplications">) {
	return db
		.query("companyApplicationConfirmations")
		.withIndex("by_pendingId", (q) => q.eq("pendingId", pendingId))
		.collect();
}

async function eraseConfirmations(
	ctx: MutationCtx,
	pendingId: Id<"pendingCompanyApplications">,
	isUnexpiredKept = false,
): Promise<boolean> {
	const now = Date.now();
	const confirmations = await listConfirmations(withDeleted(ctx), pendingId);
	if (isUnexpiredKept && confirmations.some((confirmation) => confirmation.expiresAt > now)) {
		return false;
	}
	const pendingApplication = await withDeleted(ctx).get(pendingId);
	for (const { _id, emailId } of confirmations) {
		if (emailId && !pendingApplication?.applicationId) await removeEmail(ctx, emailId);
		await purge(ctx, _id);
	}
	return true;
}

export const addConfirmationToken = internalMutation({
	args: { submissionId: v.string(), token: v.string() },
	returns: emailRecipient,
	handler: async (ctx, { submissionId, token }) => {
		const pendingApplication = await ctx.db
			.query("pendingCompanyApplications")
			.withIndex("by_submissionId", (q) => q.eq("submissionId", submissionId))
			.unique();
		if (!pendingApplication || pendingApplication.applicationId) return null;
		await addConfirmation(ctx, pendingApplication._id, token);
		return await buildConfirmEmail(
			ctx,
			pendingApplication.semesterId,
			pendingApplication.form.contact.email,
			pendingApplication.registry.name,
		);
	},
});

async function findConfirmation(ctx: QueryCtx, token: string) {
	const tokenHash = await hashLinkToken(token);
	return await ctx.db
		.query("companyApplicationConfirmations")
		.withIndex("by_tokenHash", (q) => q.eq("tokenHash", tokenHash))
		.unique();
}

export const sendConfirmation = internalMutation({
	args: { token: v.string(), subject: v.string(), html: v.string() },
	returns: v.null(),
	handler: async (ctx, { token, ...content }) => {
		const confirmation = await findConfirmation(ctx, token);
		const pendingApplication = confirmation && (await ctx.db.get(confirmation.pendingId));
		if (!pendingApplication) return;
		const { emailId } = await sendCompanyEmail(ctx, {
			...content,
			from: NAVET_SENDER,
			replyTo: [COMPANY_CONTACT_EMAIL],
			companyId: (await findCompanyProfile(ctx, pendingApplication.form))?._id,
			to: pendingApplication.form.contact.email,
			idempotencyKey: `application-confirmation:${confirmation._id}`,
		});
		await ctx.db.patch(confirmation._id, { emailId });
	},
});

async function resolveConfirmationLink(ctx: QueryCtx, token: string, now: number) {
	if (!isValidEmailToken(token)) return { state: "invalid" as const };
	const confirmation = await findConfirmation(ctx, token);
	const pendingApplication = confirmation ? await ctx.db.get(confirmation.pendingId) : null;
	if (!confirmation || !pendingApplication) return { state: "invalid" as const };
	if (getConfirmationState(confirmation, now) === "expired") return { state: "expired" as const };
	if (pendingApplication.applicationId)
		return { state: "confirmed" as const, pending: pendingApplication };
	return { state: "pending" as const, confirmation, pending: pendingApplication };
}

const receipt = v.object({
	company: v.object({ name: v.string(), orgNumber: v.string() }),
	productId: v.id("products"),
	minStudents: v.number(),
	maxStudents: v.number(),
	availableDates: v.array(v.string()),
	venue,
	wantsToUseEscape,
	billing: resolvedBilling,
	applicationDeadline: v.optional(v.string()),
	late: v.boolean(),
});

export type ApplicationReceipt = Infer<typeof receipt>;

async function buildReceipt(
	ctx: QueryCtx,
	pendingApplication: Doc<"pendingCompanyApplications">,
): Promise<ApplicationReceipt> {
	const { form } = pendingApplication;
	const semester = await ctx.db.get(pendingApplication.semesterId);
	const deadline = semester?.applicationDeadline;
	const billing = await resolveBilling(ctx, form.billing);
	return {
		company: { name: pendingApplication.registry.name, orgNumber: form.orgNumber },
		productId: form.productId,
		minStudents: form.minStudents,
		maxStudents: form.maxStudents,
		availableDates: form.availableDates,
		venue: form.venue,
		wantsToUseEscape: form.wantsToUseEscape,
		billing:
			form.billing.addressId && billing.email
				? { ...billing, email: maskEmail(billing.email) }
				: billing,
		applicationDeadline: deadline,
		late: deadline !== undefined && getOsloDay(pendingApplication.submittedAt) > deadline,
	};
}

const closedLink = buildClosedLinkStates(receipt);

export const link = query({
	args: { token: v.string() },
	returns: v.union(v.object({ state: v.literal("pending") }), ...closedLink),
	handler: async (ctx, { token }) => {
		const link = await resolveConfirmationLink(ctx, token, Date.now());
		if (link.state === "confirmed") {
			return { state: link.state, receipt: await buildReceipt(ctx, link.pending) };
		}
		return { state: link.state };
	},
});

export const confirm = mutation({
	args: { token: v.string() },
	returns: v.union(...closedLink, v.object({ state: v.literal("refused"), message: v.string() })),
	handler: async (ctx, { token }) => {
		const now = Date.now();
		const link = await resolveConfirmationLink(ctx, token, now);
		if (link.state === "expired" || link.state === "invalid") return { state: link.state };
		if (link.state === "pending") {
			const { confirmation, pending: pendingApplication } = link;
			const refusalReason = await findRefusalReason(
				ctx,
				await ctx.db.get(pendingApplication.semesterId),
				pendingApplication.form.availableDates,
				getOsloDay(pendingApplication.submittedAt),
			);
			if (refusalReason) return { state: "refused" as const, message: refusalReason };

			const applicationId = await receiveApplication(ctx, pendingApplication, now);
			await ctx.db.patch(confirmation._id, { usedAt: now });
			await ctx.db.patch(pendingApplication._id, { applicationId });
		}
		return { state: "confirmed" as const, receipt: await buildReceipt(ctx, link.pending) };
	},
});

async function receiveApplication(
	ctx: MutationCtx,
	pendingApplication: Doc<"pendingCompanyApplications">,
	now: number,
): Promise<Id<"companyApplications">> {
	const { consent, billing, companyChanges, ...answers } = pendingApplication.form;
	const product = await requireProduct(ctx, answers.productId);
	const company = await findCompanyProfile(ctx, answers);
	const applicationId = await ctx.db.insert("companyApplications", {
		...answers,
		newCompany: company ? undefined : answers.newCompany,
		companyId: company?._id,
		semesterId: pendingApplication.semesterId,
		submissionId: pendingApplication.submissionId,
		formVersion: FORM_VERSION,
		registry: pendingApplication.registry,
		billing: await linkBilling(ctx, company?._id, billing, billing.addressId),
		consent: { version: CONSENT_VERSION, consentedAt: now },
		submittedAt: pendingApplication.submittedAt,
		productPriceOre: pendingApplication.productPriceOre,
		status: "applied",
	});

	if (company && companyChanges) {
		await openUpdateRequest(ctx, { applicationId }, company._id, companyChanges);
	}
	await logApplicationActivity(ctx, applicationId, "submitted", { type: "company" });
	const companyName = pendingApplication.registry.name;
	await ctx.scheduler.runAfter(0, internal.iam.notifications.sendMessage, {
		channel: SYSTEM_ALERTS_CHANNEL,
		clientMsgId: `bedpres-order-${applicationId}`,
		text: formatOrderAlert({
			company: companyName,
			type: product.name,
			title: `${product.name} med ${companyName}`,
			additionalNotes: [answers.description.trim(), answers.additionalInfo?.trim()]
				.filter(Boolean)
				.join("\n"),
			estimatedRevenueOre: pendingApplication.productPriceOre,
			url: `${getBifrostOrigin()}/semesterplan/soknad/${applicationId}`,
		}),
	});
	return applicationId;
}

async function countUnconfirmedApplication(ctx: MutationCtx, semesterId: Id<"semesters">) {
	const semester = await ctx.db.get(semesterId);
	if (!semester) return;
	await ctx.db.patch(semesterId, {
		unconfirmedApplicationCount: (semester.unconfirmedApplicationCount ?? 0) + 1,
	});
}

export const purgeExpiredConfirmations = internalMutation({
	args: { pendingId: v.id("pendingCompanyApplications") },
	returns: v.null(),
	handler: async (ctx, { pendingId }) => {
		const isErased = await eraseConfirmations(ctx, pendingId, true);
		const pendingApplication = isErased ? await withDeleted(ctx).get(pendingId) : null;
		if (pendingApplication) {
			if (!pendingApplication.applicationId)
				await countUnconfirmedApplication(ctx, pendingApplication.semesterId);
			await purge(ctx, pendingId);
			await deleteFormLogos(ctx, pendingApplication);
		}
		return null;
	},
});

export { purgeExpiredConfirmations as purgeExpired, savePendingApplication as savePending };
