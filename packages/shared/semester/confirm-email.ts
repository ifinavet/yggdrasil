export const CONFIRM_EMAIL_COMPANY = "{bedrift}";

export const CONFIRM_EMAIL_LIMITS = { subject: 150, text: 3000 } as const;

export const CONFIRM_EMAIL_DEFAULTS = {
	subject: "Bekreft søknaden deres om bedriftsarrangement",
	text: [
		"Hei,",
		`Så hyggelig at ${CONFIRM_EMAIL_COMPANY} vil holde et arrangement for studentene våre! Trykk på knappen under for å bekrefte søknaden, så får vi den.`,
		"Har dere ikke søkt, kan dere bare se bort fra denne e-posten. Lurer dere på noe, svarer vi gjerne. Bare svar på denne e-posten.",
	].join("\n\n"),
} as const;

export type ConfirmEmailText = Readonly<{
	confirmEmailSubject?: string;
	confirmEmailText?: string;
}>;

export function createConfirmEmail(
	semester: ConfirmEmailText | null | undefined,
	companyName: string,
): { subject: string; paragraphs: string[] } {
	const fillCompanyName = (template: string) =>
		template.replaceAll(CONFIRM_EMAIL_COMPANY, companyName);
	const subject = fillCompanyName(
		semester?.confirmEmailSubject?.trim() || CONFIRM_EMAIL_DEFAULTS.subject,
	);
	const text = fillCompanyName(semester?.confirmEmailText?.trim() || CONFIRM_EMAIL_DEFAULTS.text);
	return {
		subject: subject.replaceAll(/\s+/g, " "),
		paragraphs: text
			.split(/\n\s*\n/)
			.map((paragraph) => paragraph.trim())
			.filter(Boolean),
	};
}
