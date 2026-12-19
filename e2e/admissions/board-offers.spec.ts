import { expect, test } from "@playwright/test";
import {
	admissionsOverview,
	bifrostUrl,
	clearCookieNotice,
	convexUrl,
	resetAdmissions,
} from "./production-helpers";
import { LocalDatabase } from "./seed-database";

test("a single offer starts unassigned and stays a draft until reviewed", async ({ page }) => {
	await resetAdmissions("open");
	const candidate = (await admissionsOverview())?.candidates.find((row) => row.groupId);
	if (!candidate) throw new Error("Missing group preference");
	await page.goto(bifrostUrl + "/admissions");
	await clearCookieNotice(page);
	await page.getByRole("button", { name: "Utvelgelse", exact: true }).click();
	await page.getByRole("combobox", { name: "Flytt " + candidate.name, exact: true }).click();
	await page.getByRole("option", { name: "Tatt opp", exact: true }).click();
	const offer = page.getByRole("dialog", { name: "Tilbud til " + candidate.name });
	await expect(offer).toContainText("gjelder bare " + candidate.name);
	await expect(offer.getByRole("combobox", { name: "Arbeidsgruppe (valgfritt)" })).toContainText(
		"Fordeles senere",
	);
	await offer.getByLabel("Navet-adresse").fill("new@ifinavet.no");
	await offer.getByRole("button", { name: "Lagre utkast" }).click();
	await expect(page.getByText(/Utkast lagret. Ingen e-post er sendt/).first()).toBeVisible();
	expect(
		(await admissionsOverview())?.jobs.filter((job) => job.kind === "send_decision"),
	).toHaveLength(0);
	await page.reload();
	await page.getByRole("button", { name: /^Kandidater/ }).click();
	await page.getByRole("button", { name: candidate.name, exact: true }).click();
	await page.getByRole("button", { name: "Se gjennom og send tilbud" }).click();
	const preview = page.getByRole("alertdialog", { name: "Sende tilbudet?" });
	await expect(preview.frameLocator("iframe").locator("body")).toContainText("plass i Navet.");
	await preview.getByRole("button", { name: "Avbryt" }).click();
	expect(
		(await admissionsOverview())?.jobs.filter((job) => job.kind === "send_decision"),
	).toHaveLength(0);
});

test("decision and reply stay distinct for offers accepted and declined", async ({ page }) => {
	await resetAdmissions("decisions");
	const candidates = (await admissionsOverview())?.candidates ?? [];
	const applicant = candidates.find((row) => row.offerStatus === "pending");
	if (!applicant) throw new Error("Missing offer");
	const db = new LocalDatabase(convexUrl);
	await db.patch("admissionApplications", applicant._id, { offerStatus: "declined" });
	await page.goto(bifrostUrl + "/admissions");
	await clearCookieNotice(page);
	await page.getByRole("button", { name: /^Kandidater/ }).click();
	const row = page.getByRole("row").filter({ hasText: applicant.name });
	await expect(row.getByText("Tatt opp", { exact: true })).toHaveClass(/emerald/);
	await expect(row.getByText("Takket nei", { exact: true })).toHaveClass(/red-/);
	await expect(page.getByText("Avslått", { exact: true }).first()).toHaveClass(/red-/);
	await db.patch("admissionApplications", applicant._id, { offerStatus: "accepted" });
	await expect(row.getByText("Takket ja", { exact: true })).toHaveClass(/emerald/);
});
