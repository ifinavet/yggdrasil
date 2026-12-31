import {
	AGE_BY_ALCOHOL,
	buildPlanningFormSchema,
	isValidContactEmail,
	type PlanningAnswers,
} from "@workspace/shared/events/planning";
import { getEmailDomain } from "@workspace/shared/iam";
import {
	convertOsloDateTime,
	DATE_PATTERNS,
	formatOsloDate,
	getOsloDay,
} from "@workspace/shared/time";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import { listContacts } from "../../companies/contacts";
import { findCompanyLogoUrl } from "../../companies/helper";
import type { MutationCtx, QueryCtx } from "../../functions";
import { findContactEmail } from "../../iam/accounts";
import { sanitizeRichText } from "../../jobListingOrders/sanitize";
import { formatEmailAddress, NAVET_SENDER } from "../../lib/emailAddress";
import { isValidEmailToken } from "../../lib/emailConfirmation";
import { hashLinkToken } from "../../lib/tokens";
import { parseOrThrow } from "../../lib/validators";
import { findProduct } from "../../products/helpers";
import { findCompanyProfile } from "../../semesterPlanning/applications/helper";
import { loadHeldPosition } from "../../users/organization/heldPosition";
import { findInternalByUser } from "../../users/organization/helper";
import { getOrganizers } from "../queries";

