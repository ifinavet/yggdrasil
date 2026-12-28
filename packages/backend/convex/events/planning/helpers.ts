import type { SendEmailOptions } from "@convex-dev/resend";
import { INFO_EMAIL } from "@workspace/shared/constants/contact";
import {
	AGE_BY_ALCOHOL,
	type PlanningAnswers,
	planningFormSchema,
	validContactEmail,
} from "@workspace/shared/events/planning";
import {
	DATE_PATTERNS,
	formatOsloDate,
	osloDateTimeToEpoch,
	osloToday,
} from "@workspace/shared/time";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import { listContacts } from "../../companies/contacts";
import { findCompanyLogoUrl } from "../../companies/helper";
import type { MutationCtx, QueryCtx } from "../../functions";
import { accountForUser } from "../../iam/accounts";
import { sanitizeRichText } from "../../jobListingOrders/sanitize";
import { validEmailToken } from "../../lib/emailConfirmation";
import { huginOrigin } from "../../lib/origins";
import { hashLinkToken } from "../../lib/tokens";
import { trackedEmail } from "../../lib/trackedEmail";
import { parseOrThrow } from "../../lib/validators";
import { findProduct } from "../../products/helpers";
import { heldPosition } from "../../users/organization/heldPosition";
import { internalForUser } from "../../users/organization/helper";
import { getOrganizerEmails, getOrganizers } from "../queries";

export const eventArgsError = "Arrangementet er avsluttet eller utilgjengelig.";
export function planningForEvent(ctx: QueryCtx, eventId: Id<"events">) {
	return ctx.db
		.query("eventPlanning")
		.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
		.unique();
}
export async function requireEvent(ctx: QueryCtx, id: Id<"events">, now?: number) {
	const event = await ctx.db.get(id);
	if (!event || event.externalEvent || (now !== undefined && event.eventStart <= now))
		throw new ConvexError(eventArgsError);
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
export function eventSnapshot(event: Doc<"events">) {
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
export function publicUrl(path: string, token: string) {
	const url = new URL(path, huginOrigin());
	url.hash = new URLSearchParams({ token }).toString();
	return url.toString();
}
export async function getSender(ctx: QueryCtx, eventId: Id<"events">) {
	const organizers = await getOrganizers(ctx, eventId);
	const contacts = await Promise.all(
		organizers.map(async (organizer) => {
			const account = await accountForUser(ctx, organizer.userId, organizer.email);
			return {
				...organizer,
				email: account?.stage === "active" ? account.workspaceEmail : organizer.email,
			};
		}),
	);
	const main = contacts.find((o) => o.role === "hovedansvarlig");
	const internal = main ? await internalForUser(ctx, main.userId) : null;
	const position = internal && (await heldPosition(ctx, internal));
	const verifiedDomain = process.env.PLANNING_VERIFIED_SENDER_DOMAIN?.trim().toLowerCase();
	const canSendAs =
		main && verifiedDomain && main.email.split("@")[1]?.toLowerCase() === verifiedDomain;
	return {
		from: canSendAs
			? `${main.name.replace(/[<>\r\n]/g, "")} <${main.email}>`
			: `Navet <${INFO_EMAIL}>`,
		cc: [...new Set(contacts.map((o) => o.email).filter(Boolean))],
		replyTo: main?.email ? [main.email] : [],
		signature: main
			? `${main.name}\n${position?.name ?? "Kontaktperson"} - Navet\n${main.email}`
			: "",
		complete: !!main && contacts.length >= 2 && contacts.every((o) => validContactEmail(o.email)),
		mainName: main?.name ?? "",
		mainEmail: main?.email ?? "",
		contacts: contacts.map(({ name, email, role }) => ({ name, email, role })),
	};
}
export async function sendEventEmail(
	ctx: MutationCtx,
	eventId: Id<"events">,
	{ sendToOrganizers, to, cc, ...email }: SendEmailOptions & { sendToOrganizers: boolean },
) {
	const bcc = sendToOrganizers ? await getOrganizerEmails(ctx, eventId, to) : undefined;
	return trackedEmail.sendEmail(ctx, { ...email, to, cc, bcc });
}
export async function initialPlanning(ctx: QueryCtx, event: Doc<"events">) {
	const [order, sender, food, contacts] = await Promise.all([
		ctx.db
			.query("companyApplications")
			.withIndex("by_eventId", (q) => q.eq("eventId", event._id))
			.first(),
		getSender(ctx, event._id),
		event.foodItem ? ctx.db.get(event.foodItem) : null,
		listContacts(ctx, event.hostingCompany),
	]);
	const contact = order?.contact ?? (contacts.length === 1 ? contacts[0] : undefined);
	const own =
		event.product && !event.productGuessed ? await ctx.db.get(event.product.productId) : null;
	const ownEvent = own?.category === "event" ? own : null;
	const product = order ? await findProduct(ctx, order) : ownEvent;
	const known = (value: string) => (value === "Mer info kommer" ? "" : value);
	let venue: PlanningAnswers["venue"] = "unsure";
	if (order?.wantsToUseEscape === "yes") venue = "escape";
	else if (order?.venue === "campus") venue = "campus";
	else if (order?.venue === "own_premises") venue = "own";
	let foodAndDrinks: PlanningAnswers["foodAndDrinks"] = "unsure";
	if (order) foodAndDrinks = order.foodAndDrinks ? "yes" : "no";
	const answers: Omit<PlanningAnswers, "requestedProductId"> = {
		title: known(event.title),
		teaser: known(event.teaser),
		description: known(event.description) || order?.description || "",
		capacity: event.participationLimit,
		startTime: "16:15",
		venue,
		location: known(event.location),
		food: food?.name ?? "",
		foodAndDrinks,
		foodPurchasedBy: order?.foodPurchasedBy ?? "undecided",
		alcohol: "unsure",
		ageRestriction: "unsure",
		stand: "unsure",
		standDetails: "",
		language: known(event.language),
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
export async function ensurePlanning(ctx: MutationCtx, event: Doc<"events">) {
	const existing = await planningForEvent(ctx, event._id);
	if (existing) return existing;
	const initial = await initialPlanning(ctx, event);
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
export async function capacityLimit(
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
		planningFormSchema(await capacityLimit(ctx, planning)),
		answers,
		"Kontroller opplysningene.",
	);
	try {
		osloDateTimeToEpoch(osloToday(event.eventStart), parsed.startTime);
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
export function envelopeFingerprint(envelope: Doc<"eventPlanningEmails">["envelope"]) {
	return JSON.stringify([
		envelope.from,
		envelope.to,
		[...envelope.cc].sort((a, b) => a.localeCompare(b)),
		envelope.replyTo,
		envelope.subject,
		envelope.text,
	]);
}
export async function invitationPreview(
	ctx: QueryCtx,
	planning: Doc<"eventPlanning">,
	event: Doc<"events">,
) {
	const sender = await getSender(ctx, event._id);
	const blockers = [
		...(!validContactEmail(planning.contactEmail) || !planning.contactName.trim()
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
export async function planningByToken(ctx: QueryCtx, token: string) {
	if (!validEmailToken(token)) return null;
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
export async function companyView(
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
