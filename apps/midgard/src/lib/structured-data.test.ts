import { describe, expect, it } from "vitest";
import { buildEventJsonLd, buildJobPostingJsonLd, serializeJsonLd } from "./structured-data";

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

describe("buildJobPostingJsonLd", () => {
	it("describes the listing as a schema.org JobPosting", () => {
		expect(buildJobPostingJsonLd({ listing, company })).toMatchObject({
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
		const posting = buildJobPostingJsonLd({
			listing: { ...listing, publishedAt: undefined },
			company,
		});
		expect(posting.datePosted).toBe("2026-11-01T00:00:00.000Z");
	});

	it("leaves the logo out when the company has none", () => {
		const posting = buildJobPostingJsonLd({ listing, company: { ...company, imageUrl: null } });
		expect(JSON.parse(serializeJsonLd(posting)).hiringOrganization).toEqual({
			"@type": "Organization",
			name: "Bekk",
		});
	});

	it("leaves the employment type out for an unknown listing type", () => {
		const posting = buildJobPostingJsonLd({ listing: { ...listing, type: "Annet" }, company });
		expect(JSON.parse(serializeJsonLd(posting))).not.toHaveProperty("employmentType");
	});
});

const event = {
	_id: "e1",
	title: "Workshop i skyarkitektur",
	teaser: "Bli kjent med Gaular Data.",
	eventStart: Date.UTC(2026, 11, 7, 11, 15),
	location: "Store auditorium, IFI",
	hostingCompanyName: "Gaular Data",
	hostingCompanyLogoUrl: "https://cdn.example/gaular.png",
};

describe("buildEventJsonLd", () => {
	it("describes the event as a schema.org Event", () => {
		expect(buildEventJsonLd(event)).toEqual({
			"@context": "https://schema.org",
			"@type": "Event",
			name: "Workshop i skyarkitektur",
			description: "Bli kjent med Gaular Data.",
			startDate: "2026-12-07T11:15:00.000Z",
			url: "https://ifinavet.no/events/e1",
			image: "https://cdn.example/gaular.png",
			location: {
				"@type": "Place",
				name: "Store auditorium, IFI",
				address: "Store auditorium, IFI",
			},
			organizer: { "@type": "Organization", name: "Navet", url: "https://ifinavet.no" },
			performer: { "@type": "Organization", name: "Gaular Data" },
		});
	});

	it("links to the id when the event shares its slug", () => {
		const shared = { ...event, slug: "v27-tbd-1RX2" };
		expect(buildEventJsonLd(shared).url).toBe(`https://ifinavet.no/events/${event._id}`);
	});

	it("leaves the image out when the company has no logo", () => {
		const data = buildEventJsonLd({ ...event, hostingCompanyLogoUrl: null });
		expect(JSON.parse(serializeJsonLd(data))).not.toHaveProperty("image");
	});
});

describe("serializeJsonLd", () => {
	it("escapes markup so a description cannot close the script tag", () => {
		const json = serializeJsonLd({ description: "</script><script>alert(1)</script>" });
		expect(json).not.toContain("<");
		expect(JSON.parse(json).description).toBe("</script><script>alert(1)</script>");
	});
});
