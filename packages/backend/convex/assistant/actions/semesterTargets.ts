import { formatSemesterName, STATUS_LABELS } from "@workspace/shared/semester/labels";
import { MAX_SEMESTER_YEAR, MIN_SEMESTER_YEAR } from "@workspace/shared/semester/limits";
import { formatDay, SEMESTER_TERMS, type SemesterRef } from "@workspace/shared/time";
import { ConvexError } from "convex/values";
import { z } from "zod";
import type { Doc, Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../functions";
import { getPlanRights } from "../../semesterPlanning/access";
import {
	getSubmittedAt,
	listApplicationsInSemester,
	listCompanyNames,
} from "../../semesterPlanning/applications/helper";
import { findSemester } from "../../semesterPlanning/semesters/helper";
import { filterByName, requireMatch } from "./define";
import { formatDateTime } from "./targets";

const MAX_LISTED_COMPANIES = 30;

export const PLAN_PATH = "/semesterplan";
export const buildApplicationPath = (applicationId: Id<"companyApplications">) =>
	`${PLAN_PATH}/soknad/${applicationId}`;

export const LOST_OFFER_NOTICE = "Lenken bedriften har fått, slutter å virke for godt";

export const canPlanSemesters = async (ctx: QueryCtx, userId: Id<"users">) =>
	(await getPlanRights(ctx, userId)).canPlan;

export const semesterTarget = {
	year: z
		.number()
		.int()
		.min(MIN_SEMESTER_YEAR)
		.max(MAX_SEMESTER_YEAR)
		.describe("Året semesteret er i."),
	term: z.enum(SEMESTER_TERMS).describe("spring = våren, autumn = høsten."),
};

export const formatSemester = ({ term, year }: SemesterRef) =>
	formatSemesterName(term, year, { inSentence: true });

export const formatLongDay = (date?: string) => date && formatDay(date, "long");

export async function requireNamedSemester(ctx: QueryCtx, { year, term }: SemesterRef) {
	const semester = await findSemester(ctx, year, term);
	if (!semester) throw new ConvexError(`${formatSemesterName(term, year)} finnes ikke i Bifrost.`);
	return semester;
}

type ApplicationCandidate = Readonly<{
	application: Doc<"companyApplications">;
	semester: Doc<"semesters">;
	companyNames: readonly string[];
}>;

export const listApplicationCandidates = async (
	ctx: QueryCtx,
	semester: Doc<"semesters">,
): Promise<ApplicationCandidate[]> =>
	await Promise.all(
		(await listApplicationsInSemester(ctx, semester._id)).map(async (application) => ({
			application,
			semester,
			companyNames: await listCompanyNames(ctx, application),
		})),
	);

export function formatApplicationName(
	application: Doc<"companyApplications">,
	semesterApplications: readonly Doc<"companyApplications">[],
) {
	const { name } = application.registry;
	const isRepeated = semesterApplications.some(
		({ _id, registry }) => _id !== application._id && registry.name === name,
	);
	return isRepeated ? `${name}, søkte ${formatDateTime(getSubmittedAt(application))}` : name;
}

export function requireApplicationMatch(
	candidates: readonly ApplicationCandidate[],
	nameOrId: string,
): ApplicationCandidate {
	const matchById = candidates.find(({ application }) => application._id === nameOrId);
	if (matchById) return matchById;
	const names = [...new Set(candidates.map(({ application }) => application.registry.name))];
	return requireMatch(
		filterByName(candidates, ({ companyNames }) => companyNames, nameOrId),
		({ application, semester }) =>
			[
				application.registry.name,
				formatSemesterName(semester.term, semester.year),
				STATUS_LABELS[application.status],
				`søkte ${formatDateTime(getSubmittedAt(application))}`,
				`applicationId ${application._id}`,
			].join(", "),
		`Fant ikke søknaden. Disse har søkt: ${names.slice(0, MAX_LISTED_COMPANIES).join(", ") || "ingen"}.`,
	);
}
