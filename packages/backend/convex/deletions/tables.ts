export const HIDDEN_WHEN_DELETED = ["companies", "jobListings", "jobListingContacts"] as const;

export type SoftDeletedTable = (typeof HIDDEN_WHEN_DELETED)[number];

export const NEVER_HARD_DELETED = [...HIDDEN_WHEN_DELETED, "points"] as const;

export type GuardedTable = (typeof NEVER_HARD_DELETED)[number];

export const DELETION_KINDS = ["company", "jobListing"] as const;

export type DeletionKind = (typeof DELETION_KINDS)[number];
