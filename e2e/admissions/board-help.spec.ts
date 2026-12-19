import { expect, test } from "@playwright/test";
import { makeSchedulingDays } from "@workspace/shared/admissions";
import {
	admissionsOverview,
	bifrostUrl,
	clearCookieNotice,
	resetAdmissions,
} from "./production-helpers";

test.beforeEach(async ({ page }) => {
	await resetAdmissions("open");
	await page.goto(bifrostUrl + "/admissions");
	await clearCookieNotice(page);
});
test("calendar actions explain their effects on hover and focus", async ({ page }) => {
	const button = page.getByRole("button", { name: "Finn tider", exact: true });
	await button.hover();
	await expect(page.getByRole("tooltip")).toContainText("Ingen invitasjoner");
	await page.keyboard.press("Escape");
	await page.mouse.move(0, 0, { steps: 15 });
	await expect(page.getByRole("tooltip")).toHaveCount(0);
	await page.getByRole("button", { name: "Innstillinger", exact: true }).focus();
	await expect(page.getByRole("tooltip")).toContainText("søknadsfrist");
	await page.keyboard.press("Escape");
	await expect(page.getByRole("tooltip")).toHaveCount(0);
	const disabled = page.getByRole("button", { name: "Godkjenn forslag", exact: true });
	await expect(disabled).toBeDisabled();
	await disabled.hover({ force: true });
	await expect(page.getByRole("tooltip")).toContainText("invitasjonene");
});
test("the board can contact and schedule unmatched applicants directly", async ({ page }) => {
	const applicant = (await admissionsOverview())?.candidates.find(
		(row) => !row.availability.length,
	);
	if (!applicant) throw new Error("Missing applicant");
	await page.getByRole("button", { name: /Mangler intervjutid/ }).click();
	const row = page.getByRole("listitem").filter({ hasText: applicant.name }).first();
	await expect(row).toContainText("Mangler tilgjengelighet");
	await expect(row.getByRole("link", { name: "Kontakt søker" })).toHaveAttribute(
		"href",
		/^mailto:/,
	);
	await row.getByRole("button", { name: "Sett intervjutid" }).click();
	const dialog = page.getByRole("dialog", { name: "Sett intervjutid" });
	await expect(dialog).toContainText(applicant.name);
	await expect(dialog).toContainText("Avtal");
	await expect(dialog).toContainText("utkast");
	const save = dialog.getByRole("button", { name: "Lagre intervjutid" });
	await expect(save).toBeDisabled();
	const day = (await admissionsOverview())?.candidates.flatMap(
		(candidate) => candidate.availability,
	)[0]?.day;
	if (!day) throw new Error("Missing interview day");
	await dialog.getByLabel("Tidspunkt").fill(day + "T10:00");
	await dialog.getByRole("combobox", { name: "To intervjuere" }).click();
	for (const name of ["Kristin Berg", "Daniel Holm"])
		await page.getByRole("option", { name, exact: true }).click();
	await page.keyboard.press("Escape");
	await expect(save).toBeDisabled();
	await dialog.getByRole("checkbox", { name: /Søkeren har bekreftet/ }).check();
	await expect(save).toBeEnabled();
	await dialog.getByLabel("Tidspunkt").fill(day + "T10:20");
	await expect(save).toBeDisabled();
	await dialog.getByRole("checkbox", { name: /Søkeren har bekreftet/ }).check();
	await save.click();
	await expect(dialog).toBeHidden();
	await expect(page.getByRole("dialog", { name: "Kandidater uten intervjutid" })).not.toContainText(
		applicant.name,
	);
	const scheduled = (await admissionsOverview())?.candidates.find(
		(row) => row._id === applicant._id,
	)?.interview;
	expect(scheduled).toBeTruthy();
	expect(scheduled?.publishedAt).toBeUndefined();
});
test("suggested interview buttons fit the card and notes stay internal", async ({ page }) => {
	const candidate = (await admissionsOverview())?.candidates.find(
		(row) => !row.availability.length,
	);
	if (!candidate) throw new Error("Missing candidate");
	await page.getByRole("button", { name: /^Kandidater/ }).click();
	await page.getByRole("button", { name: candidate.name, exact: true }).click();
	const dialog = page.getByRole("dialog", { name: candidate.name });
	await dialog.getByRole("button", { name: "Foreslå tider" }).click();
	const cards = dialog.locator(".admissions-suggestions button");
	await expect(cards.first()).toBeVisible();
	await expect(cards.first()).toContainText(/utenfor oppgitt tid/i);
	for (const width of [1180, 800, 390, 320]) {
		await page.setViewportSize({ width, height: 900 });
		const fits = await cards.evaluateAll((buttons) =>
			buttons.every((button) => {
				const parent = button.closest("aside");
				if (!parent) return false;
				const right =
					parent.getBoundingClientRect().right -
					Number.parseFloat(getComputedStyle(parent).paddingRight);
				return (
					button.getBoundingClientRect().right <= right + 1 &&
					button.scrollWidth <= button.clientWidth + 1
				);
			}),
		);
		expect(fits, `card at ${width}px`).toBe(true);
	}
	await expect(dialog.getByLabel("Intervjunotater")).toHaveAccessibleDescription(
		/Søkeren ser ikke notatene/,
	);
	await expect(dialog).toContainText("sammenligne kandidater");
});
test("rapid decisions survive closing and reopening after the save indicator clears", async ({
	page,
	context,
}) => {
	await page.getByRole("button", { name: "Utvelgelse", exact: true }).click();
	const applicants = (await admissionsOverview())?.candidates.slice(0, 2) ?? [];
	expect(applicants).toHaveLength(2);
	await page.locator(".admissions-candidate").first().waitFor();
	await page.evaluate(() => {
		const cards = document.querySelectorAll(".admissions-candidate");
		const lane = document.querySelector('[aria-label="Videre"].admissions-lane');
		for (const card of Array.from(cards).slice(0, 2)) {
			card.dispatchEvent(new DragEvent("dragstart", { bubbles: true }));
			lane?.dispatchEvent(new DragEvent("drop", { bubbles: true }));
			card.dispatchEvent(new DragEvent("dragend", { bubbles: true }));
		}
	});
	await expect(page.locator('[aria-label="Videre"].admissions-lane article')).toHaveCount(2);
	await expect(page.getByText("Alle endringer er lagret", { exact: true })).toBeVisible();
	await page.close();
	const reopened = await context.newPage();
	await reopened.goto(bifrostUrl + "/admissions");
	await reopened.getByRole("button", { name: "Utvelgelse", exact: true }).click();
	for (const applicant of applicants) {
		await expect(
			reopened.getByRole("combobox", { name: "Flytt " + applicant.name, exact: true }),
		).toHaveText("Videre");
	}
});
test("early notes are allowed with a warning for future interviews", async ({ page }) => {
	await resetAdmissions("scheduled");
	await page.reload();
	const candidate = (await admissionsOverview())?.candidates.find((row) => row.interview);
	if (!candidate) throw new Error("Missing interview");
	await page.getByRole("button", { name: /^Kandidater/ }).click();
	await page.getByRole("button", { name: candidate.name, exact: true }).click();
	const notes = page.getByLabel("Intervjunotater");
	await expect(notes).toHaveAccessibleDescription(/Intervjuet er planlagt/);
	await notes.fill("Tidligere samtale");
	await page.getByRole("button", { name: "Lagre notater" }).click();
	await expect(page.getByText("Notatene er lagret")).toBeVisible();
});

