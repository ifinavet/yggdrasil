import { MIDGARD_URL } from "@workspace/shared/constants";
import { BOARD_CONTACT_EMAIL } from "@workspace/shared/constants/contact";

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
	company: { name: string; imageUrl: string };
};

export function jobPostingJsonLd({ listing, company }: JobPostingSource) {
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
			logo: company.imageUrl,
		},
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