export const UNAVAILABLE_EVENT_MESSAGE = "Arrangementet er avsluttet eller utilgjengelig.";
export function findEventPlanning(ctx: QueryCtx, eventId: Id<"events">) {
	return ctx.db
		.query("eventPlanning")
		.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
		.unique();
}
export async function requireEvent(ctx: QueryCtx, id: Id<"events">, now?: number) {
	const event = await ctx.db.get(id);
	if (!event || event.externalEvent || (now !== undefined && event.eventStart <= now))
		throw new ConvexError(UNAVAILABLE_EVENT_MESSAGE);
	return event;
}
export async function requireReadySubmission(
	ctx: MutationCtx,
	submissionId: Id<"eventPlanningSubmissions">,
	revision: number,
	supersededMessage: string,
) {
	const submission = await ctx.db.get(submissionId);
	if (submission?.status !== "ready" || submission.revision !== revision)
		throw new ConvexError("Svarene har endret seg. Åpne gjennomgangen på nytt.");
	const planning = await ctx.db.get(submission.planningId);
	if (
		planning?.status !== "invited" ||
		planning.generation !== submission.generation ||
		planning.latestSubmissionId !== submissionId
	)
		throw new ConvexError(supersededMessage);
	const event = await requireEvent(ctx, planning.eventId, Date.now());
	if (event.hostingCompany !== planning.companyId)
		throw new ConvexError("Bedriften er endret. Klargjør en ny invitasjon.");
	return { submission, planning, event };
}
export function serializeEventSnapshot(event: Doc<"events">) {
	return JSON.stringify([
		event.title,
		event.teaser,
		event.description,
		event.eventStart,
		event.registrationOpens,
		event.participationLimit,
		event.location,
		event.foodItem ?? null,
		event.language,
		event.ageRestriction,
		event.hostingCompany,
		event.product ?? null,
		event.published,
	]);
}
export async function getSender(ctx: QueryCtx, eventId: Id<"events">) {
	const organizers = await getOrganizers(ctx, eventId);
	const contacts = await Promise.all(
		organizers.map(async (organizer) => ({
			...organizer,
			email: await findContactEmail(ctx, organizer.userId, organizer.email),
		})),
	);
	const leadOrganizer = contacts.find((o) => o.role === "hovedansvarlig");
	const internal = leadOrganizer ? await findInternalByUser(ctx, leadOrganizer.userId) : null;
	const position = internal && (await loadHeldPosition(ctx, internal));
	const verifiedDomain = process.env.PLANNING_VERIFIED_SENDER_DOMAIN?.trim().toLowerCase();
	const isSenderVerified =
		leadOrganizer && verifiedDomain && getEmailDomain(leadOrganizer.email) === verifiedDomain;
	return {
		from: isSenderVerified
			? formatEmailAddress(leadOrganizer.name, leadOrganizer.email)
			: NAVET_SENDER,
		cc: [...new Set(contacts.map((o) => o.email).filter(Boolean))],
		replyTo: leadOrganizer?.email ? [leadOrganizer.email] : [],
		signature: leadOrganizer
			? `${leadOrganizer.name}\n${position?.name ?? "Kontaktperson"} - Navet\n${leadOrganizer.email}`
			: "",
		complete:
			!!leadOrganizer &&
			contacts.length >= 2 &&
			contacts.every((o) => isValidContactEmail(o.email)),
		mainEmail: leadOrganizer?.email ?? "",
		contacts: contacts.map(({ name, email, role }) => ({ name, email, role })),
	};
}
async function findHostApplication(ctx: QueryCtx, event: Doc<"events">) {
	const application = await ctx.db
		.query("companyApplications")
		.withIndex("by_eventId", (q) => q.eq("eventId", event._id))
		.first();
	const applicant = application && (await findCompanyProfile(ctx, application));
	return applicant?._id === event.hostingCompany ? application : null;
}
export async function buildInitialPlanning(ctx: QueryCtx, event: Doc<"events">) {
	const [application, sender, foodItem, contacts] = await Promise.all([
		findHostApplication(ctx, event),
		getSender(ctx, event._id),
		event.foodItem ? ctx.db.get(event.foodItem) : null,
		listContacts(ctx, event.hostingCompany),
	]);
	const contact = application?.contact ?? (contacts.length === 1 ? contacts[0] : undefined);
	const assignedProduct =
		event.product && !event.productGuessed ? await ctx.db.get(event.product.productId) : null;
	const eventProduct = assignedProduct?.category === "event" ? assignedProduct : null;
	const product = application ? await findProduct(ctx, application) : eventProduct;
	const stripPlaceholder = (value: string) => (value === "Mer info kommer" ? "" : value);
	let venue: PlanningAnswers["venue"] = "unsure";
	if (application?.wantsToUseEscape === "yes") venue = "escape";
	else if (application?.venue === "campus") venue = "campus";
	else if (application?.venue === "own_premises") venue = "own";
	let foodAndDrinks: PlanningAnswers["foodAndDrinks"] = "unsure";
	if (application) foodAndDrinks = application.foodAndDrinks ? "yes" : "no";
	const answers: Omit<PlanningAnswers, "requestedProductId"> = {
		title: stripPlaceholder(event.title),
		teaser: stripPlaceholder(event.teaser),
		description: stripPlaceholder(event.description) || application?.description || "",
		capacity: event.participationLimit,
		startTime: "16:15",
		venue,
		location: stripPlaceholder(event.location),
		food: foodItem?.name ?? "",
		foodAndDrinks,
		foodPurchasedBy: application?.foodPurchasedBy ?? "undecided",
		alcohol: "unsure",
		ageRestriction: "unsure",
		stand: "unsure",
		standDetails: "",
		language: stripPlaceholder(event.language),
		notes: "",
	};
	return {
		answers,
		contactName: contact?.name ?? "",
		contactEmail: contact?.email ?? "",
		signature: sender.signature,
		productId: product?._id,
	};
}
export async function loadEventPlanning(ctx: QueryCtx, event: Doc<"events">) {
	const planning = await findEventPlanning(ctx, event._id);
	return planning?.companyId === event.hostingCompany
		? planning
		: await buildInitialPlanning(ctx, event);
}
export async function ensurePlanning(ctx: MutationCtx, event: Doc<"events">) {
	const existing = await findEventPlanning(ctx, event._id);
	if (existing) return existing;
	const initial = await buildInitialPlanning(ctx, event);
	const id = await ctx.db.insert("eventPlanning", {
		eventId: event._id,
		companyId: event.hostingCompany,
		...initial,
		revision: 0,
		generation: 0,
		status: event.completedChecklistSteps?.includes("company-contact") ? "manual" : "preparing",
	});
	const planning = await ctx.db.get(id);
	if (!planning) throw new Error("The planning row was not saved.");
	return planning;
}
export async function getCapacityLimit(
	ctx: QueryCtx,
	planning: Pick<Doc<"eventPlanning">, "productId">,
) {
	return (await findProduct(ctx, planning))?.maxStudents ?? 1000;
}
export async function parseAnswers(
	ctx: QueryCtx,
	planning: Pick<Doc<"eventPlanning">, "productId">,
	event: Doc<"events">,
	answers: Doc<"eventPlanning">["answers"],
) {
	const parsed = parseOrThrow(
		buildPlanningFormSchema(await getCapacityLimit(ctx, planning)),
		answers,
		"Kontroller opplysningene.",
	);
	try {
		convertOsloDateTime(getOsloDay(event.eventStart), parsed.startTime);
	} catch {
		throw new ConvexError("Velg et klokkeslett som finnes på arrangementsdatoen.");
	}
	return {
		...parsed,
		requestedProductId: parsed.requestedProductId as Id<"products"> | undefined,
		ageRestriction: AGE_BY_ALCOHOL[parsed.alcohol],
		description: sanitizeRichText(parsed.description),
	};
}
export function serializeEnvelope(envelope: Doc<"eventPlanningEmails">["envelope"]) {
	return JSON.stringify([
		envelope.from,
		envelope.to,
		[...envelope.cc].sort((a, b) => a.localeCompare(b)),
		envelope.replyTo,
		envelope.subject,
		envelope.text,
	]);
}
export async function buildInvitationPreview(
	ctx: QueryCtx,
	planning: Pick<
		Doc<"eventPlanning">,
		"companyId" | "contactEmail" | "contactName" | "productId" | "revision" | "signature"
	>,
	event: Doc<"events">,
) {
	const sender = await getSender(ctx, event._id);
	const blockers = [
		...(!isValidContactEmail(planning.contactEmail) || !planning.contactName.trim()
			? ["Fyll inn navn og e-post til bedriftens kontaktperson."]
			: []),
		...(!sender.complete
			? ["Velg hovedansvarlig og medhjelper med gyldige e-postadresser på arrangementet."]
			: []),
		...(!planning.signature.trim() ? ["Fyll inn arrangørens signatur."] : []),
		...(!planning.productId ? ["Bekreft avtalt arrangementstype."] : []),
		...(planning.companyId !== event.hostingCompany
			? ["Bedriften er endret. Klargjør opplysningene på nytt."]
			: []),
	];
	const envelope = {
		from: sender.from,
		to: planning.contactEmail,
		cc: sender.cc.filter((email) => email !== planning.contactEmail),
		replyTo: sender.replyTo,
		subject: `Planlegg bedriftspresentasjon med Navet ${formatOsloDate(event.eventStart, DATE_PATTERNS.dayMonth)}`,
		text: `Hei ${planning.contactName}!\n\nJeg er kontaktpersonen deres fra Navet for arrangementet ${formatOsloDate(event.eventStart, "EEEE d. MMMM yyyy")}. Vi gleder oss til å møte dere!\n\nVi har gjort klart et skjema med opplysningene vi allerede har. Se gjerne over og fyll inn det dere vet om innholdet og det praktiske. Dere kan bruke samme lenke for å oppdatere senere.\n\nVi trenger tittel, introduksjon og beskrivelse før påmeldingen åpner. Kontakt meg gjerne hvis dere har spørsmål eller ønsker å ha et møte. Velg gjerne «svar alle», så får medansvarlige også med seg samtalen.\n\nMed vennlig hilsen\n${planning.signature}`,
	};
	return {
		envelope,
		blockers,
		fingerprint: JSON.stringify([
			envelope,
			event.eventStart,
			event.hostingCompany,
			planning.revision,
		]),
	};
}
export async function findPlanningByToken(ctx: QueryCtx, token: string) {
	if (!isValidEmailToken(token)) return null;
	const hash = await hashLinkToken(token);
	const planning = await ctx.db
		.query("eventPlanning")
		.withIndex("by_tokenHash", (q) => q.eq("tokenHash", hash))
		.unique();
	const event = planning ? await ctx.db.get(planning.eventId) : null;
	if (
		planning?.status !== "invited" ||
		!event ||
		event.externalEvent ||
		planning.companyId !== event.hostingCompany
	)
		return null;
	return { planning, event };
}
export async function buildCompanyView(
	ctx: QueryCtx,
	planning: Pick<Doc<"eventPlanning">, "companyId" | "productId">,
) {
	const company = await ctx.db.get(planning.companyId);
	return {
		companyName: company?.name ?? "",
		productId: planning.productId,
		logoUrl: company ? await findCompanyLogoUrl(ctx, company._id) : null,
	};
}

export const queryUnresolvedEmails = (ctx: QueryCtx, planningId: Id<"eventPlanning">) =>
	ctx.db
		.query("eventPlanningEmails")
		.withIndex("by_planningId", (q) => q.eq("planningId", planningId))
		.filter((q) =>
			q.and(q.neq(q.field("error"), undefined), q.eq(q.field("resolvedAt"), undefined)),
		);
