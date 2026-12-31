import { hasStatisticsConsent } from "@workspace/shared/admissions";
import { DEGREE_TYPES } from "@workspace/shared/constants";
import { countAccepted, countApplicants, MIN_APPLICANT_GROUP } from "@workspace/shared/insight";
import type { Doc } from "../_generated/dataModel";
import { getCohortLabel } from "../engagement/audience";
import type { MutationCtx } from "../functions";
import { listGroups } from "../users/organization/groups";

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
	const applications = submitted.filter((application) =>
		hasStatisticsConsent(application.consentVersion),
	);
	if (applications.length < MIN_APPLICANT_GROUP) return;
	const groups = await listGroups(ctx);
	const groupNames = new Map<string, string>(groups.map((group) => [group._id, group.name]));
	await ctx.db.insert("admissionCounts", {
		applicationEndAt: period.applicationEndAt,
		applications: applications.length,
		accepted: countAccepted(
			applications.length,
			applications.filter((application) => application.offerStatus === "accepted").length,
		),
		cohorts: countApplicants(applications.map(getCohort)),
		programs: countApplicants(
			applications.map((application) => application.studentProfile?.studyProgram || UNKNOWN),
		),
		groups: countApplicants(
			applications.map((application) =>
				application.group === "unsure"
					? "Usikker ennå"
					: (groupNames.get(application.group ?? "") ?? UNKNOWN),
			),
		),
	});
}
