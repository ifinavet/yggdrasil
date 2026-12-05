import { describe, expect, it } from "vitest";
import { jobPostingJsonLd, serializeJsonLd } from "./structured-data";

const listing = {
	_id: "j1",
	title: "Sommerutvikler",
	type: "Sommerjobb",
	description: "<p>Bygg ting</p>",
	deadline: Date.UTC(2027, 0, 15),
	publishedAt: Date.UTC(2026, 11, 1),
	_creationTime: Date.UTC(2026, 10, 1),
};
const company = { name: "Bekk", imageUrl: "https://cdn.example/bekk.png" };

describe("jobPostingJsonLd", () => {
	it("describes the listing as a schema.org JobPosting", () => {
		expect(jobPostingJsonLd({ listing, company })).toMatchObject({
			"@type": "JobPosting",
			title: "Sommerutvikler",
			datePosted: "2026-12-01T00:00:00.000Z",
			validThrough: "2027-01-15T00:00:00.000Z",
			employmentType: "TEMPORARY",
			url: "https://ifinavet.no/job-listings/j1",
			hiringOrganization: { name: "Bekk", logo: "https://cdn.example/bekk.png" },
		});
	});

	it("falls back to the creation time when the publish time is missing", () => {
		const posting = jobPostingJsonLd({
			listing: { ...listing, publishedAt: undefined },
			company,
		});
		expect(posting.datePosted).toBe("2026-11-01T00:00:00.000Z");
	});

	it("leaves the employment type out for an unknown listing type", () => {
		const posting = jobPostingJsonLd({ listing: { ...listing, type: "Annet" }, company });
		expect(JSON.parse(serializeJsonLd(posting))).not.toHaveProperty("employmentType");
	});
});

describe("serializeJsonLd", () => {
	it("escapes markup so a description cannot close the script tag", () => {
		const json = serializeJsonLd({ description: "</script><script>alert(1)</script>" });
		expect(json).not.toContain("<");
		expect(JSON.parse(json).description).toBe("</script><script>alert(1)</script>");
	});
});
