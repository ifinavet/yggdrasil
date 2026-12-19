import { expect, test } from "@playwright/test";
import {
	admissionsOverview,
	bifrostUrl,
	clearCookieNotice,
	resetAdmissions,
} from "./production-helpers";

test("the board sees scheduling limits and can add parallel rooms", async ({ page }) => {
	await resetAdmissions("open");
	await page.goto(`${bifrostUrl}/admissions`);
	await clearCookieNotice(page);
	await page.getByRole("button", { name: "Innstillinger", exact: true }).click();
	const settings = page.getByRole("dialog", { name: "Opptaksinnstillinger" });
	await expect(settings).toContainText("48 timer");
	await settings.getByLabel("Ekstra rom", { exact: true }).fill("Java, Ada");
	await settings.getByRole("button", { name: "Lagre innstillinger" }).click();
	await expect(settings).toBeHidden();
	expect((await admissionsOverview())?.period.additionalRooms).toEqual(["Java", "Ada"]);
	await page.getByRole("button", { name: "Kalendere", exact: true }).click();
	await expect(page.getByRole("dialog", { name: "Kalendere" })).toContainText(
		"2 intervjuere har valgt kalender",
	);
});
