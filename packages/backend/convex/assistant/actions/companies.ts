import { billingAddressSchema } from "@workspace/shared/companies/billing-address";
import { companyContactSchema } from "@workspace/shared/companies/contact";
import { MAX_FILE_NAME_LENGTH } from "@workspace/shared/files";
import { SPONSOR_BASIS_MAX_LENGTH } from "@workspace/shared/organization/sponsor-start";
import {
	formatOrgNumber,
	isValidOrgNumber,
	toCompanyProfileOrgNumber,
} from "@workspace/shared/semester/org-number";
import { formatDay } from "@workspace/shared/time";
import { z } from "zod";
import { api } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { isAdmin } from "../../auth/accessRights";
import { getCurrentUserOrThrow } from "../../auth/currentUser";
import { listBillingAddresses } from "../../companies/billingAddresses";
import { listContacts } from "../../companies/contacts";
import type { MutationCtx, QueryCtx } from "../../functions";
import { findAttachedImage, releaseImage } from "../files";
import {
	type Action,
	buildDeletionUndo,
	buildTextInput,
	dateInput,
	defineAction,
	emailInput,
	getChange,
	listValues,
	requireNameMatch,
	requirePersonMatch,
} from "./define";
import { companyInput, findCompany } from "./targets";

const { mutations, contacts, billingAddresses } = api.companies;

const nameInput = buildTextInput(200);
const descriptionInput = z.string().trim().min(10).max(5000);
const logoInput = buildTextInput(MAX_FILE_NAME_LENGTH).describe(
	"Filnavnet på bildet brukeren la ved i chatten.",
);
const phoneInput = buildTextInput(20);
const contactNameInput = companyContactSchema.shape.name;
const addressInput = billingAddressSchema.shape.address.describe("Hele fakturaadressen.");

const INVOICE_NOTICE = "Fakturaene for arrangementene regnes ut på nytt";

const getCompanyPath = ({ _id }: Doc<"companies">) => `/companies/${_id}`;

async function findContact(ctx: QueryCtx, company: Doc<"companies">, name: string) {
	const companyContacts = await listContacts(ctx, company._id);
	const names = companyContacts.map((contact) => contact.name).join(", ");
	return requirePersonMatch(
		companyContacts,
		name,
		`Fant ikke kontaktpersonen. ${company.name} har ${names || "ingen"}.`,
	);
}

async function findAddress(ctx: QueryCtx, company: Doc<"companies">, address: string) {
	const addresses = await listBillingAddresses(ctx, company._id);
	const lines = addresses.map((row) => row.address).join("; ");
	return requireNameMatch(
		addresses,
		(row) => row.address,
		address,
		`Fant ikke fakturaadressen. ${company.name} har ${lines || "ingen"}.`,
	);
}

type AttachedImage = Awaited<ReturnType<typeof findAttachedImage>>;

const findLogo = async (ctx: QueryCtx, name: string) =>
	await findAttachedImage(ctx, (await getCurrentUserOrThrow(ctx))._id, name);

async function saveLogo(
	ctx: MutationCtx,
	{ fileId, storageId, name }: AttachedImage,
): Promise<Id<"companyLogos">> {
	const logoId = await ctx.runMutation(mutations.uploadCompanyLogo, { id: storageId, name });
	await releaseImage(ctx, fileId);
	return logoId;
}

export const create: Action = defineAction({
	description:
		"Opprett en bedrift i Bifrost. Den trenger en logo, som brukeren legger ved i chatten som PNG, SVG, WebP eller JPEG. Mangler logoen, ber du om den.",
	input: z.object({
		name: nameInput,
		orgNumber: z
			.string()
			.refine(isValidOrgNumber, "Organisasjonsnummeret er ikke gyldig. Spør brukeren om det."),
		description: descriptionInput.describe("Hva bedriften driver med, slik studentene ser det."),
		logo: logoInput,
	}),
	isAllowed: isAdmin,
	plan: async (ctx, { name, orgNumber, description, ...input }) => {
		const logo = await findLogo(ctx, input.logo);
		return {
			title: "Ny bedrift",
			changes: listValues({
				Navn: name,
				Organisasjonsnummer: formatOrgNumber(orgNumber),
				Beskrivelse: description,
				Logo: logo.name,
			}),
			path: "/companies",
			save: async () =>
				ctx.runMutation(mutations.create, {
					name,
					orgNumber: toCompanyProfileOrgNumber(orgNumber),
					description,
					logo: await saveLogo(ctx, logo),
				}),
		};
	},
});

