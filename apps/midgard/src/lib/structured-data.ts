import { MIDGARD_URL } from "@workspace/shared/constants";
import { BOARD_CONTACT_EMAIL } from "@workspace/shared/constants/contact";
import { buildEventPath } from "./sitemap";

const employmentTypes: Record<string, string> = {
	Fulltid: "FULL_TIME",
	Deltid: "PART_TIME",
	Internship: "INTERN",
	Sommerjobb: "TEMPORARY",
	Utviklingsprogram: "FULL_TIME",
};

type JobPostingSource = {
	listing: {
		_id: string;
		title: string;
		type: string;
		description: string;
		deadline: number;
		publishedAt?: number;
		_creationTime: number;
	};
	company: { name: string; imageUrl: string | null };
};

export function buildJobPostingJsonLd({ listing, company }: JobPostingSource) {
	return {
		"@context": "https://schema.org",
		"@type": "JobPosting",
		title: listing.title,
		description: listing.description,
		datePosted: new Date(listing.publishedAt ?? listing._creationTime).toISOString(),
		validThrough: new Date(listing.deadline).toISOString(),
		employmentType: employmentTypes[listing.type],
		url: `${MIDGARD_URL}/job-listings/${listing._id}`,
		directApply: false,
		hiringOrganization: {
			"@type": "Organization",
			name: company.name,
			logo: company.imageUrl ?? undefined,
		},
	};
}

type EventJsonLdSource = {
	_id: string;
	title: string;
	teaser: string;
	eventStart: number;
	location: string;
	hostingCompanyName: string;
	hostingCompanyLogoUrl?: string | null;
};

export function buildEventJsonLd(event: EventJsonLdSource) {
	return {
		"@context": "https://schema.org",
		"@type": "Event",
		name: event.title,
		description: event.teaser,
		startDate: new Date(event.eventStart).toISOString(),
		url: `${MIDGARD_URL}${buildEventPath(event)}`,
		image: event.hostingCompanyLogoUrl ?? undefined,
		location: { "@type": "Place", name: event.location, address: event.location },
		organizer: { "@type": "Organization", name: "Navet", url: MIDGARD_URL },
		performer: { "@type": "Organization", name: event.hostingCompanyName },
	};
}

export const organizationJsonLd = {
	"@context": "https://schema.org",
	"@type": "Organization",
	name: "Navet",
	url: MIDGARD_URL,
	logo: `${MIDGARD_URL}/Ns.png`,
	email: BOARD_CONTACT_EMAIL,
	description:
		"Bedriftskontakten ved Institutt for informatikk, Universitetet i Oslo. Navet arrangerer bedriftspresentasjoner og publiserer stillingsannonser for informatikkstudenter.",
	parentOrganization: {
		"@type": "Organization",
		name: "Institutt for informatikk, Universitetet i Oslo",
		url: "https://www.mn.uio.no/ifi/",
	},
};

export function serializeJsonLd(data: object) {
	return JSON.stringify(data).replaceAll("<", String.raw`\u003c`);
}
