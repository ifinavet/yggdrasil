import { companyContactSchema } from "@workspace/shared/companies/contact";
import { MAX_LISTING_TEASER_LENGTH } from "@workspace/shared/job-listing-orders";
import { renderMarkdown } from "@workspace/shared/markdown";
import {
	addOsloDays,
	convertListingDeadline,
	convertOsloDateTime,
	formatDay,
	getOsloDay,
} from "@workspace/shared/time";
import { buildNameKey } from "@workspace/shared/utils";
import { ConvexError } from "convex/values";
import { pick } from "convex-helpers";
import { z } from "zod";
import { api } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { listContacts } from "../../companies/contacts";
import type { QueryCtx } from "../../functions";
import { loadOrderSettings } from "../../jobListingOrders/settings";
import { findListingContacts } from "../../jobListings/contacts";
import { parseOrThrow } from "../../lib/validators";
import {
	type Action,
	allowInternals,
	buildDeletionUndo,
	buildTextInput,
	dateInput,
	defineAction,
	filterByName,
	getChange,
	listValues,
	requireMatch,
} from "./define";
import { companyInput, findCompany, getMarkdownChange, getPublishState } from "./targets";

const MAX_LISTINGS = 500;
const { mutations } = api.jobListings;

const listingTarget = {
	listing: buildTextInput(200).describe("Ord fra tittelen, eller bedriftens navn."),
	listingDeadline: dateInput
		.optional()
		.describe("Søknadsfristen annonsen har nå. Bruk den når flere passer."),
};

const titleInput = buildTextInput(200);
const teaserInput = buildTextInput(MAX_LISTING_TEASER_LENGTH).describe(
	"Kort intro som vises i listen over annonser.",
);
const descriptionInput = buildTextInput(20_000).describe("Hele annonseteksten i markdown.");
const typeInput = buildTextInput(40).describe("Ansettelsesform, for eksempel Fulltid.");
const deadlineInput = dateInput.describe("Søknadsfrist som ÅÅÅÅ-MM-DD. Annonsen går ut den dagen.");
const urlInput = z.url({ protocol: /^https?$/ }).describe("Lenken studentene søker gjennom.");
const contactFields = {
	contactName: buildTextInput(100).describe("Kontaktperson i bedriften."),
	contactEmail: z.string().trim().max(254).default(""),
	contactPhone: z.string().trim().max(20).default(""),
};

type Contact = { contactId?: Id<"companyContacts">; name: string; email?: string; phone?: string };
type Target = { listing: string; listingDeadline?: string };

const getListingPath = ({ _id }: Doc<"jobListings">) => `/job-listings/${_id}`;
const formatDeadline = (deadline: number) => formatDay(getOsloDay(deadline), "long");

async function findListing(ctx: QueryCtx, { listing, listingDeadline }: Target) {
	const deadlineDay = listingDeadline && convertOsloDateTime(listingDeadline, "00:00");
	const listings = await ctx.db
		.query("jobListings")
		.withIndex("by_deadline", (q) =>
			deadlineDay
				? q
						.gte("deadline", deadlineDay)
						.lt("deadline", convertOsloDateTime(addOsloDays(deadlineDay, 1), "00:00"))
				: q,
		)
		.order("desc")
		.take(MAX_LISTINGS);
	const listingEntries = await Promise.all(
		listings.map(async (row) => ({ row, company: await ctx.db.get(row.company) })),
	);
	return requireMatch(
		filterByName(listingEntries, ({ row, company }) => [row.title, company?.name ?? ""], listing),
		({ row, company }) => `${row.title}, ${company?.name}, frist ${getOsloDay(row.deadline)}`,
		"Fant ikke annonsen. Sjekk tittelen i get_job_listings.",
	).row;
}

async function requireJobType(ctx: QueryCtx, name: string) {
	const { jobTypes } = await loadOrderSettings(ctx);
	const jobType = jobTypes.find((type) => buildNameKey(type) === buildNameKey(name));
	if (!jobType) throw new ConvexError(`Ansettelsesformen må være ${jobTypes.join(", ")}.`);
	return jobType;
}

