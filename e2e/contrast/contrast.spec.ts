import { globSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { convexUrl } from "../admissions/production-helpers";
import { LocalDatabase } from "../admissions/seed-database";

const TABLE_BY_SECTION = {
	companies: "companies",
	events: "events",
	invoicing: "invoices",
	"job-listings": "jobListings",
	pages: "externalPages",
	products: "products",
	resources: "resources",
	semesterplan: "companyApplications",
	students: "students",
} as const;

const INSIGHT_TABS = ["ettersporsel", "studenter", "bedrifter", "inntekter"];

const routes = [
	...globSync("apps/bifrost/src/app/**/page.tsx").map(
		(path) =>
			path
				.replace("apps/bifrost/src/app", "")
				.replace("/page.tsx", "")
				.replaceAll(/\/\(.+?\)|\/\[\[.+?\]\]/g, "") || "/",
	),
	...INSIGHT_TABS.map((tab) => `/insight?tab=${tab}`),
	"/finnes-ikke",
];

async function resolvePath(route: string) {
	const [, section = ""] = route.split("/");
	if (!route.includes("[")) return route;
	const table = TABLE_BY_SECTION[section as keyof typeof TABLE_BY_SECTION];
	if (!table) throw new Error(`Add the table behind ${route} to TABLE_BY_SECTION`);
	const [row] = await new LocalDatabase(convexUrl).all(table);
	if (!row) throw new Error(`Seed a ${table} row to check ${route}`);
	return route.replace(/\[.+?\]/, row._id);
}

async function expectReadable(page: Page) {
	const { violations, passes } = await new AxeBuilder({ page })
		.withRules(["color-contrast"])
		.exclude("nextjs-portal")
		.analyze();
	const unreadable = violations.flatMap(({ nodes }) =>
		nodes.map(({ html, any }) => `${any[0]?.message} ${html}`),
	);
	expect.soft(unreadable).toEqual([]);
	expect(passes.length).toBeGreaterThan(0);
}

for (const theme of ["light", "dark"]) {
	for (const route of routes) {
		test(`${theme} ${route}`, async ({ page }) => {
			await page.addInitScript((value) => localStorage.setItem("theme", value), theme);
			await page.goto(await resolvePath(route));
			await expect(page.locator("html")).toHaveClass(new RegExp(theme));
			await expect(page.locator("main main")).not.toBeEmpty();
			await expect(page.locator("main [data-slot=skeleton]")).toHaveCount(0);
			await page.waitForLoadState("networkidle");
			await expectReadable(page);
			for (const tab of await page.getByRole("tab", { disabled: false }).all()) {
				await tab.click();
				await expectReadable(page);
			}
		});
	}
}
