import { companyChangesSchema, isRichTextEmpty } from "@workspace/shared/job-listing-orders";

export type CompanyOnFile = Readonly<{ name: string; description: string }>;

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

export function buildChangePayload(review: CompanyReview, companyOnFile: CompanyOnFile | null) {
	if (review.companyCorrect !== "no") return undefined;
	const displayName = review.companyChanges.displayName.trim();
	const { description, logo } = review.companyChanges;
	return omitEmptyValues({
		displayName: displayName === companyOnFile?.name ? undefined : displayName,
		description:
			isRichTextEmpty(description) || description === companyOnFile?.description
				? undefined
				: description,
		logo,
	});
}

export function findCompanyChangeErrors(
	review: CompanyReview,
	companyOnFile: CompanyOnFile | null,
): Record<string, string> {
	const result = companyChangesSchema.safeParse(buildChangePayload(review, companyOnFile) ?? {});
	const errors: Record<string, string> = {};
	for (const issue of result.success ? [] : result.error.issues) {
		errors[["companyChanges", ...issue.path].join(".")] ??= issue.message;
	}
	return errors;
}
