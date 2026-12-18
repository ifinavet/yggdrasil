import { expect, it } from "vitest";
import { admissionApplicationFixture, insertInterview } from "../../../test/admissions-fixtures";
import { api } from "../../_generated/api";

it("closing requires the undecided count", async () => {
	const { adminClient, applicantClient, periodId } = await admissionApplicationFixture();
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
		expectedCounts: { undecided: 1, pendingOffers: 0, futureInterviews: 0, unsentDecisions: 0 },
	});
	expect(
		await applicantClient.query(api.admissions.queries.applicationContext, { now: Date.now() }),
	).toBeNull();
});

it("an old confirmation cannot cancel a new interview", async () => {
	const { adminClient, periodId, t, applicationId } = await admissionApplicationFixture();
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
