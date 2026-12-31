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
import { billingFields, companyChanges, companyProfile, savedBilling } from "../companies/schema";
import { softDeleteFields } from "../deletions/fields";
import { buildLiteralUnion } from "../lib/validators";
import { studentDegree } from "../users/students/schema";

export const semesterTerm = buildLiteralUnion(SEMESTER_TERMS);

export const applicationPeriodStatus = v.union(
	v.literal("draft"),
	v.literal("open"),
	v.literal("closed"),
);

export const applicationStatus = buildLiteralUnion(APPLICATION_STATUSES);

export const rejectionReason = buildLiteralUnion(REJECTION_REASONS);

export const declineReason = buildLiteralUnion(DECLINE_REASONS);

export const venue = buildLiteralUnion(APPLICATION_VENUES);

export const wantsToUseEscape = buildLiteralUnion(ESCAPE_ANSWERS);

export const foodPurchaser = buildLiteralUnion(FOOD_PURCHASERS);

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

export const activityActor = v.union(
	v.literal("internal"),
	v.literal("company"),
	v.literal("system"),
);

const registryCode = v.object({
	code: v.string(),
	description: v.string(),
});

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

export const applicationForm = v.object({
	orgNumber: v.string(),
	newCompany: v.optional(companyProfile),
	companyChanges: v.optional(companyChanges),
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
	billing: billingFields,
	targetDegrees: v.array(studentDegree),
	targetStudyPrograms: v.array(v.string()),
	additionalInfo: v.optional(v.string()),
	consent: v.boolean(),
});

export const semesterPlanningSchema = {
	companyInterest: defineTable({
		companyName: v.string(),
		email: v.string(),
		companyId: v.optional(v.id("companies")),
	}).index("by_email", ["email"]),

	semesters: defineTable({
		year: v.number(),
		term: semesterTerm,
		applicationDeadline: v.optional(v.string()),
		hardDeadline: v.optional(v.boolean()),
		status: applicationPeriodStatus,
		infoText: v.optional(v.string()),
		termsUrl: v.optional(v.string()),
		termsFileId: v.optional(v.id("_storage")),
		confirmEmailSubject: v.optional(v.string()),
		confirmEmailText: v.optional(v.string()),
		defaultEventStartTime: v.optional(v.string()),
		planFinalizedAt: v.optional(v.number()),
		planFinalizedBy: v.optional(v.id("users")),
		unconfirmedApplicationCount: v.optional(v.number()),
		studentSnapshotAt: v.optional(v.number()),
		studentSnapshotProgress: v.optional(v.object({ at: v.number(), cursor: v.string() })),
		importKey: v.optional(v.string()),
		...softDeleteFields,
	})
		.index("by_year_and_term", ["year", "term"])
		.index("by_status", ["status"])
		.index("by_termsFileId", ["termsFileId"])
		.index("by_importKey", ["importKey"]),

	semesterDates: defineTable({
		semesterId: v.id("semesters"),
		date: v.string(),
		closedLabel: v.optional(v.string()),
		...softDeleteFields,
	}).index("by_semesterId_and_date", ["semesterId", "date"]),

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
		submissionId: v.optional(v.string()),
		formVersion: v.number(),
		orgNumber: v.string(),
		companyId: v.optional(v.id("companies")),
		newCompany: v.optional(companyProfile),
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
		billing: savedBilling,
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
		foodItem: v.optional(v.id("foodItems")),
		room: v.optional(v.string()),
		eventId: v.optional(v.id("events")),
		...softDeleteFields,
	})
		.index("by_semesterId_and_status", ["semesterId", "status"])
		.index("by_semesterId_and_assignedDate", ["semesterId", "assignedDate"])
		.index("by_semesterId_and_orgNumber", ["semesterId", "orgNumber"])
		.index("by_orgNumber", ["orgNumber"])
		.index("by_companyId", ["companyId"])
		.index("by_eventId", ["eventId"])
		.index("by_submissionId", ["submissionId"])
		.index("by_newCompany_logo", ["newCompany.logo"]),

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
		.index("by_applicationId", ["applicationId"])
		.index("by_status_and_respondedAt", ["status", "respondedAt"]),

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
		.index("by_semesterId", ["semesterId"])
		.index("by_form_newCompany_logo", ["form.newCompany.logo"])
		.index("by_form_companyChanges_logo", ["form.companyChanges.logo"]),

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

	companyApplicationConfirmations: defineTable({
		pendingId: v.id("pendingCompanyApplications"),
		tokenHash: v.string(),
		expiresAt: v.number(),
		usedAt: v.optional(v.number()),
		emailId: v.optional(v.id("emails")),
		...softDeleteFields,
	})
		.index("by_tokenHash", ["tokenHash"])
		.index("by_pendingId", ["pendingId"]),
};
