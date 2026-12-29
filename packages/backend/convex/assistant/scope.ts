import { BOARD_MEETINGS_FOLDER_ID } from "@workspace/shared/constants";

export const AREAS = {
	boardMeetings: "Styremøter",
	companies: "Bedriftsgruppa",
	groups: "Arbeidsgrupper",
	events: "Arrangementer",
	rules: "Vedtekter og retningslinjer",
	assemblies: "Generalforsamlinger",
	contracts: "Kontraktsmaler",
} as const;

export type Area = keyof typeof AREAS;

export const AREA_KEYS = Object.keys(AREAS) as [Area, ...Area[]];

const RECENT = "2023-07-01";
const ALL_YEARS = "2000-01-01";

export type Root = Readonly<{
	id: string;
	name: string;
	area: Area;
	since?: string;
	isFile?: boolean;
	onlySpreadsheets?: boolean;
}>;

export const ROOTS: readonly Root[] = [
	{ id: BOARD_MEETINGS_FOLDER_ID, name: "Styremøter", area: "boardMeetings", since: ALL_YEARS },
	{ id: "1RfbD3FJ9brdl017cpbdYB7F9ZdGvaSmx", name: "Bedriftsgruppa", area: "companies" },
	{ id: "14BbTGAbpsK1sTkUphRwWBgktzvOD05Cj", name: "Arbeidsgrupper", area: "groups" },
	{ id: "1OO_0p_L6UOEXZuAJpi-le80OwKj0EE9j", name: "Mal oppgaver", area: "events" },
	{
		id: "1Fi6SAA3QS-wkqpvfinx-izemQfD043Un",
		name: "Planer og oversikter",
		area: "events",
		onlySpreadsheets: true,
	},
	{ id: "1DrOLJz8ezcIAyh9K5H1hR-D7CfuV1PhY", name: "Generelt om Navet", area: "rules" },
	{
		id: "1YVXxjyPSDErTrgrCTbkVPOTKEgPfwCgE",
		name: "Vedtekter",
		area: "rules",
		since: "2025-06-01",
	},
	{ id: "1B8ljWiQi-R0zhBdclVWJGSmUa6xfUVUu", name: "Generalforsamlinger", area: "assemblies" },
	{ id: "1AKtyngFMv3tjvNvwqE80NS7HrnTx-SQP", name: "Linjeforeninger", area: "contracts" },
	{
		id: "1Q04GT8RiecnYT3KEMKlcbgVc3uvEDYKTssqIr32IB1Q",
		name: "[MAL] Kontrakt for bedriftspresentasjon",
		area: "contracts",
		since: ALL_YEARS,
		isFile: true,
	},
];

const ROOT_IDS = new Set(ROOTS.map(({ id }) => id));

export const READABLE_TYPES = {
	document: "application/vnd.google-apps.document",
	slides: "application/vnd.google-apps.presentation",
	word: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	pdf: "application/pdf",
} as const;

const READABLE = new Set<string>(Object.values(READABLE_TYPES));

export const SPREADSHEET_TYPES = {
	sheets: "application/vnd.google-apps.spreadsheet",
	excel: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
} as const;

const SPREADSHEET = new Set<string>(Object.values(SPREADSHEET_TYPES));

const READ_IN_FULL =
	/^(?:(?:budsjett|regnskap) [vh]?\d\d\b|historisk oversikt overskudd(?:\.xlsx)?$)/i;
const READ_BY_COLUMN = /^(?:semesterplan|medieplan|bedriftsoversikt)(?!\p{L})/iu;

export const UNNAMED_RESPONSIBLE_COLUMN = "-";
export const KEY_COLUMNS = ["Dato", "Uke", "Uke/dato", "Bedrift"];
export const ALLOWED_COLUMNS = new Set([
	...KEY_COLUMNS,
	UNNAMED_RESPONSIBLE_COLUMN,
	"Dag",
	"Bekreftet",
	"Sendt tilbud",
	"Org. Nummer",
	"Arr.Type",
	"Kontaktperson",
	"Epost",
	"Mat",
	"Mat bestilt",
	"Ønsker Escape i søknad?",
	"Rom / Lokasjon",
	"Rom booket",
	"Org ansvarlig",
	"Antall plasser",
	"Ansvarlig",
	"Medansvarlig",
	"Kontakt med bedrift opprettet",
	"Oppdatert event på nettsiden",
	"Åpnet opp for påmelding",
	"Alt klart mot arrangement",
	"Rapport skrevet",
	"Rapport sendt til bedriften",
	"Faktureringsadresse",
	"Faktura sendt",
	"Stand",
	"Person 1",
	"Person 2",
	"Info",
	"Viktig info",
	"Type innhold",
	"Klokkeslett",
	"Ferdig",
	"Sendt?",
	"Purret?",
	"Svar",
	"Kommentar?",
]);

