import { expect, test } from "@playwright/test";
import { formatOsloDate } from "@workspace/shared/time";
import {
	admissionsOverview,
	bifrostUrl,
	clearCookieNotice,
	resetAdmissions,
} from "./production-helpers";

test("a deadline edit preserves all submitted applications and the original opening time", async ({
	page,
}) => {
	await resetAdmissions("open");
	const initial = await admissionsOverview();
	if (!initial) throw new Error("Missing intake");
	await page.goto(`${bifrostUrl}/admissions`);
	await clearCookieNotice(page);
	await page.getByRole("button", { name: "Innstillinger", exact: true }).click();
	const dialog = page.getByRole("dialog", { name: "Opptaksinnstillinger" });
	await expect(dialog.getByLabel("Åpner kl.", { exact: true })).toBeDisabled();
	const time =
		formatOsloDate(initial.period.applicationEndAt, "HH:mm") === "18:30" ? "18:00" : "18:30";
	await dialog.getByLabel("Frist kl.", { exact: true }).fill(time);
	await dialog.getByRole("button", { name: "Lagre innstillinger" }).click();
	await expect(dialog).toBeHidden();
	const current = await admissionsOverview();
	if (!current) throw new Error("Intake disappeared");
	expect(formatOsloDate(current.period.applicationEndAt, "HH:mm")).toBe(time);
	expect(current.period.applicationStartAt).toBe(initial.period.applicationStartAt);
	expect(current.candidates.map((row) => row._id)).toEqual(
		initial.candidates.map((row) => row._id),
	);
});

test("discarding the schedule keeps applicants available for new interviews", async ({ page }) => {
	await resetAdmissions("planned");
	const before = await admissionsOverview();
	expect(before?.interviews.length).toBeGreaterThan(0);
	await page.goto(`${bifrostUrl}/admissions`);
	await clearCookieNotice(page);
	await page.getByRole("button", { name: "Innstillinger", exact: true }).click();
	await page.getByRole("button", { name: "Fjern utkast", exact: true }).click();
	const confirm = page.getByRole("alertdialog", { name: "Fjerne intervjuutkast?" });
	await expect(confirm).toContainText("Ingen e-post sendes");
	expect((await admissionsOverview())?.interviews).toEqual(before?.interviews);
	await confirm.getByRole("button", { name: "Fjern utkast", exact: true }).click();
	await expect(confirm).toBeHidden();
	const current = await admissionsOverview();
	expect(current?.interviews).toEqual([]);
	expect(current?.candidates.map((row) => row._id)).toEqual(
		before?.candidates.map((row) => row._id),
	);
});
