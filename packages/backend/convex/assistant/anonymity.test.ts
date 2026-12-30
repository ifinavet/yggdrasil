import { describe, expect, it } from "vitest";
import { createAnonymizer } from "./anonymity";

describe("createAnonymizer", () => {
	const anonymize = createAnonymizer([
		"Kari Anne",
		"Nordmann-Østby",
		"Per",
		"Berg",
		"Dag",
		"André",
		"Åse",
		"Hans",
		"Ola",
		"Jonas",
		"de Vries",
		"Bjørnar",
		"Haakon",
	]);

	it.each([
		["full name", "Kari Anne Nordmann-Østby var flink", "X X X-X var flink"],
		["lowercase name", "takk til kari og ola", "takk til X og X"],
		["uppercase name", "KARI!", "X!"],
		["genitive", "Karis foredrag, Kari's kake og Jonas' quiz", "X foredrag, X's kake og X' quiz"],
		["missing accents", "Andre, ase og nordmann-ostby", "X, X og X-X"],
		["spelled-out letters", "Aase, Bjoernar, Haakon og Håkon", "X, X, X og X"],
		["decomposed letters", "A\u030Ase var bra", "X var bra"],
		["name with digits", "kari123", "X123"],
		["name that is a word", "Per og Dag holdt foredrag", "X og X holdt foredrag"],
		[
			"word that is a name",
			"2 per dag, på et berg, med hans andre",
			"2 per dag, på et berg, med hans andre",
		],
		["similar words", "Øla, karikatur og perfekt", "Øla, karikatur og perfekt"],
		["name particle", "De var flinke", "De var flinke"],
		["email", "Skriv til ola.n@uio.no.", "Skriv til X."],
		["phone", "Ring 412 34 567, +47 41234567 eller 41-23-45-67", "Ring X, X eller X"],
		["handle", "Følg @kari_n på insta", "Følg X på insta"],
		["link", "Se https://linkedin.com/in/karinordmann nå", "Se X nå"],
		["national id and password", "010190 12345, passord: hemmelig", "X, passord: X"],
		["numbers", "40 plasser kl. 16:00 i 2026", "40 plasser kl. 16:00 i 2026"],
	])("handles %s", (_case, text, expected) => {
		expect(anonymize(text).replaceAll("[fjernet]", "X")).toBe(expected);
	});
});
