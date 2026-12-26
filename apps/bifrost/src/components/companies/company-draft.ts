import { isValidOrgNumber, normalizeOrgNumber } from "@workspace/shared/semester/org-number";

const CREATE_COMPANY_PATH = "/companies/create-company";

export type CompanyDraft = { orgNumber: string; name: string };

type SearchParams = Record<string, string | string[] | undefined>;

export function createCompanyHref(draft: CompanyDraft): string {
	const query = new URLSearchParams({
		orgNumber: normalizeOrgNumber(draft.orgNumber),
		name: draft.name,
	});
	return `${CREATE_COMPANY_PATH}?${query}`;
}

export function parseCompanyDraft(searchParams: SearchParams): CompanyDraft {
	const { orgNumber, name } = searchParams;
	return {
		orgNumber:
			typeof orgNumber === "string" && isValidOrgNumber(orgNumber)
				? normalizeOrgNumber(orgNumber)
				: "",
		name: typeof name === "string" ? name.trim() : "",
	};
}