export const update: Action = defineAction({
	description:
		"Endre navn, beskrivelse eller logo på en bedrift. En ny logo må brukeren legge ved i chatten.",
	input: z.object({
		company: companyInput,
		name: nameInput.optional(),
		description: descriptionInput.optional(),
		logo: logoInput.optional(),
	}),
	isAllowed: isAdmin,
	plan: async (ctx, input) => {
		const company = await findCompany(ctx, input.company);
		const { name = company.name, description = company.description } = input;
		const logo = input.logo ? await findLogo(ctx, input.logo) : undefined;
		return {
			title: `Endre ${company.name}`,
			changes: [
				...getChange("Navn", company.name, name),
				...getChange("Beskrivelse", company.description, description),
				...listValues({ "Ny logo": logo?.name }),
			],
			path: getCompanyPath(company),
			save: async () =>
				ctx.runMutation(mutations.update, {
					id: company._id,
					orgNumber: company.orgNumber,
					logo: logo ? await saveLogo(ctx, logo) : company.logo,
					name,
					description,
				}),
		};
	},
});

export const remove: Action = defineAction({
	destructiveLabel: "Slett",
	description: "Slett en bedrift med kontaktpersonene og fakturaadressene.",
	input: z.object({ company: companyInput }),
	isAllowed: isAdmin,
	plan: async (ctx, input) => {
		const company = await findCompany(ctx, input.company);
		const companyContacts = await listContacts(ctx, company._id);
		return {
			title: "Slett bedrift",
			changes: listValues({
				Bedrift: company.name,
				Organisasjonsnummer: String(company.orgNumber),
				Kontaktpersoner: companyContacts.map((contact) => contact.name).join(", "),
			}),
			path: "/companies",
			saveWithUndo: async () =>
				buildDeletionUndo(await ctx.runMutation(mutations.remove, { id: company._id })),
		};
	},
});

export const setMainSponsor: Action = defineAction({
	description: "Bytt hovedsponsor. Den forrige slutter å være det, og Bifrost sier fra i Slack.",
	input: z.object({ company: companyInput }),
	isAllowed: isAdmin,
	plan: async (ctx, input) => {
		const company = await findCompany(ctx, input.company);
		const mainSponsor = await ctx.db
			.query("companies")
			.filter((q) => q.eq(q.field("mainSponsor"), true))
			.first();
		return {
			title: "Bytt hovedsponsor og si fra i Slack",
			changes: company.mainSponsor
				? []
				: [
						...getChange("Hovedsponsor", mainSponsor?.name, company.name),
						{ label: "Faktura", to: INVOICE_NOTICE },
					],
			path: getCompanyPath(company),
			save: () => ctx.runMutation(mutations.updateMainSponsor, { companyId: company._id }),
		};
	},
});

export const confirmSponsorStart: Action = defineAction({
	description:
		"Bekreft når en hovedsponsor startet, når datoen er ukjent i Bifrost. Det avgjør hvilke arrangementer som faktureres.",
	input: z.object({
		company: companyInput,
		startDate: dateInput,
		basis: z
			.string()
			.trim()
			.min(5)
			.max(SPONSOR_BASIS_MAX_LENGTH)
			.describe("Hva datoen bygger på, for eksempel avtalen og når den ble signert."),
	}),
	isAllowed: isAdmin,
	plan: async (ctx, { startDate, basis, ...input }) => {
		const company = await findCompany(ctx, input.company);
		return {
			title: `Bekreft når ${company.name} ble hovedsponsor`,
			changes: [
				{ label: "Startdato", to: formatDay(startDate, "long") },
				{ label: "Grunnlag", to: basis },
				{ label: "Faktura", to: INVOICE_NOTICE },
			],
			path: getCompanyPath(company),
			save: () =>
				ctx.runMutation(mutations.confirmSponsorStart, {
					companyId: company._id,
					startDate,
					basis,
				}),
		};
	},
});

export const addContact: Action = defineAction({
	description: "Legg til en kontaktperson på en bedrift. E-post eller telefon må være med.",
	input: z.object({
		company: companyInput,
		name: contactNameInput,
		email: emailInput.optional(),
		phone: phoneInput.optional(),
	}),
	isAllowed: isAdmin,
	plan: async (ctx, { name, email, phone, ...input }) => {
		const company = await findCompany(ctx, input.company);
		return {
			title: `Ny kontaktperson på ${company.name}`,
			changes: listValues({ Navn: name, "E-post": email, Telefon: phone }),
			path: getCompanyPath(company),
			save: () =>
				ctx.runMutation(contacts.save, {
					companyId: company._id,
					name,
					email: email ?? "",
					phone: phone ?? "",
				}),
		};
	},
});

