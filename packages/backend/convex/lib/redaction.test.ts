import { describe, expect, it } from "vitest";
import { removeSecrets } from "./redaction";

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
