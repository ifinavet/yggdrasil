import {
	APPLICATION_STATUSES,
	APPLICATION_VENUES,
	DECLINE_REASONS,
	ESCAPE_ANSWERS,
	FOOD_PURCHASERS,
	REJECTION_REASONS,
} from "@workspace/shared/semester/labels";
import { SEMESTER_TERMS } from "@workspace/shared/time";
import { defineTable } from "convex/server";
import { v } from "convex/values";
import { softDeleteFields } from "../deletions/fields";
import { literalUnion } from "../lib/validators";
import { studentDegree } from "../users/students/schema";

// Calendar days are Oslo-local "YYYY-MM-DD" strings, so a Tuesday never shifts with the time zone.
// Moments (sent, responded, consented) are epoch milliseconds, like the rest of the backend.

export const semesterTerm = literalUnion(SEMESTER_TERMS);

// Whether companies can apply for the semester. `draft` means the semester exists but is not yet
// open for applications, `open` means it accepts them, and `closed` means the deadline has passed.
export const applicationPeriodStatus = v.union(
	v.literal("draft"),
	v.literal("open"),
	v.literal("closed"),
);

export const applicationStatus = literalUnion(APPLICATION_STATUSES);

export const rejectionReason = literalUnion(REJECTION_REASONS);

export const declineReason = literalUnion(DECLINE_REASONS);

export const venue = literalUnion(APPLICATION_VENUES);

export const wantsToUseEscape = literalUnion(ESCAPE_ANSWERS);

// Who buys the food and drinks for the event.
export const foodPurchaser = literalUnion(FOOD_PURCHASERS);

// Why a company cannot apply: deleted from, bankrupt or being wound up in Enhetsregisteret.
export const blockedReason = v.union(
	v.literal("deleted"),
	v.literal("bankrupt"),
	v.literal("liquidation"),
);

export const offerStatus = v.union(
	v.literal("pending"),
	v.literal("accepted"),
	v.literal("new_date_requested"),
	v.literal("declined"),
	v.literal("superseded"),
);

export const applicationActivityType = v.union(
	v.literal("submitted"),
	v.literal("status_changed"),
	v.literal("date_assigned"),
	v.literal("date_cleared"),
	v.literal("event_linked"),
	v.literal("details_changed"),
);

// Who performed an activity: a Navet member, the company itself or the system.
export const activityActor = v.union(
	v.literal("internal"),
	v.literal("company"),
	v.literal("system"),
);

// A brreg code with its description, such as the organisation form or industry code.
const registryCode = v.object({
	code: v.string(),
	description: v.string(),
});

// The Enhetsregisteret entity as it was when the company applied, fetched again on the server at
// submission. Bifrost shows the application as submitted even if brreg changes later or is down.
export const brregSnapshotAtSubmission = v.object({
	name: v.string(),
	organizationForm: registryCode,
	businessAddress: v.optional(
		v.object({
			addressLines: v.array(v.string()),
			postalCode: v.optional(v.string()),
			city: v.optional(v.string()),
			countryCode: v.optional(v.string()),
		}),
	),
	industry: v.optional(registryCode),
	website: v.optional(v.string()),
	employeeCount: v.optional(v.number()),
	fetchedAt: v.number(),
});

export const applicationContact = v.object({
	name: v.string(),
	email: v.string(),
	phone: v.string(),
});

/** How Navet invoices the company: an email address, free text, or both. */
export const applicationBilling = v.object({
	email: v.optional(v.string()),
	details: v.optional(v.string()),
	ehfInvoice: v.optional(v.boolean()),
});

