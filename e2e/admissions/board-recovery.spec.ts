import { expect, test } from "@playwright/test";
import { captureScreenshot } from "./capture-screenshot";
import {
	admissionsOverview,
	bifrostUrl,
	clearCookieNotice,
	huginUrl,
	resetAdmissions,
} from "./production-helpers";

test("seeded failed reminders retry the same native workflows without duplicating jobs", async ({
	page,
}) => {
	await resetAdmissions("delivery-failed");
	const overview = await admissionsOverview();
	const before = overview?.jobs;
	const applicant = overview?.candidates.find((row) => row._id === before?.[0]?.applicationId);
	if (!applicant) throw new Error("Missing reminder recipient");
	await page.goto(`${bifrostUrl}/admissions`);
	await clearCookieNotice(page);
	await expect(page.getByRole("button", { name: "Prøv igjen", exact: true })).toHaveCount(2);
	await expect(
		page.getByText(`${applicant.name} (${applicant.email})`, { exact: true }),
	).toHaveCount(2);
	await expect(
		page.getByText("Handlingen feilet. Prøv igjen eller følg opp manuelt.", { exact: true }),
	).toHaveCount(2);
	await captureScreenshot(
		page,
		"board",
		"live-18-delivery-failure.png",
		page.getByRole("heading", { name: "Opptak", exact: true }),
	);
	await page.getByRole("button", { name: "Prøv igjen", exact: true }).first().click();
	await expect(page.getByRole("button", { name: "Prøv igjen", exact: true })).toHaveCount(1);
	await page.getByRole("button", { name: "Prøv igjen", exact: true }).click();
	await expect(page.getByRole("button", { name: "Prøv igjen", exact: true })).toHaveCount(0);
	await expect
		.poll(async () => (await admissionsOverview())?.jobs.map((job) => job.state))
		.toEqual(["inProgress", "inProgress"]);
	expect((await admissionsOverview())?.jobs.map((job) => job.workflowId)).toEqual(
		before?.map((job) => job.workflowId),
	);
	await page.reload();
	await expect(page.getByRole("heading", { name: "Opptak", exact: true })).toBeVisible();
	expect((await admissionsOverview())?.jobs).toHaveLength(2);
});

test("deliveryIssues: bounced invitation", async ({ page, context }) => {
	await resetAdmissions("delivery-failed");
	await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: bifrostUrl });
	await page.goto(`${bifrostUrl}/admissions`);
	await clearCookieNotice(page);
	await expect(
		page.getByText("Mottakerens server avviste e-posten.", { exact: false }),
	).toBeVisible();
	await page.getByRole("button", { name: "Kopier lenke til Hugin" }).click({ timeout: 5000 });
	const link = new URL(await page.evaluate(() => navigator.clipboard.readText()));
	expect(link.origin).toBe(huginUrl);
	expect(link.pathname).toBe("/admissions");
	expect(link.search).toBe("");
	expect(link.hash).toBe("");
	expect((await admissionsOverview())?.deliveryIssues[0]?.status).toBe("bounced");
});
