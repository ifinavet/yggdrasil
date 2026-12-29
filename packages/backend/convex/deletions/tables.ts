export const SOFT_DELETED_TABLES = [
	"accessRights",
	"billingAddresses",
	"boardPositions",
	"companies",
	"companyApplicationActivity",
	"companyApplicationConfirmations",
	"companyApplicationOffers",
	"companyApplications",
	"companyContacts",
	"eventOrganizers",
	"events",
	"internalGroups",
	"internals",
	"invoices",
	"jobListings",
	"pendingCompanyApplications",
	"registrations",
	"semesterDates",
	"semesterPlanEvents",
	"semesters",
] as const;

export type SoftDeletedTable = (typeof SOFT_DELETED_TABLES)[number];

export const NEVER_HARD_DELETED = [...SOFT_DELETED_TABLES, "points"] as const;

export type GuardedTable = (typeof NEVER_HARD_DELETED)[number];

export const DELETION_KINDS = [
	"billingAddress",
	"boardPosition",
	"company",
	"companyApplication",
	"companyContact",
	"draftEvent",
	"internalGroup",
	"internalMember",
	"jobListing",
	"planEvent",
	"point",
	"registration",
	"semester",
] as const;

export type DeletionKind = (typeof DELETION_KINDS)[number];
