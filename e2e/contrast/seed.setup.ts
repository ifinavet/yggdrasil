import { test as setup } from "@playwright/test";
import { convexUrl } from "../admissions/production-helpers";
import { seedAdmissions } from "../admissions/seed";
import { LocalDatabase } from "../admissions/seed-database";
import { seedJobListings } from "../admissions/seed-job-listings";

// biome-ignore lint/suspicious/noUndeclaredEnvVars: Playwright runs outside Turbo.
const isDisposable = Boolean(process.env.CI);
const content =
	'<h2>Overskrift</h2><p>Tekst med <a href="https://example.com">lenke</a> og <code>kode</code>.</p><blockquote>Sitat</blockquote>';

setup("seed one of each page", async () => {
	const db = new LocalDatabase(convexUrl);
	const page = { content, published: true, updatedAt: Date.now() };
	const [resources, externalPages, periods, listings] = await Promise.all([
		db.all("resources"),
		db.all("externalPages"),
		db.all("admissionPeriods"),
		db.all("jobListings"),
	]);
	if (!resources.length) {
		await db.insert("resources", { ...page, title: "Guide", excerpt: "Kort", tag: "Bedrift" });
	}
	if (!externalPages.length) {
		await db.insert("externalPages", { ...page, title: "Om oss", identifier: "seed-om-oss" });
	}
	if (isDisposable || !listings.length) await seedJobListings(convexUrl, "full");
	if (isDisposable || !periods.length) await seedAdmissions(convexUrl, "decisions");
});
