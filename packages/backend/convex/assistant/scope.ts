import { BOARD_MEETINGS_FOLDER_ID } from "@workspace/shared/constants";
import { FILE_TYPES } from "@workspace/shared/files";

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
	isSpreadsheetOnly?: boolean;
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
		isSpreadsheetOnly: true,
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
	word: FILE_TYPES.word,
	pdf: FILE_TYPES.pdf,
} as const;

const READABLE = new Set<string>(Object.values(READABLE_TYPES));

export const SPREADSHEET_TYPES = {
	sheets: "application/vnd.google-apps.spreadsheet",
	excel: FILE_TYPES.excel,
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

const normalizeName = (name: string) => name.normalize("NFC").trim();

export const isReadInFull = (name: string) => READ_IN_FULL.test(normalizeName(name));

export const isSpreadsheet = (mimeType: string) => SPREADSHEET.has(mimeType);

const PRIVATE_NAME =
	/trivsel|passord|password|konto|søknad|påmeld|delta[kg]er(?!e av navets)|kontaktliste|kontaktinfo|mailliste|epostliste|kvittering|prikkliste|kandidat/i;
const OUTDATED_NAME = /utgått|arkiv|^eldre$|azure backup|gammel fakturering|^logo$/i;

export const isExcludedName = (name: string) =>
	PRIVATE_NAME.test(normalizeName(name)) || OUTDATED_NAME.test(normalizeName(name));

export function shouldOpenFolder({ id, name }: Readonly<{ id: string; name: string }>) {
	return !ROOT_IDS.has(id) && !isExcludedName(name);
}

type Candidate = Readonly<{ name: string; mimeType: string; modifiedTime: string }>;

function isReadable({ name, mimeType }: Candidate, { isSpreadsheetOnly }: Root) {
	if (isSpreadsheet(mimeType))
		return isReadInFull(name) || READ_BY_COLUMN.test(normalizeName(name));
	return READABLE.has(mimeType) && !isSpreadsheetOnly;
}

export function isInScope(root: Root, file: Candidate) {
	return (
		isReadable(file, root) &&
		!isExcludedName(file.name) &&
		file.modifiedTime.slice(0, 10) >= (root.since ?? RECENT)
	);
}

const getBaseName = (name: string) =>
	normalizeName(name)
		.replace(/\.(docx|xlsx|pdf)$/i, "")
		.trim()
		.toLocaleLowerCase("nb");

export function getNewestFiles<
	File extends Readonly<{ title: string; path: string; modifiedAt: number }>,
>(files: readonly File[]): File[] {
	const newest = new Map<string, File>();
	for (const file of files) {
		const key = `${file.path}\n${getBaseName(file.title)}`;
		const newestFile = newest.get(key);
		if (!newestFile || file.modifiedAt > newestFile.modifiedAt) newest.set(key, file);
	}
	return [...newest.values()];
}

export const REMOVED = "[fjernet]";
const NATIONAL_ID = /\b\d{6}[^\S\n]?\d{5}\b/g;
const BANK_ACCOUNT = /\b\d{4}(?:[^\S\n]|\.)\d{2}(?:[^\S\n]|\.)\d{5}\b/g;
const PASSWORD_WORD = /passord|password|pin-?kode/i;
const PASSWORD = "(?:passord(?:et)?|password|pin-?kode)";
const CODE = String.raw`(?<![\p{L}-])(?:koden|(?:dør|skap|alarm|port|lås|nøkkelboks)koden?)(?!\p{L})`;

const createPattern = (words: string, value: string) =>
	new RegExp(String.raw`(${words}[\s*_|]*)(${value})`, "giu");
const PASSWORDS = [
	createPattern(String.raw`${PASSWORD}[ \t*_]*er\b`, String.raw`\S+`),
	createPattern(String.raw`${PASSWORD}[^\n:=|.]{0,30}[:=|]`, String.raw`\S+`),
];
const CODES = [
	createPattern(String.raw`${CODE}[^\n:|.]{0,40}\ber\b`, String.raw`\S+(?:[ -]\d+)*`),
	createPattern(String.raw`${CODE}[^\n:|.]{0,40}[:|]`, String.raw`\S+(?:[ -]\d+)*`),
];

export const removePrivateNumbers = (text: string) =>
	text.replaceAll(BANK_ACCOUNT, REMOVED).replaceAll(NATIONAL_ID, REMOVED);

function removePasswordColumns(text: string) {
	let columns: number[] | null = null;
	return text
		.split("\n")
		.map((line) => {
			const cells = line.split("|");
			if (cells.length < 3) {
				columns = null;
				return line;
			}
			if (columns === null) {
				columns = cells.flatMap((cell, index) => (PASSWORD_WORD.test(cell) ? [index] : []));
				return line;
			}
			for (const column of columns)
				if (/[^\s:-]/.test(cells[column] ?? "")) cells[column] = ` ${REMOVED} `;
			return cells.join("|");
		})
		.join("\n");
}

const PASSWORD_HEADER = /^\W*(?:passord|password|pin-?kode)\W*$/i;

export function removePasswordCells(rows: readonly string[][]) {
	const header = rows.find((cells) => cells.filter(Boolean).length > 1);
	const passwordColumns = new Set<number>();
	return rows.map((cells) => {
		const safeCells = cells.map((cell, column) =>
			cell && passwordColumns.has(column) ? REMOVED : cell,
		);
		const headerPattern = cells === header ? PASSWORD_WORD : PASSWORD_HEADER;
		for (const [column, cell] of cells.entries())
			if (headerPattern.test(cell)) passwordColumns.add(column);
		return safeCells;
	});
}

export function removeSecrets(text: string) {
	let redactedText = removePasswordColumns(text);
	for (const password of PASSWORDS)
		redactedText = redactedText.replaceAll(password, `$1${REMOVED}`);
	for (const code of CODES)
		redactedText = redactedText.replaceAll(code, (match, words: string, value: string) =>
			/\d/.test(value) ? words + REMOVED : match,
		);
	return removePrivateNumbers(redactedText);
}
