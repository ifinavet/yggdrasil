export const HIDDEN_WHEN_DELETED = [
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

export type SoftDeletedTable = (typeof HIDDEN_WHEN_DELETED)[number];

export const NEVER_HARD_DELETED = [...HIDDEN_WHEN_DELETED, "points"] as const;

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
