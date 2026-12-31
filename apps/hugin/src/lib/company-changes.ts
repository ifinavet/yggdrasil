import { companyChangesSchema, isRichTextEmpty } from "@workspace/shared/job-listing-orders";

export type RegisteredCompany = Readonly<{ name: string; description: string }>;

export type CompanyReview = {
	companyCorrect: "" | "yes" | "no";
	companyChanges: { displayName: string; description: string; logo: string };
};

export const emptyCompanyReview: Readonly<CompanyReview> = {
	companyCorrect: "",
	companyChanges: { displayName: "", description: "", logo: "" },
};

function omitEmptyValues<T extends Record<string, string | undefined>>(record: T): Partial<T> {
	return Object.fromEntries(
		Object.entries(record).filter(([, value]) => value !== undefined && value !== ""),
	) as Partial<T>;
}

export function buildChangePayload(
	review: CompanyReview,
	registeredCompany: RegisteredCompany | null,
) {
	if (review.companyCorrect !== "no") return undefined;
	const displayName = review.companyChanges.displayName.trim();
	const { description, logo } = review.companyChanges;
	return omitEmptyValues({
		displayName: displayName === registeredCompany?.name ? undefined : displayName,
		description:
			isRichTextEmpty(description) || description === registeredCompany?.description
				? undefined
				: description,
		logo,
	});
}

export function findCompanyChangeErrors(
	review: CompanyReview,
	registeredCompany: RegisteredCompany | null,
): Record<string, string> {
	const result = companyChangesSchema.safeParse(
		buildChangePayload(review, registeredCompany) ?? {},
	);
	const errors: Record<string, string> = {};
	for (const issue of result.success ? [] : result.error.issues) {
		errors[["companyChanges", ...issue.path].join(".")] ??= issue.message;
	}
	return errors;
}
