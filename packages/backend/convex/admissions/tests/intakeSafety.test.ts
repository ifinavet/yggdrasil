import { expect, it } from "vitest";
import {
	buildApplicationFields,
	createApplicationFixture,
	insertInterview,
} from "../../../test/admissions-fixtures";
import { insertUser } from "../../../test/fixtures";
import { api } from "../../_generated/api";

it("closing requires the undecided count", async () => {
	const { adminClient, applicantClient, periodId } = await createApplicationFixture();
	await expect(
		adminClient.mutation(api.admissions.mutations.closePeriod, { periodId }),
	).rejects.toThrow("1 uten vedtak");
	await expect(
		applicantClient.mutation(api.admissions.mutations.closePeriod, { periodId, force: true }),
	).rejects.toThrow();
	const overview = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	expect(overview?.candidates).toHaveLength(1);
	await expect(
		adminClient.mutation(api.admissions.mutations.closePeriod, {
			periodId,
			force: true,
			expectedCounts: { undecided: 0, pendingOffers: 0, futureInterviews: 0, unsentDecisions: 0 },
		}),
	).rejects.toThrow("Antallet er endret");
	await adminClient.mutation(api.admissions.mutations.closePeriod, {
		periodId,
		force: true,
		expectedReview: overview?.closeReview,
		expectedCounts: { undecided: 1, pendingOffers: 0, futureInterviews: 0, unsentDecisions: 0 },
	});
	expect(
		await applicantClient.query(api.admissions.queries.applicationContext, { now: Date.now() }),
	).toBeNull();
});

it("an old confirmation cannot cancel a new interview", async () => {
	const { adminClient, periodId, t, applicationId } = await createApplicationFixture();
	await insertInterview(t, periodId, applicationId);
	await expect(
		adminClient.mutation(api.admissions.mutations.closePeriod, {
			periodId,
			force: true,
			expectedCounts: { undecided: 1, pendingOffers: 0, futureInterviews: 0, unsentDecisions: 0 },
		}),
	).rejects.toThrow("Antallet er endret");
	await expect(
		adminClient.mutation(api.admissions.mutations.closePeriod, {
			periodId,
			force: true,
		}),
	).rejects.toThrow("Antallet er endret. Last inn siden på nytt");
});

it.each(["application", "interview"])("closePeriod: replaced %s", async (item) => {
	const { t, adminClient, applicationId, periodId } = await createApplicationFixture();
	const interviewId = await insertInterview(t, periodId, applicationId);
	const overview = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	if (!overview) throw new Error("Missing overview");
	const bystander = await insertUser(t, "other@example.test");
	await t.run((ctx) => ctx.db.delete(interviewId));
	if (item === "application") {
		await t.run((ctx) => ctx.db.patch(applicationId, { status: "withdrawn" }));
		const replacement = await t.run((ctx) =>
			ctx.db.insert("admissionApplications", buildApplicationFields(periodId, bystander._id)),
		);
		await insertInterview(t, periodId, replacement);
	} else {
		await insertInterview(t, periodId, applicationId);
	}
	await expect(
		adminClient.mutation(api.admissions.mutations.closePeriod, {
			periodId,
			force: true,
			expectedReview: overview.closeReview,
			expectedCounts: { undecided: 1, pendingOffers: 0, futureInterviews: 1, unsentDecisions: 0 },
		}),
	).rejects.toThrow("Kontroller kandidatene");
	expect((await t.run((ctx) => ctx.db.get(periodId)))?.status).toBe("open");
});