export const updateContact: Action = defineAction({
	description: "Endre en kontaktperson på en bedrift. Ta bare med det som skal endres.",
	input: z.object({
		company: companyInput,
		contact: contactNameInput.describe("Navnet kontaktpersonen har nå."),
		name: contactNameInput.optional(),
		email: emailInput.optional(),
		phone: phoneInput.optional(),
	}),
	isAllowed: isAdmin,
	plan: async (ctx, input) => {
		const company = await findCompany(ctx, input.company);
		const contact = await findContact(ctx, company, input.contact);
		const { name = contact.name, email = contact.email, phone = contact.phone } = input;
		return {
			title: `Endre ${contact.name} på ${company.name}`,
			changes: [
				...getChange("Navn", contact.name, name),
				...getChange("E-post", contact.email, email),
				...getChange("Telefon", contact.phone, phone),
			],
			path: getCompanyPath(company),
			save: () =>
				ctx.runMutation(contacts.save, {
					companyId: company._id,
					contactId: contact._id,
					name,
					email: email ?? "",
					phone: phone ?? "",
				}),
		};
	},
});

export const removeContact: Action = defineAction({
	destructiveLabel: "Slett",
	description: "Slett en kontaktperson fra en bedrift.",
	input: z.object({
		company: companyInput,
		contact: contactNameInput.describe("Navnet på kontaktpersonen."),
	}),
	isAllowed: isAdmin,
	plan: async (ctx, input) => {
		const company = await findCompany(ctx, input.company);
		const contact = await findContact(ctx, company, input.contact);
		return {
			title: `Slett kontaktperson fra ${company.name}`,
			changes: listValues({
				Navn: contact.name,
				"E-post": contact.email,
				Telefon: contact.phone,
			}),
			path: getCompanyPath(company),
			saveWithUndo: async () =>
				buildDeletionUndo(await ctx.runMutation(contacts.remove, { contactId: contact._id })),
		};
	},
});

export const addBillingAddress: Action = defineAction({
	description: "Legg til en fakturaadresse på en bedrift.",
	input: z.object({ company: companyInput, address: addressInput, email: emailInput }),
	isAllowed: isAdmin,
	plan: async (ctx, { address, email, ...input }) => {
		const company = await findCompany(ctx, input.company);
		return {
			title: `Ny fakturaadresse på ${company.name}`,
			changes: [
				{ label: "Adresse", to: address },
				{ label: "E-post", to: email },
			],
			path: getCompanyPath(company),
			save: () =>
				ctx.runMutation(billingAddresses.save, { companyId: company._id, address, email }),
		};
	},
});

export const updateBillingAddress: Action = defineAction({
	description: "Endre en fakturaadresse på en bedrift. Ta bare med det som skal endres.",
	input: z.object({
		company: companyInput,
		currentAddress: addressInput.describe("Fakturaadressen som står der nå."),
		address: addressInput.optional(),
		email: emailInput.optional(),
	}),
	isAllowed: isAdmin,
	plan: async (ctx, { currentAddress, ...input }) => {
		const company = await findCompany(ctx, input.company);
		const billingAddress = await findAddress(ctx, company, currentAddress);
		const { address = billingAddress.address, email = billingAddress.email } = input;
		return {
			title: `Endre fakturaadressen til ${company.name}`,
			changes: [
				...getChange("Adresse", billingAddress.address, address),
				...getChange("E-post", billingAddress.email, email),
			],
			path: getCompanyPath(company),
			save: () =>
				ctx.runMutation(billingAddresses.save, {
					companyId: company._id,
					addressId: billingAddress._id,
					address,
					email,
				}),
		};
	},
});

export const removeBillingAddress: Action = defineAction({
	destructiveLabel: "Slett",
	description: "Slett en fakturaadresse fra en bedrift.",
	input: z.object({ company: companyInput, address: addressInput }),
	isAllowed: isAdmin,
	plan: async (ctx, input) => {
		const company = await findCompany(ctx, input.company);
		const { _id: addressId, address, email } = await findAddress(ctx, company, input.address);
		return {
			title: `Slett fakturaadresse fra ${company.name}`,
			changes: listValues({ Adresse: address, "E-post": email }),
			path: getCompanyPath(company),
			saveWithUndo: async () =>
				buildDeletionUndo(await ctx.runMutation(billingAddresses.remove, { addressId })),
		};
	},
});