/** What the Hugin form sends. The shared Zod schema checks the details. */
export const applicationForm = v.object({
	orgNumber: v.string(),
	contact: applicationContact,
	productId: v.id("products"),
	minStudents: v.number(),
	maxStudents: v.number(),
	description: v.string(),
	availableDates: v.array(v.string()),
	datePreferences: v.optional(v.string()),
	venue,
	wantsToUseEscape,
	foodAndDrinks: v.boolean(),
	foodPurchasedBy: foodPurchaser,
	billing: applicationBilling,
	targetDegrees: v.array(studentDegree),
	targetStudyPrograms: v.array(v.string()),
	additionalInfo: v.optional(v.string()),
	consent: v.boolean(),
});

export const semesterPlanningSchema = {
	/**
	 * Companies that asked on Hugin to hear when applications open. Each gets one email when a
	 * semester opens, and is then deleted.
	 */
	companyInterest: defineTable({
		companyName: v.string(),
		email: v.string(),
	}).index("by_email", ["email"]),

	semesters: defineTable({
		year: v.number(),
		term: semesterTerm,
		// Set by a human in Bifrost. A semester created by the rollover cron starts without them.
		firstDate: v.optional(v.string()),
		lastDate: v.optional(v.string()),
		applicationDeadline: v.optional(v.string()),
		// With a hard deadline, Hugin stops taking applications after the deadline day. Otherwise
		// they are taken until an editor closes the semester.
		hardDeadline: v.optional(v.boolean()),
		status: applicationPeriodStatus,
		infoText: v.optional(v.string()),
		termsUrl: v.optional(v.string()),
		// The standard terms as a PDF, shown in Hugin. Wins over `termsUrl`, which older semesters have.
		termsFileId: v.optional(v.id("_storage")),
		// The email with the confirm link, written by an editor. Empty means the default text in
		// packages/shared/semester/confirm-email.ts.
		confirmEmailSubject: v.optional(v.string()),
		confirmEmailText: v.optional(v.string()),
		// When events made from the plan start, as "HH:mm". Set by a human in Bifrost.
		defaultEventStartTime: v.optional(v.string()),
		planFinalizedAt: v.optional(v.number()),
		planFinalizedBy: v.optional(v.id("users")),
		unconfirmedApplicationCount: v.optional(v.number()),
		studentSnapshotAt: v.optional(v.number()),
		studentSnapshotProgress: v.optional(v.object({ at: v.number(), cursor: v.string() })),
		...softDeleteFields,
	})
		.index("by_year_and_term", ["year", "term"])
		.index("by_status", ["status"]),

	semesterDates: defineTable({
		semesterId: v.id("semesters"),
		date: v.string(),
		closedLabel: v.optional(v.string()),
		...softDeleteFields,
	}).index("by_semesterId_and_date", ["semesterId", "date"]),

	// Events an editor put in the plan by hand, or imported from the calendar, on top of the ones
	// applications make. The plan shows them on the Oslo day of their eventStart.
	semesterPlanEvents: defineTable({
		semesterId: v.id("semesters"),
		eventId: v.id("events"),
		addedBy: v.id("users"),
		...softDeleteFields,
	})
		.index("by_semesterId", ["semesterId"])
		.index("by_eventId", ["eventId"]),

	companyApplications: defineTable({
		semesterId: v.id("semesters"),
		// One-time id from the Hugin form, so a double click or retry saves one application.
		submissionId: v.optional(v.string()),
		formVersion: v.number(),
		orgNumber: v.string(),
		registry: brregSnapshotAtSubmission,
		contact: applicationContact,
		productId: v.id("products"),
		minStudents: v.number(),
		maxStudents: v.number(),
		description: v.string(),
		availableDates: v.array(v.string()),
		datePreferences: v.optional(v.string()),
		venue: venue,
		wantsToUseEscape: wantsToUseEscape,
		foodAndDrinks: v.boolean(),
		foodPurchasedBy: foodPurchaser,
		billing: applicationBilling,
		targetDegrees: v.array(studentDegree),
		targetStudyPrograms: v.array(v.string()),
		additionalInfo: v.optional(v.string()),
		consent: v.object({
			version: v.string(),
			consentedAt: v.number(),
		}),

		submittedAt: v.optional(v.number()),
		productPriceOre: v.optional(v.number()),
		rejectionReason: v.optional(rejectionReason),
		status: applicationStatus,
		assignedDate: v.optional(v.string()),
		responsibleUserId: v.optional(v.id("users")),
		helperUserIds: v.optional(v.array(v.id("users"))),
		orgResponsibleUserId: v.optional(v.id("users")),
		internalNotes: v.optional(v.string()),
		food: v.optional(v.string()),
		room: v.optional(v.string()),
		eventId: v.optional(v.id("events")),
		// When the application was added as a row to the Google Sheet copy, if it has been.
		sheetRowAddedAt: v.optional(v.number()),
		...softDeleteFields,
	})
		.index("by_semesterId_and_status", ["semesterId", "status"])
		.index("by_semesterId_and_assignedDate", ["semesterId", "assignedDate"])
		.index("by_semesterId_and_orgNumber", ["semesterId", "orgNumber"])
		.index("by_orgNumber", ["orgNumber"])
		.index("by_eventId", ["eventId"])
		.index("by_submissionId", ["submissionId"]),

	companyApplicationOffers: defineTable({
		applicationId: v.id("companyApplications"),
		date: v.string(),
		productId: v.id("products"),
		maxStudents: v.number(),
		// The token in the offer link. It is stored as is, so an editor can copy the link again for
		// Navet to email by hand; only editors can read it.
		linkToken: v.string(),
		sentAt: v.number(),
		sentBy: v.id("users"),
		productPriceOre: v.optional(v.number()),
		declineReason: v.optional(declineReason),
		status: offerStatus,
		respondedAt: v.optional(v.number()),
		acceptedTermsUrl: v.optional(v.string()),
		requestedDates: v.optional(v.array(v.string())),
		...softDeleteFields,
	})
		.index("by_linkToken", ["linkToken"])
		.index("by_applicationId", ["applicationId"]),

	companyApplicationActivity: defineTable({
		applicationId: v.id("companyApplications"),
		type: applicationActivityType,
		actor: activityActor,
		actorUserId: v.optional(v.id("users")),
		fromStatus: v.optional(applicationStatus),
		toStatus: v.optional(applicationStatus),
		date: v.optional(v.string()),
		offerId: v.optional(v.id("companyApplicationOffers")),
		comment: v.optional(v.string()),
		...softDeleteFields,
	}).index("by_applicationId", ["applicationId"]),

	/**
	 * An application sent from Hugin and waiting for the contact person to confirm it by email. It
	 * becomes a `companyApplications` row when the link is used, and is deleted when its last link
	 * expires.
	 */
	pendingCompanyApplications: defineTable({
		semesterId: v.id("semesters"),
		submissionId: v.string(),
		form: applicationForm,
		registry: brregSnapshotAtSubmission,
		submittedAt: v.number(),
		productPriceOre: v.optional(v.number()),
		applicationId: v.optional(v.id("companyApplications")),
		...softDeleteFields,
	})
		.index("by_submissionId", ["submissionId"])
		.index("by_semesterId", ["semesterId"]),

	semesterStudentSnapshots: defineTable({
		semesterId: v.id("semesters"),
		studentId: v.id("students"),
		studyProgram: v.string(),
		degree: studentDegree,
		year: v.number(),
	})
		.index("by_semesterId", ["semesterId"])
		.index("by_studentId", ["studentId"]),

	companyInterestHistory: defineTable({
		companyName: v.string(),
	}),

	/** One emailed link per send; a resend adds a row. Only the token's hash is stored. */
	companyApplicationConfirmations: defineTable({
		pendingId: v.id("pendingCompanyApplications"),
		tokenHash: v.string(),
		expiresAt: v.number(),
		usedAt: v.optional(v.number()),
		...softDeleteFields,
	})
		.index("by_tokenHash", ["tokenHash"])
		.index("by_pendingId", ["pendingId"]),
};
