import { z } from "zod";

export const NO_POSITION = "Intern";

export const LEADER = "Leder";
export const DEPUTY_LEADER = "Nestleder";

export const WEBSITE_POSITIONS = {
	companies: "Bedriftskontakt",
	contact: "Studentkontakt",
	students: "Koordinator",
} as const;

export function isBoardMember(member: { position: string }) {
	return member.position !== NO_POSITION;
}

export function isWebsitePosition(name: string) {
	return Object.values<string>(WEBSITE_POSITIONS).includes(name);
}

export const positionSchema = z.object({
	name: z
		.string()
		.trim()
		.min(2, "Skriv hva vervet heter.")
		.max(100, "Høyst 100 tegn.")
		.refine(
			(name) => name.toLowerCase() !== NO_POSITION.toLowerCase(),
			`«${NO_POSITION}» er ikke et verv.`,
		),
	email: z
		.string()
		.trim()
		.refine(
			(email) => !email || z.email().safeParse(email).success,
			"Skriv en gyldig e-postadresse.",
		),
});

export type PositionValues = z.infer<typeof positionSchema>;

export const UNRANKED = Number.MAX_SAFE_INTEGER;
