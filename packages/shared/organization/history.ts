import { CONTACT_FIELDS } from "./contact";

export const MEMBER_FIELDS = [
	...CONTACT_FIELDS,
	"joined",
	"position",
	"group",
	"termEndsOn",
	"positionEmail",
	"role",
	"uioEmail",
	"semesterPlanAccess",
] as const;

export type MemberField = (typeof MEMBER_FIELDS)[number];
