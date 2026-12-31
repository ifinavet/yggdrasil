import { isValidOrgNumber, normalizeOrgNumber } from "@workspace/shared/semester/org-number";
import { ConvexError, type Infer, v } from "convex/values";
import { internal } from "../../_generated/api";
import { pickerOption } from "../../companies/queries";
import { action } from "../../functions";
import { rateLimiter } from "../rateLimits";
import { blockedReason } from "../schema";
import {
	type BrregHit,
	fetchBrregUnit,
	RegistryUnavailableError,
	searchBrregUnits,
} from "./client";
import { RATE_LIMITED_MESSAGE, REGISTRY_UNAVAILABLE_MESSAGE } from "./messages";

const MIN_QUERY_LENGTH = 2;
const MAX_QUERY_LENGTH = 100;

async function searchRegistry(query: string): Promise<BrregHit[]> {
	const orgNumber = normalizeOrgNumber(query);
	if (!/^\d{9}$/.test(orgNumber)) return await searchBrregUnits(query);
	if (!isValidOrgNumber(orgNumber)) return [];
	const lookup = await fetchBrregUnit(orgNumber, Date.now());
	if (lookup.status === "not_found") return [];

	const city = lookup.snapshot.businessAddress?.city;
	return [
		{
			orgNumber,
			name: lookup.snapshot.name,
			organizationForm: lookup.snapshot.organizationForm.description,
			...(city ? { city } : {}),
			...(lookup.blockedReason ? { blockedReason: lookup.blockedReason } : {}),
		},
	];
}

const registryHit = v.object({
	orgNumber: v.string(),
	name: v.string(),
	organizationForm: v.string(),
	city: v.optional(v.string()),
	blockedReason: v.optional(blockedReason),
	company: v.optional(pickerOption),
});

export const searchCompanies = action({
	args: { query: v.string() },
	returns: v.array(registryHit),
	handler: async (ctx, { query }): Promise<Infer<typeof registryHit>[]> => {
		const trimmed = query.trim();
		if (trimmed.length < MIN_QUERY_LENGTH || trimmed.length > MAX_QUERY_LENGTH) {
			throw new ConvexError("Skriv minst to tegn.");
		}

		const { ok } = await rateLimiter.limit(ctx, "brregSearch");
		if (!ok) throw new ConvexError(RATE_LIMITED_MESSAGE);

		try {
			const hits = await searchRegistry(trimmed);
			const registered = await ctx.runQuery(internal.companies.queries.registeredOptions, {
				orgNumbers: hits.map(({ orgNumber }) => orgNumber),
			});
			const companyByOrgNumber = new Map(
				registered.map((company) => [String(company.orgNumber), company]),
			);
			return hits.map((hit) => {
				const company = companyByOrgNumber.get(hit.orgNumber);
				return company ? { ...hit, company } : hit;
			});
		} catch (error) {
			if (error instanceof RegistryUnavailableError) {
				throw new ConvexError(REGISTRY_UNAVAILABLE_MESSAGE);
			}
			throw error;
		}
	},
});
