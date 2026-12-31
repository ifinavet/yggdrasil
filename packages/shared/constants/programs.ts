import { DEGREE_TYPES, DEGREES } from "./degrees";

const { aarsstudium, bachelor, master, phd } = DEGREES;
const ALL_DEGREES = DEGREE_TYPES;
const STUDY_DEGREES = [bachelor, master, phd] as const;
const GRADUATE_DEGREES = [master, phd] as const;
const SINGLE_YEAR_DEGREES = [aarsstudium] as const;

export const PROGRAM_DEGREES = {
	"Informatikk: programmering og systemarkitektur": STUDY_DEGREES,
	"Informatikk: design, bruk og interaksjon": STUDY_DEGREES,
	"Informatikk: digital økonomi og ledelse": STUDY_DEGREES,
	"Informatikk: språkteknologi": STUDY_DEGREES,
	"Informatikk: maskinlæring og kunstig intelligens": STUDY_DEGREES,
	"Informatikk: robotikk og intelligente systemer": STUDY_DEGREES,
	"Elektronikk, informatikk og teknologi": STUDY_DEGREES,
	"Matematikk med informatikk": STUDY_DEGREES,
	Informasjonssikkerhet: GRADUATE_DEGREES,
	"Computational science": GRADUATE_DEGREES,
	"Data science": GRADUATE_DEGREES,
	"Entreprenørskap og innovasjonsledelse": GRADUATE_DEGREES,
	"Digitalisering i helsesektoren": GRADUATE_DEGREES,
	"Informatikk (årsenhet)": SINGLE_YEAR_DEGREES,
	"IT-arkitektur (årsenhet)": SINGLE_YEAR_DEGREES,
	"Enkeltemne(r)": ALL_DEGREES,
} as const satisfies Record<string, readonly (typeof DEGREE_TYPES)[number][]>;

export type StudyProgram = keyof typeof PROGRAM_DEGREES;

export const STUDY_PROGRAMS = Object.keys(PROGRAM_DEGREES) as [StudyProgram, ...StudyProgram[]];
