import { describe, expect, it } from "vitest";
import {
	getNewestFiles,
	isInScope,
	READABLE_TYPES,
	ROOTS,
	type Root,
	SPREADSHEET_TYPES,
	shouldOpenFolder,
} from "./scope";

const getRoot = (name: string) => ROOTS.find((candidate) => candidate.name === name) as Root;
const createFile = (name: string, modifiedTime = "2026-05-01T10:00:00Z") => ({
	name,
	modifiedTime,
	mimeType: READABLE_TYPES.document as string,
});

describe("scope", () => {
	it.each([
		"Trivselssamtaler V25",
		"Copy of Trivselssamtaler H25",
		"Kontoinformasjon.docx",
		"Brukerkontoer H25",
		"Passord til skjermen",
		"Søknad stafett V23",
		"Søknad stafett V23".normalize("NFD"),
		"påmelding",
		"Deltakere H26",
		"Deltagerliste H26",
		"Reisekvittering 1.pdf",
		"Mailliste kopi fra Dagen",
		"[UTGÅTT] Hvordan holde bedpres",
	])("leaves out %s", (name) => {
		for (const candidate of ROOTS) expect(isInScope(candidate, createFile(name))).toBe(false);
	});

	it.each([
		"Arkiv",
		"Medieplan Arkiv",
		"Azure backup",
		"Utgåtte dokumenter",
		"Eldre",
		"Kontaktinfo",
	])("does not open the folder %s", (name) =>
		expect(shouldOpenFolder({ id: "folder", name })).toBe(false),
	);

	it.each([
		"24.11",
		"Navet prikksystem ",
		"Retningslinjer for deltakere av Navets virksomhet",
		"Hvordan holde bedpres",
		"[MAL] Kontrakt for bedriftspresentasjon",
	])("keeps %s", (name) => {
		expect(isInScope(getRoot("Arbeidsgrupper"), createFile(name))).toBe(true);
	});

	it("keeps minutes from every year, but only recent files elsewhere", () => {
		const old = createFile("Notat", "2018-03-05T10:00:00Z");
		expect(isInScope(getRoot("Styremøter"), old)).toBe(true);
		expect(isInScope(getRoot("Arbeidsgrupper"), old)).toBe(false);
	});

	it("leaves out images", () => {
		const image = { ...createFile("Budsjett V26"), mimeType: "image/png" };
		expect(isInScope(getRoot("Styremøter"), image)).toBe(false);
	});

	it.each([
		["Regnskap 26", true],
		["Budsjett H26", true],
		["Budsjett V25 og Regnskap H24 ", true],
		["Regnskap V25 og Budsjett H25.xlsx", true],
		["Historisk oversikt overskudd", true],
		["Historisk oversikt overskudd.xlsx", true],
		["Semesterplan V27", true],
		["Semesterplan Høst 2024", true],
		["Medieplan H26", true],
		["Bedriftsoversikt_V27", true],
		["Budsjett", false],
		["Copy of Semesterplan H26", false],
		["Zapier: Semesterplan ", false],
		["Oversikt over kontaktinfo og arbeidsgrupper H26", false],
		["Utsending_Live", false],
		["Hall of fame", false],
		["Genserbestilling (Responses)", false],
	])("reads the spreadsheet %s: %s", (name, expected) => {
		for (const mimeType of Object.values(SPREADSHEET_TYPES))
			for (const folder of ["Arbeidsgrupper", "Planer og oversikter"])
				expect(isInScope(getRoot(folder), { ...createFile(name), mimeType })).toBe(expected);
	});

	it("reads only the spreadsheets among plans and overviews", () => {
		expect(isInScope(getRoot("Planer og oversikter"), createFile("Tidligere styrer"))).toBe(false);
	});

	it("opens a folder that is a root of its own only once", () => {
		const { id, name } = getRoot("Bedriftsgruppa");
		expect(shouldOpenFolder({ id, name })).toBe(false);
	});

	it("keeps the newest of copies in the same folder", () => {
		const copies = [
			{ title: "Vedtekter v25.pdf", path: "a", modifiedAt: 1 },
			{ title: "vedtekter v25", path: "a", modifiedAt: 2 },
			{ title: "vedtekter v25", path: "b", modifiedAt: 1 },
		];
		expect(getNewestFiles(copies)).toEqual([copies[1], copies[2]]);
	});
});
