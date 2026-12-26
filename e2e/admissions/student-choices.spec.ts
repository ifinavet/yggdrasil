import { expect, type Page, test } from "@playwright/test";
import {
	admissionsOverview,
	clearCookieNotice,
	huginUrl,
	midgardUrl,
	resetAdmissions,
} from "./production-helpers";

async function admissionsLink(page: Page, name: string) {
	const link = page.getByRole("link", { name, exact: true });
	const standard = page.getByRole("link", { name: "Les mer om Navet", exact: true });
	await expect(link).toBeVisible();
	const dimensions = (element: Element) => {
		const style = getComputedStyle(element);
		return [
			style.borderRadius,
			style.height,
			style.fontWeight,
			style.paddingInline,
			style.backgroundColor,
			style.color,
		];
	};
	await expect.poll(() => link.evaluate(dimensions)).toEqual(await standard.evaluate(dimensions));
	return link;
}

test("a new applicant can follow the invitation at phone width", async ({ page }) => {
	await resetAdmissions("open");
	await page.setViewportSize({ width: 360, height: 760 });
	await page.goto(midgardUrl);
	await clearCookieNotice(page);
	await expect(page.getByText("Bli med i Navet!", { exact: true })).toBeVisible();
	const apply = await admissionsLink(page, "Søk nå");
	await apply.click();
	await expect(page).toHaveURL(`${huginUrl}/admissions`);
	await clearCookieNotice(page);
	await expect(
		page.getByText("Bare administratorer i Navet kan lese søknaden din.", { exact: true }),
	).toBeVisible();
	await expect(page.getByText(/de som behandler/)).toHaveCount(0);
	await expect(page.getByText(/konfidensielt/)).toBeVisible();
	await expect(page.getByText(/bare til opptaket og til statistikk uten navn/)).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test("different days and split shifts survive saving a draft", async ({ page }) => {
	await resetAdmissions("open");
	await page.goto(`${huginUrl}/admissions`);
	await clearCookieNotice(page);
	await page.getByRole("button", { name: "Ja", exact: true }).click();
	await page
		.getByRole("button", { name: /^Fjern/ })
		.first()
		.click();
	const days = page.getByRole("checkbox", { name: /^Velg / });
	await days.nth(0).check();
	await days.nth(1).check();
	const starts = page.getByLabel("Fra", { exact: true });
	const ends = page.getByLabel("Til", { exact: true });
	await expect(starts).toHaveCount(2);
	await starts.nth(1).fill("13:00");
	await ends.nth(1).fill("15:30");
	await starts.first().fill("09:07");
	await expect(page.getByRole("button", { name: "Lagre utkast" })).toBeDisabled();
	await starts.first().fill("09:00");
	await page.getByRole("button", { name: "Legg til tidsrom", exact: true }).first().click();
	await starts.nth(1).fill("11:00");
	await ends.nth(1).fill("12:00");
	await expect(page.getByText("3 tidsrom valgt")).toBeVisible();
	await page.getByRole("button", { name: "Lagre utkast" }).click();
	await expect(page.getByText("Utkastet er lagret.")).toBeVisible();
	await page.reload();
	await expect(starts.nth(1)).toHaveValue("11:00");
	await expect(ends.nth(2)).toHaveValue("15:30");
});
test("Midgard links to a private application where withdrawal requires confirmation", async ({
	page,
}) => {
	await resetAdmissions("scheduled");
	await page.goto(midgardUrl);
	await clearCookieNotice(page);
	await expect(page.getByRole("link", { name: "Søk nå" })).toHaveCount(0);
	const manage = await admissionsLink(page, "Administrer søknaden");
	await manage.click();
	await clearCookieNotice(page);
	await page.getByRole("button", { name: "Trekk søknaden", exact: true }).click();
	const dialog = page.getByRole("alertdialog");
	await expect(dialog).toContainText("intervju");
	expect((await admissionsOverview())?.interviews).toHaveLength(1);
	await dialog.getByRole("button", { name: "Ja, trekk søknaden" }).click();
	await expect(page.getByRole("heading", { name: "Søknaden er trukket" })).toBeVisible();
	await expect.poll(async () => (await admissionsOverview())?.interviews).toEqual([]);
});

test("a morning can be added after first selecting an afternoon through closing", async ({
	page,
}) => {
	await resetAdmissions("open");
	await page.goto(`${huginUrl}/admissions`);
	await clearCookieNotice(page);
	const starts = page.getByLabel("Fra", { exact: true });
	await starts.first().fill("13:00");
	await page.getByRole("button", { name: "Legg til tidsrom", exact: true }).click();
	await expect(starts).toHaveCount(2);
	await expect(starts.nth(1)).toHaveValue("09:00");
});
