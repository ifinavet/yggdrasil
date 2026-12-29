import { subYears } from "date-fns";

export const FORMER_MEMBER_RETENTION_YEARS = 2;

export function getFormerMemberCutoff(now: number) {
	return subYears(now, FORMER_MEMBER_RETENTION_YEARS).getTime();
}

export const ORGANIZATION_GUIDE_STORAGE_KEY = "organization-guide-seen";

export const ORGANIZATION_GUIDE_STEPS = ["board", "add", "remove", "slack"] as const;

export type OrganizationGuideStep = (typeof ORGANIZATION_GUIDE_STEPS)[number];