test("finds the busiest requested time and prefills a draft without assigning a panel", async ({
	page,
}) => {
	const before = await admissionsOverview();
	if (!before) throw new Error("Missing intake");
	await page.getByRole("button", { name: /Mangler intervjutid/ }).click();
	const dialog = page.getByRole("dialog", { name: "Kandidater uten intervjutid" });
	const filter = dialog.getByRole("button", { name: "Vis bare disse søkerne" });
	await expect(filter).toBeVisible();
	await expect(dialog).toContainText("Sjekk rom og to ledige intervjuere");
	await filter.click();
	const names = dialog.getByRole("button", { name: "Sett intervjutid" });
	const { interviewStartAt, interviewEndAt, timezone } = before.period;
	const busiest = makeSchedulingDays(interviewStartAt, interviewEndAt, timezone)
		.map((day) => ({
			day,
			applicants: before.candidates.filter((candidate) =>
				candidate.availability.some((hours) => hours.day === day),
			),
		}))
		.sort((a, b) => b.applicants.length - a.applicants.length)[0];
	if (!busiest) throw new Error("Missing interview days");
	expect(busiest.applicants.length).toBeGreaterThan(1);
	expect(busiest.applicants.length).toBeLessThan(before.candidates.length);
	await expect(names).toHaveCount(busiest.applicants.length);
	for (const applicant of busiest.applicants)
		await expect(dialog.getByRole("button", { name: applicant.name, exact: true })).toBeVisible();
	await expect(dialog).not.toContainText("Mangler tilgjengelighet");
	await names.first().click();
	const editor = page.getByRole("dialog", { name: "Sett intervjutid" });
	await expect(editor.getByLabel("Tidspunkt")).toHaveValue(`${busiest.day}T09:00`);
	await expect(editor.getByLabel("Rom", { exact: true })).toHaveValue("");
	await expect(editor.getByRole("combobox", { name: "To intervjuere" })).toHaveText(
		"Velg to intervjuere",
	);
	await expect(editor.getByRole("button", { name: "Lagre intervjutid" })).toBeDisabled();
	const confirmation = editor.getByRole("checkbox", { name: /Søkeren har bekreftet/ });
	await expect(confirmation).toHaveCount(0);
	const differentDay = makeSchedulingDays(interviewStartAt, interviewEndAt, timezone).find(
		(day) => day !== busiest.day,
	);
	if (!differentDay) throw new Error("Missing alternative day");
	await editor.getByLabel("Tidspunkt").fill(`${differentDay}T09:00`);
	await expect(confirmation).toBeVisible();
	await confirmation.check();
	await editor.getByLabel("Tidspunkt").fill(`${busiest.day}T09:00`);
	await expect(confirmation).toHaveCount(0);
	await editor.getByLabel("Tidspunkt").fill(`${differentDay}T09:00`);
	await expect(confirmation).toBeVisible();
	await expect(confirmation).not.toBeChecked();
	await page.keyboard.press("Escape");
	await dialog.getByRole("button", { name: "Vis alle søkerne" }).click();
	await expect(names).toHaveCount(before.candidates.length);
	expect((await admissionsOverview())?.period.revision).toBe(before.period.revision);
});
