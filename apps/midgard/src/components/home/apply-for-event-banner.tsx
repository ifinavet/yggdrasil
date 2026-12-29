import { api } from "@workspace/backend/convex/api";
import { buildUtmParams, UTM_CAMPAIGN, UTM_MEDIUM, UTM_SOURCE } from "@workspace/shared/constants";
import { getHuginUrl } from "@workspace/shared/constants/hugin-url";
import { getOsloDay } from "@workspace/shared/time";
import { fetchQuery } from "convex/nextjs";
import { cacheLife } from "next/cache";
import { ApplyForEventCardContent } from "@/components/companies/apply-for-event-card";
import { findHomeSemester } from "@/lib/home-apply-semester";

const APPLY_HREF = `${getHuginUrl()}/bestill-bedpres?${new URLSearchParams(
	buildUtmParams({
		source: UTM_SOURCE.IFI_NAVET,
		medium: UTM_MEDIUM.BANNER,
		campaign: UTM_CAMPAIGN.EVENT_APPLICATION,
		content: "home",
	}),
)}`;

export default async function ApplyForEventBanner() {
	"use cache";
	cacheLife("minutes");

	const today = getOsloDay(Date.now());
	const semester = findHomeSemester(
		today,
		await fetchQuery(api.semesterPlanning.semesters.queries.listOpenForApplications, {}),
	);
	if (!semester) return null;

	return (
		<div className="mx-4 max-w-6xl sm:mx-auto sm:w-full sm:px-6">
			<ApplyForEventCardContent semester={semester} today={today} href={APPLY_HREF} />
		</div>
	);
}
