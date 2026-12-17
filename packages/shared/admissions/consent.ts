export const ADMISSION_CONSENT = {
	version: "admissions-2026-02",
	title: "Slik bruker vi opplysningene dine",
	confidentiality:
		"Styret i Navet behandler søknaden din konfidensielt. Vi bruker opplysningene i søknaden kun til opptaket. Bare de som behandler søknaden din, får vite at du har søkt.",
	description: (deletionDate: string) =>
		`Vi behandler navn, e-post, studieprogram, grad, studieår, søknadssvar, tilgjengeligheten din, eller at ingen av de foreslåtte tidene passer, eventuell intervjutid, intervjunotater og opptaksbeslutning for å gjennomføre opptaket. Søknadsopplysningene slettes når opptaket avsluttes. Hvis opptaket fortsatt er åpent ${deletionDate}, starter slettingen automatisk. Studentprofilen din blir ikke slettet som del av dette.`,
	label: "Jeg godtar at opplysningene over brukes til å gjennomføre opptaket.",
};
