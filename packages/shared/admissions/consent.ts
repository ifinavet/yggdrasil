const CONSENT_BEFORE_STATISTICS = "admissions-2026-12";

export const ADMISSION_CONSENT = {
	version: "admissions-2026-12-statistics",
	title: "Slik bruker vi opplysningene dine",
	confidentiality: "Bare administratorer i Navet kan lese søknaden din.",
	description: (deletionDate: string) =>
		`Vi behandler opplysningene konfidensielt og bruker dem bare til opptaket og til statistikk uten navn. Det gjelder navn, e-post, studieprogram, grad, studieår, søknadssvar, eventuell intervjutid, intervjunotater og vedtak. Vi registrerer også når du kan møte, eller at ingen av tidene passer. Søknadsopplysningene slettes når opptaket avsluttes. Da beholder vi bare hvor mange som søkte og takket ja, og hvor mange søkere det var per kull, studieprogram og arbeidsgruppe. Grupper med færre enn fem søkere slås sammen, så ingen kan kjennes igjen. Hvis opptaket fortsatt er åpent ${deletionDate}, starter slettingen automatisk. Studentprofilen din blir ikke slettet som del av dette.`,
	label: "Jeg godtar at opplysningene over brukes til opptaket og til statistikk uten navn.",
};

export function consentsToStatistics(version: string | undefined) {
	return version !== undefined && version !== CONSENT_BEFORE_STATISTICS;
}

export function acceptedConsentVersion(shown: string | undefined) {
	if (shown === undefined) return CONSENT_BEFORE_STATISTICS;
	return [CONSENT_BEFORE_STATISTICS, ADMISSION_CONSENT.version].find(
		(version) => version === shown,
	);
}