const composed = (name: string) => name.normalize("NFC").trim();

export const isReadInFull = (name: string) => READ_IN_FULL.test(composed(name));

export const isSpreadsheet = (mimeType: string) => SPREADSHEET.has(mimeType);

const PRIVATE_NAME =
	/trivsel|passord|password|konto|søknad|påmeld|delta[kg]er(?!e av navets)|kontaktliste|kontaktinfo|mailliste|epostliste|kvittering|prikkliste|kandidat/i;
const OUTDATED_NAME = /utgått|arkiv|^eldre$|azure backup|gammel fakturering|^logo$/i;

export const isExcludedName = (name: string) =>
	PRIVATE_NAME.test(composed(name)) || OUTDATED_NAME.test(composed(name));

export function shouldOpenFolder({ id, name }: Readonly<{ id: string; name: string }>) {
	return !ROOT_IDS.has(id) && !isExcludedName(name);
}

type Candidate = Readonly<{ name: string; mimeType: string; modifiedTime: string }>;

function isReadable({ name, mimeType }: Candidate, { onlySpreadsheets }: Root) {
	if (isSpreadsheet(mimeType)) return isReadInFull(name) || READ_BY_COLUMN.test(composed(name));
	return READABLE.has(mimeType) && !onlySpreadsheets;
}

export function isInScope(root: Root, file: Candidate) {
	return (
		isReadable(file, root) &&
		!isExcludedName(file.name) &&
		file.modifiedTime.slice(0, 10) >= (root.since ?? RECENT)
	);
}

const baseName = (name: string) =>
	composed(name)
		.replace(/\.(docx|xlsx|pdf)$/i, "")
		.trim()
		.toLocaleLowerCase("nb");

export function newestOfEachName<
	File extends Readonly<{ title: string; path: string; modifiedAt: number }>,
>(files: readonly File[]): File[] {
	const newest = new Map<string, File>();
	for (const file of files) {
		const key = `${file.path}\n${baseName(file.title)}`;
		const other = newest.get(key);
		if (!other || file.modifiedAt > other.modifiedAt) newest.set(key, file);
	}
	return [...newest.values()];
}

const REMOVED = "[fjernet]";
const NATIONAL_ID = /\b\d{6}[^\S\n]?\d{5}\b/g;
const BANK_ACCOUNT = /\b\d{4}(?:[^\S\n]|\.)\d{2}(?:[^\S\n]|\.)\d{5}\b/g;
const PASSWORD_WORD = /passord|password|pin-?kode/i;
const PASSWORD =
	/((?:passord(?:et)?|password|pin-?kode)(?:[^\n:=|.]{0,30}[:=|]|[ \t*_]*er\b)[\s*_|]*)\S+/gi;
const DOOR_CODE =
	/((?<![\p{L}-])(?:koden|(?:dør|skap|alarm|port|lås|nøkkelboks)koden?)(?!\p{L})[^\n:|.]{0,40}(?:[:|]|\ber\b)[\s*_|]*)(?=\S*\d)\S+(?:[ -]\d+)*/giu;

export const withoutPrivateNumbers = (text: string) =>
	text.replaceAll(BANK_ACCOUNT, REMOVED).replaceAll(NATIONAL_ID, REMOVED);

function withoutPasswordColumns(text: string) {
	let column: number | null = null;
	return text
		.split("\n")
		.map((line) => {
			const cells = line.split("|");
			if (cells.length < 3) {
				column = null;
				return line;
			}
			if (column === null) {
				column = cells.findIndex((cell) => PASSWORD_WORD.test(cell));
				return line;
			}
			if (!/[^\s:-]/.test(cells[column] ?? "")) return line;
			cells[column] = ` ${REMOVED} `;
			return cells.join("|");
		})
		.join("\n");
}

export const withoutSecrets = (text: string) =>
	withoutPrivateNumbers(
		withoutPasswordColumns(text)
			.replaceAll(PASSWORD, `$1${REMOVED}`)
			.replaceAll(DOOR_CODE, `$1${REMOVED}`),
	);
