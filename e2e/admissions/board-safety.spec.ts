import { expect, test } from "@playwright/test";
import { api } from "@workspace/backend/convex/api";
import {
	admissionsOverview,
	bifrostUrl,
	clearCookieNotice,
	convex,
	resetAdmissions,
} from "./production-helpers";

test("note conflicts preserve both drafts", async ({ page, context }) => {
	await resetAdmissions("open");
	const other = await context.newPage();
	const name = (await admissionsOverview())?.candidates[0]?.name;
	if (!name) throw new Error("Missing seeded candidate");
	for (const editor of [page, other]) {
		await editor.goto(`${bifrostUrl}/admissions`);
		await clearCookieNotice(editor);
		await editor.getByRole("button", { name: /^Kandidater/ }).click();
		await editor.getByRole("button", { name, exact: true }).click();
		await editor.getByLabel("Intervjunotater").fill(editor === page ? "Panel A" : "Panel B");
	}
	await page.getByRole("button", { name: "Lagre notater" }).click();
	await expect(page.getByText("Notatene er lagret")).toBeVisible();
	await expect(other.getByText("Panel A", { exact: true })).toBeVisible();
	await expect(other.getByLabel("Intervjunotater")).toHaveValue("Panel B");
	await expect(other.getByRole("button", { name: "Lagre notater" })).toBeDisabled();
	expect((await admissionsOverview())?.candidates[0]?.notes).toBe("Panel A");
	const combine = other.getByRole("button", { name: "Slå sammen og rediger" });
	const save = other.getByRole("button", { name: "Lagre notater" });
	const draft = other.getByLabel("Intervjunotater");
	await combine.click();
	await expect(other.getByText(/Endringene overlapper/)).toBeVisible();
	await expect(save).toBeDisabled();
	await expect(draft).toHaveValue("Panel B");
	await draft.fill("Panel A\nFelles\nPanel B");
	await other.getByRole("button", { name: "Bruk mitt utkast" }).click();
	await save.click();
	const first = page.getByLabel("Intervjunotater");
	await expect(first).toHaveValue("Panel A\nFelles\nPanel B");
	await first.fill("A1\nFelles\nPanel B");
	await draft.fill("Panel A\nFelles\nB1");
	await page.getByRole("button", { name: "Lagre notater" }).click();
	await combine.click();
	await expect(draft).toHaveValue("A1\nFelles\nB1");
	await save.click();
	await expect(first).toHaveValue("A1\nFelles\nB1");
	expect((await admissionsOverview())?.candidates[0]?.notes).toBe("A1\nFelles\nB1");
});

test("filtered rounds show hidden candidates", async ({ page }) => {
	await resetAdmissions("open");
	await page.goto(`${bifrostUrl}/admissions`);
	await clearCookieNotice(page);
	await page.getByRole("button", { name: "Utvelgelse", exact: true }).click();
	const name = (await admissionsOverview())?.candidates[0]?.name;
	if (!name) throw new Error("Missing seeded candidate");
	await page.getByPlaceholder("Søk etter kandidat").fill(name);
	await page.getByRole("combobox", { name: `Flytt ${name}`, exact: true }).click();
	await page.getByRole("option", { name: "Videre", exact: true }).click();
	await page.getByRole("button", { name: "Neste runde", exact: true }).click();
	const warning = page.getByRole("alertdialog");
	await expect(warning).toContainText("29 skjulte kandidater");
	await expect(warning).toContainText("29 får avslag");
	await warning.getByRole("button", { name: "Avbryt" }).click();
	expect(
		(await admissionsOverview())?.candidates.filter((c) => c.decision === "rejected"),
	).toHaveLength(0);
	await page.getByRole("button", { name: "Neste runde", exact: true }).click();
	await warning.getByRole("button", { name: "Gå videre" }).click();
	await expect(page.getByText("Runde 2", { exact: true })).toBeVisible();
	expect(
		(await admissionsOverview())?.candidates.filter((c) => c.decision === "rejected"),
	).toHaveLength(29);
});

test("closing warns about all undecided applicants and starts unchecked", async ({ page }) => {
	await resetAdmissions("open");
	await page.goto(`${bifrostUrl}/admissions`);
	await clearCookieNotice(page);
	await page.getByRole("button", { name: "Innstillinger", exact: true }).click();
	await page.getByRole("button", { name: "Avslutt opptaket", exact: true }).click();
	const warning = page.getByRole("alertdialog");
	await expect(warning).toContainText("30 uten vedtak");
	const confirm = warning.getByRole("button", { name: "Bekreft avslutning" });
	await expect(confirm).toBeDisabled();
	await warning.getByRole("checkbox").check();
	await expect(confirm).toBeEnabled();
	const candidate = (await admissionsOverview())?.candidates[0];
	if (!candidate) throw new Error("Missing candidate");
	await convex.mutation(api.admissions.mutations.addNote, {
		applicationId: candidate._id,
		expectedRevision: candidate.revision,
		note: "Updated before closure",
	});
	await expect(warning.getByRole("checkbox")).not.toBeChecked();
	await expect(confirm).toBeDisabled();
	await expect(warning).toContainText("30 uten vedtak");
	await warning.getByRole("button", { name: "Behold opptaket" }).click();
	expect((await admissionsOverview())?.candidates).toHaveLength(30);
});
