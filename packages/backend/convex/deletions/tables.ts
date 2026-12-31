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

export const GUARDED_TABLES = [...SOFT_DELETED_TABLES, "points"] as const;

export type GuardedTable = (typeof GUARDED_TABLES)[number];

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
