import { BIFROST_URL } from "@workspace/shared/constants";
import {
	ESCAPE_LABELS,
	FOOD_PURCHASER_LABELS,
	semesterName,
	VENUE_LABELS,
} from "@workspace/shared/semester/labels";
import { formatOsloDate } from "@workspace/shared/time";
import { v } from "convex/values";
import type { Doc } from "../../_generated/dataModel";
import { internalMutation, internalQuery } from "../../_generated/server";
import { findProduct } from "../../products/helpers";

export const SHEET_HEADER = [
	"Mottatt",
	"Bedrift",
	"Org.nr.",
	"Kontaktperson",
	"E-post",
	"Telefon",
	"Type",
	"Studenter",
	"Beskrivelse",
	"Datoer",
	"Datoønsker",
	"Sted",
	"Mat og drikke",
	"Hvem kjøper",
	"Escape",
	"Faktura e-post",
	"Fakturainfo",
	"EHF",
	"Annet",
	"Bifrost",
] as const;

const yesNo = (value: boolean | undefined) => (value ? "Ja" : "Nei");

export function applicationSheetRow(
	application: Doc<"companyApplications">,
	typeName: string,
): string[] {
	const { minStudents, maxStudents, billing } = application;
	return [
		formatOsloDate(application.consent.consentedAt, "yyyy-MM-dd HH:mm"),
		application.registry.name,
		application.orgNumber,
		application.contact.name,
		application.contact.email,
		application.contact.phone,
		typeName,
		minStudents === maxStudents ? String(maxStudents) : `${minStudents}–${maxStudents}`,
		application.description,
		application.availableDates.join(", "),
		application.datePreferences ?? "",
		VENUE_LABELS[application.venue],
		yesNo(application.foodAndDrinks),
		application.foodAndDrinks ? FOOD_PURCHASER_LABELS[application.foodPurchasedBy] : "",
		ESCAPE_LABELS[application.wantsToUseEscape],
		billing.email ?? "",
		billing.details ?? "",
		yesNo(billing.ehfInvoice),
		application.additionalInfo ?? "",
		`${BIFROST_URL}/semesterplan/soknad/${application._id}`,
	];
}

export const forSheet = internalQuery({
	args: { applicationId: v.id("companyApplications") },
	returns: v.union(
		v.null(),
		v.object({ title: v.string(), row: v.array(v.string()), added: v.boolean() }),
	),
	handler: async (ctx, { applicationId }) => {
		const application = await ctx.db.get(applicationId);
		const semester = application && (await ctx.db.get(application.semesterId));
		if (!application || !semester) return null;
		return {
			title: semesterName(semester.term, semester.year),
			row: applicationSheetRow(application, (await findProduct(ctx, application))?.name ?? ""),
			added: application.sheetRowAddedAt !== undefined,
		};
	},
});

export const markAdded = internalMutation({
	args: { applicationId: v.id("companyApplications") },
	returns: v.null(),
	handler: async (ctx, { applicationId }) => {
		if (await ctx.db.get(applicationId)) {
			await ctx.db.patch(applicationId, { sheetRowAddedAt: Date.now() });
		}
		return null;
	},
});

export const missingInSemester = internalQuery({
	args: { semesterId: v.id("semesters") },
	returns: v.array(v.id("companyApplications")),
	handler: async (ctx, { semesterId }) => {
		const applications = await ctx.db
			.query("companyApplications")
			.withIndex("by_semesterId_and_status", (q) => q.eq("semesterId", semesterId))
			.take(1000);
		return applications
			.filter((application) => application.sheetRowAddedAt === undefined)
			.sort((a, b) => a.consent.consentedAt - b.consent.consentedAt)
			.map((application) => application._id);
	},
});
