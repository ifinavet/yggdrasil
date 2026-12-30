import { describe, expect, it } from "vitest";
import {
	getNewestFiles,
	isInScope,
	READABLE_TYPES,
	ROOTS,
	type Root,
	removeSecrets,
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

describe("secrets", () => {
	it.each([
		["Konto 1234 56 78903.", "Konto [fjernet]."],
		["Konto 1234.56.78903", "Konto [fjernet]"],
		["Konto 1234\u00a056\u00a078903", "Konto [fjernet]"],
		["Fnr 010203\u00a012345", "Fnr [fjernet]"],
		["Passord:\n\nhemmelig123\n\nNeste", "Passord:\n\n[fjernet]\n\nNeste"],
		["Fnr 010203 12345 og 01020312345", "Fnr [fjernet] og [fjernet]"],
		["**Passord:** hemmelig123\nNeste", "**Passord:** [fjernet]\nNeste"],
		["Passordet er Eksempel1!", "Passordet er [fjernet]"],
		["password=abc", "password=[fjernet]"],
		["Passord for alle: abc12;def34", "Passord for alle: [fjernet]"],
		["Passordet til skjermen er: **Eksempel1**", "Passordet til skjermen er: **[fjernet]"],
		["| Passord | \\-abcDEF9 |\n\nNeste", "| Passord | [fjernet] |\n\nNeste"],
		["Koden til skapet er **1234**.", "Koden til skapet er **[fjernet]"],
		["Dørkode: 12 34", "Dørkode: [fjernet]"],
		[
			"| Konto | Passord | Eier |\n| --- | --- | --- |\n| Oda | abc 123 | Leder |\n| Canva |  | PR |",
			"| Konto | Passord | [fjernet] |\n| --- | --- | --- |\n| Oda | [fjernet] | Leder |\n| Canva |  | PR |",
		],
		["Passordet er Eksempel1! Se rutinen.", "Passordet er [fjernet] Se rutinen."],
		["Koden er 1234, ring: Ola", "Koden er [fjernet] ring: Ola"],
		[
			"| Konto | Passord | PIN-kode |\n| --- | --- | --- |\n| Oda | hemmelig | 4321 |",
			"| Konto | Passord | [fjernet] |\n| --- | --- | --- |\n| Oda | [fjernet] | [fjernet] |",
		],
	])("removes them from %s", (text, expected) => {
		expect(removeSecrets(text)).toBe(expected);
	});

	it.each([
		"Ring +47 412 34 567",
		"Org.nr. 912 345 678",
		"Søknad på 102 856 kr, møte 24.11.2026",
		"https://docs.google.com/document/d/abcDEF12345678901gHij/edit",
		"Bytt passord i Fiken",
		"Rabattkoden er NAVET20, og mva-koden er 3",
		"Koden til nettsiden er åpen",
		"| Rom | Plasser |\n| --- | --- |\n| Escape | 60 |",
	])("leaves %s alone", (text) => {
		expect(removeSecrets(text)).toBe(text);
	});

	it("removes a password that is followed by another label", () => {
		expect(removeSecrets("Passordet er Eksempel1! Bruker: Oda")).not.toContain("Eksempel1");
	});

	it("reads a long line without slowing down", () => {
		const started = performance.now();
		removeSecrets(`Dørkode: ${"_".repeat(60_000)}x`);
		expect(performance.now() - started).toBeLessThan(500);
	});
});
