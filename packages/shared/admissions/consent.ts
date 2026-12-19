export const ADMISSION_CONSENT = {
	version: "admissions-2026-12",
	title: "Slik bruker vi opplysningene dine",
	confidentiality: "Bare administratorer i Navet kan lese søknaden din.",
	description: (deletionDate: string) =>
		`Vi behandler opplysningene konfidensielt og bruker dem kun til opptaket. Det gjelder navn, e-post, studieprogram, grad, studieår, søknadssvar, eventuell intervjutid, intervjunotater og vedtak. Vi registrerer også når du kan møte, eller at ingen av tidene passer. Søknadsopplysningene slettes når opptaket avsluttes. Hvis opptaket fortsatt er åpent ${deletionDate}, starter slettingen automatisk. Studentprofilen din blir ikke slettet som del av dette.`,
	label: "Jeg godtar at opplysningene over brukes til å gjennomføre opptaket.",
};