function convertDeadline(date: string) {
	if (date < getOsloDay(Date.now())) throw new ConvexError("Søknadsfristen har passert.");
	return convertListingDeadline(date);
}

const filterNamesakes = (contacts: readonly Doc<"companyContacts">[], name: string) =>
	contacts.filter((contact) => buildNameKey(contact.name) === buildNameKey(name));

function findNamedContact(
	linkedContacts: readonly Doc<"companyContacts">[],
	companyContacts: readonly Doc<"companyContacts">[],
	name: string,
	newEmail: string,
) {
	const linkedNamesakes = filterNamesakes(linkedContacts, name);
	const companyNamesakes = filterNamesakes(companyContacts, name);
	const emailMatch = [...linkedNamesakes, ...companyNamesakes].find(
		({ email }) => email && email === newEmail.toLowerCase(),
	);
	if (emailMatch) return emailMatch;
	const namesakes = linkedNamesakes.length > 0 ? linkedNamesakes : companyNamesakes;
	if (namesakes.length < 2) return namesakes[0];
	if (newEmail) return undefined;
	throw new ConvexError(
		`Flere kontaktpersoner har det navnet. Ta med e-posten til den rette: ${namesakes.map(formatContact).join("; ")}`,
	);
}

async function resolveContact(
	ctx: QueryCtx,
	companyId: Id<"companies">,
	{ contactName, contactEmail, contactPhone }: Record<keyof typeof contactFields, string>,
	linkedContacts: readonly Doc<"companyContacts">[] = [],
): Promise<Contact> {
	const contact = findNamedContact(
		linkedContacts,
		await listContacts(ctx, companyId),
		contactName,
		contactEmail,
	);
	if (!contactEmail && !contactPhone) {
		if (contact) return { contactId: contact._id, ...pick(contact, ["name", "email", "phone"]) };
		throw new ConvexError(
			"Kontaktpersonen er ikke registrert på bedriften. Spør om e-post eller telefon.",
		);
	}
	return parseOrThrow(
		companyContactSchema,
		{
			name: contactName,
			email: contactEmail || (contact?.email ?? ""),
			phone: contactPhone || (contact?.phone ?? ""),
		},
		"Ugyldig kontaktperson.",
	);
}

function requireSoleContact(contacts: readonly Contact[]) {
	const [contact, ...otherContacts] = contacts;
	if (!contact || otherContacts.length > 0)
		throw new ConvexError("Spør brukeren hvilken kontaktperson det gjelder, og ta med navnet.");
	return contact.name;
}

const formatContact = ({ name, email, phone }: Contact) =>
	[name, email, phone].filter(Boolean).join(", ");

export const create: Action = defineAction({
	description:
		"Opprett en stillingsannonse. Den lagres som et utkast, med mindre brukeren ber om at den publiseres. Har brukeren limt inn en annonse, bruker du teksten derfra og skriver introen selv.",
	input: z.object({
		title: titleInput,
		company: companyInput,
		type: typeInput,
		deadline: deadlineInput,
		teaser: teaserInput,
		description: descriptionInput,
		applicationUrl: urlInput,
		...contactFields,
		isPublished: z.boolean().default(false),
	}),
	isAllowed: allowInternals,
	plan: async (ctx, { isPublished, title, teaser, description, applicationUrl, ...input }) => {
		const company = await findCompany(ctx, input.company);
		const type = await requireJobType(ctx, input.type);
		const deadline = convertDeadline(input.deadline);
		const contact = await resolveContact(ctx, company._id, input);
		return {
			title: isPublished
				? `Publiser ny stillingsannonse for ${company.name}`
				: `Nytt utkast til stillingsannonse for ${company.name}`,
			changes: listValues({
				Tittel: title,
				Ansettelsesform: type,
				Søknadsfrist: formatDeadline(deadline),
				Intro: teaser,
				Beskrivelse: description,
				Søknadslenke: applicationUrl,
				Kontaktperson: formatContact(contact),
			}),
			path: "/job-listings",
			save: () =>
				ctx.runMutation(mutations.create, {
					title,
					teaser,
					description: renderMarkdown(description),
					applicationUrl,
					type,
					deadline,
					company: company._id,
					published: isPublished,
					contacts: [contact],
				}),
		};
	},
});

