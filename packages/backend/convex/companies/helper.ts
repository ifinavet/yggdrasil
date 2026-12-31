import { getLogoProblem } from "@workspace/shared/logo";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../functions";

export async function requireLogo(ctx: QueryCtx, id: string): Promise<Id<"_storage">> {
	const storageId = ctx.db.system.normalizeId("_storage", id);
	const file = storageId ? await ctx.db.system.get("_storage", storageId) : null;
	if (!storageId || !file) throw new ConvexError("Last opp logoen på nytt.");
	const problem = getLogoProblem(file.contentType, file.size);
	if (problem) throw new ConvexError(problem);
	return storageId;
}

const COMPANY_FORMS = [" as", " asa"];

function normalizeCompanyName(name: string): string {
	const plain = name.trim().toLowerCase();
	const form = COMPANY_FORMS.find((ending) => plain.endsWith(ending));
	return form ? plain.slice(0, -form.length).trim() : plain;
}

export async function findCompanyByName(
	ctx: QueryCtx,
	name: string,
): Promise<Doc<"companies"> | undefined> {
	const candidates = await ctx.db
		.query("companies")
		.withSearchIndex("search_name", (q) => q.search("name", name))
		.take(20);
	const matches = candidates.filter(
		(company) => normalizeCompanyName(company.name) === normalizeCompanyName(name),
	);
	return matches.length === 1 ? matches[0] : undefined;
}

export async function findCompanyByOrgNumber(
	ctx: QueryCtx,
	orgNumber: number,
): Promise<Doc<"companies"> | null> {
	return await ctx.db
		.query("companies")
		.withIndex("by_orgNumber", (q) => q.eq("orgNumber", orgNumber))
		.first();
}

export async function findMainSponsor(ctx: QueryCtx): Promise<Doc<"companies"> | null> {
	return await ctx.db
		.query("companies")
		.filter((q) => q.eq(q.field("mainSponsor"), true))
		.first();
}

export async function findCompanyLogoUrl(
	ctx: QueryCtx,
	companyId: Id<"companies">,
): Promise<string | null> {
	const company = await ctx.db.get(companyId);
	return company ? resolveLogoUrl(ctx, company) : null;
}

export async function resolveLogoUrl(
	ctx: QueryCtx,
	company: Doc<"companies">,
): Promise<string | null> {
	const logo = await ctx.db.get(company.logo);
	return logo ? ctx.storage.getUrl(logo.image) : null;
}

export async function requireImageUrl(ctx: QueryCtx, logo: Doc<"companyLogos">): Promise<string> {
	const imageUrl = await ctx.storage.getUrl(logo.image);
	if (!imageUrl) throw new Error(`Image URL for logo with ID ${logo.image} not found`);
	return imageUrl;
}

export async function requireLogoUrl(ctx: QueryCtx, company: Doc<"companies">): Promise<string> {
	const logo = await ctx.db.get(company.logo);
	if (!logo) throw new Error(`Company logo with ID ${company.logo} not found`);
	return await requireImageUrl(ctx, logo);
}

export type PublicCompany = ReturnType<typeof pickPublicFields>;

export function pickPublicFields(company: Doc<"companies">) {
	const { _id, _creationTime, name, description, orgNumber, mainSponsor, logo } = company;
	return { _id, _creationTime, name, description, orgNumber, mainSponsor, logo };
}

export async function attachLogoUrl(ctx: QueryCtx, company: Doc<"companies">) {
	return { ...pickPublicFields(company), logoUrl: await resolveLogoUrl(ctx, company) };
}
