import { hasStatisticsConsent } from "@workspace/shared/admissions";
import { DEGREE_TYPES } from "@workspace/shared/constants";
import { countAccepted, countApplicants, MIN_APPLICANT_GROUP } from "@workspace/shared/insight";
import type { Doc } from "../_generated/dataModel";
import { getCohortLabel } from "../engagement/audience";
import type { MutationCtx } from "../functions";
import { MAX_INTERNAL_GROUPS } from "../users/organization/groups";

const UNKNOWN = "Ukjent";

function getCohort({ studentProfile }: Doc<"admissionApplications">) {
	const degree = DEGREE_TYPES.find((name) => name === studentProfile?.degree);
	if (!studentProfile || !degree) return UNKNOWN;
	return getCohortLabel({ degree, year: studentProfile.year }) ?? UNKNOWN;
}

export async function saveAdmissionCounts(
	ctx: MutationCtx,
	period: Doc<"admissionPeriods">,
	submitted: readonly Doc<"admissionApplications">[],
) {
	const applications = submitted.filter((app) => hasStatisticsConsent(app.consentVersion));
	if (applications.length < MIN_APPLICANT_GROUP) return;
	const groups = await ctx.db
		.query("internalGroups")
		.withIndex("by_name")
		.take(MAX_INTERNAL_GROUPS);
	const groupNames = new Map<string, string>(groups.map((group) => [group._id, group.name]));
	await ctx.db.insert("admissionCounts", {
		applicationEndAt: period.applicationEndAt,
		applications: applications.length,
		accepted: countAccepted(
			applications.length,
			applications.filter((app) => app.offerStatus === "accepted").length,
		),
		cohorts: countApplicants(applications.map(getCohort)),
		programs: countApplicants(
			applications.map((app) => app.studentProfile?.studyProgram || UNKNOWN),
		),
		groups: countApplicants(
			applications.map((app) =>
				app.group === "unsure" ? "Usikker ennå" : (groupNames.get(app.group ?? "") ?? UNKNOWN),
			),
		),
	});
}