export const update: Action = defineAction({
	description:
		"Endre en stillingsannonse. Ta bare med det som skal endres. En ny beskrivelse eller kontaktperson erstatter den som er der.",
	input: z.object({
		...listingTarget,
		title: titleInput.optional(),
		type: typeInput.optional(),
		deadline: deadlineInput.optional(),
		teaser: teaserInput.optional(),
		description: descriptionInput.optional(),
		applicationUrl: urlInput.optional(),
		...contactFields,
		contactName: contactFields.contactName.optional(),
	}),
	isAllowed: allowInternals,
	plan: async (ctx, { contactName, ...input }) => {
		const listing = await findListing(ctx, input);
		const { title = listing.title, teaser = listing.teaser } = input;
		const { applicationUrl = listing.applicationUrl } = input;
		const type = input.type ? await requireJobType(ctx, input.type) : listing.type;
		const deadline = input.deadline ? convertDeadline(input.deadline) : listing.deadline;
		const currentContacts = await findListingContacts(ctx, listing);
		const hasContactChange = contactName || input.contactEmail || input.contactPhone;
		const newContact =
			hasContactChange &&
			(await resolveContact(
				ctx,
				listing.company,
				{
					...input,
					contactName: contactName ?? requireSoleContact(currentContacts),
				},
				currentContacts,
			));
		return {
			title: `Endre ${listing.title}`,
			changes: [
				...getChange("Tittel", listing.title, title),
				...getChange("Ansettelsesform", listing.type, type),
				...getChange("Søknadsfrist", formatDeadline(listing.deadline), formatDeadline(deadline)),
				...getChange("Intro", listing.teaser, teaser),
				...getMarkdownChange("Beskrivelse", listing.description, input.description),
				...getChange("Søknadslenke", listing.applicationUrl, applicationUrl),
				...(newContact
					? getChange(
							"Kontaktperson",
							currentContacts.map(formatContact).join("\n"),
							formatContact(newContact),
						)
					: []),
			],
			path: getListingPath(listing),
			save: () =>
				ctx.runMutation(mutations.update, {
					id: listing._id,
					title,
					teaser,
					description: input.description ? renderMarkdown(input.description) : listing.description,
					applicationUrl,
					type,
					deadline,
					company: listing.company,
					published: listing.published,
					contacts: newContact
						? [newContact]
						: currentContacts.map(({ _id, name }) => ({ contactId: _id, name })),
				}),
		};
	},
});

export const setPublished: Action = defineAction({
	description: "Publiser eller avpubliser en stillingsannonse.",
	input: z.object({ ...listingTarget, isPublished: z.boolean() }),
	isAllowed: allowInternals,
	plan: async (ctx, { isPublished, ...target }) => {
		const listing = await findListing(ctx, target);
		return {
			...getPublishState(listing, isPublished),
			path: getListingPath(listing),
			save: () =>
				ctx.runMutation(mutations.setPublished, { id: listing._id, published: isPublished }),
		};
	},
});

export const remove: Action = defineAction({
	destructiveLabel: "Slett",
	description: "Slett en stillingsannonse.",
	input: z.object(listingTarget),
	isAllowed: allowInternals,
	plan: async (ctx, target) => {
		const listing = await findListing(ctx, target);
		const company = await ctx.db.get(listing.company);
		return {
			title: "Slett stillingsannonse",
			changes: listValues({
				Tittel: listing.title,
				Bedrift: company?.name,
				Søknadsfrist: formatDeadline(listing.deadline),
			}),
			path: "/job-listings",
			saveWithUndo: async () =>
				buildDeletionUndo(await ctx.runMutation(mutations.remove, { id: listing._id })),
		};
	},
});
