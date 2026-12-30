import { describe, expect, it } from "vitest";
import { createAnonymizer } from "./anonymity";

describe("createAnonymizer", () => {
	const anonymize = createAnonymizer([
		"Kari Anne Nordmann-Østby",
		"Per Berg",
		"Dag André",
		"Åse Hans",
		"Ola Nordmann",
		"Jonas de Vries",
		"Bjørnar Haakon",
		"Łukasz Đặng",
		"Jürgen Müller",
		"Lea Weiß",
		"Schroeder Weissmann",
		"Li Ma",
		"Kåre Ødegård",
		"Odegaard Moe",
		"伟 王",
		"De Y",
	]);
	const markRemovals = (text: string) => anonymize(text).replaceAll("[fjernet]", "X");

	it.each([
		["full name", "Kari Anne Nordmann-Østby var flink", "X X X-X var flink"],
		["lowercase name", "takk til kari og ola", "takk til X og X"],
		["uppercase name", "KARI!", "X!"],
		["genitive", "Karis foredrag, Kari's kake og Jonas' quiz", "X foredrag, X's kake og X' quiz"],
		["missing accents", "Andre, ase og nordmann-ostby", "X, X og X-X"],
		["decomposed letters", "A\u030Ase var bra", "X var bra"],
		["spelled-out letters", "Aase, Bjoernar, Haakon og Håkon", "X, X, X og X"],
		["Polish letters", "Łukasz, Lukasz og lukasz", "X, X og X"],
		["Vietnamese letters", "Đặng, Dang og dang", "X, X og X"],
		["German letters", "Müller, Mueller, Muller, Weiß og Weiss", "X, X, X, X og X"],
		["mixed spellings", "Odegaard, Oedegard, Ødegaard og Oedegård", "X, X, X og X"],
		["mixed joined spellings", "KaareOdegard og kareoedegaard", "X og X"],
		["one-letter Chinese names", "伟 王, 王 伟 og 伟王", "X X, X X og X"],
		["name of short words", "Takk til De Y, y de og De-Y", "Takk til X, X og X"],
		["accents missing in Bifrost", "Schröder og Weißmann", "X og X"],
		["name with digits", "kari123", "X123"],
		["joined names", "KariNordmann, karinordmann og nordmannkari", "X, X og X"],
		["joined with digits", "olanordmann99 og ola_nordmann", "X99 og X_X"],
		["joined spelled out", "AaseHans og LukaszDang", "X og X"],
		["initial and surname", "knordmann, onordmann2", "X, X2"],
		["invisible characters", "Ka\u200Bri og No\u00ADrdmann", "X og X"],
		["name that is a word", "Per og Dag holdt foredrag", "X og X holdt foredrag"],
		["national id and password", "010190 12345, passord: hemmelig", "X, passord: X"],
	])("removes %s", (_case, text, expected) => {
		expect(markRemovals(text)).toBe(expected);
	});

	it.each([
		["email", "Skriv til olan@uio.no.", "Skriv til X."],
		["email with spaces", "olan @ gmail.com", "X"],
		["email with (at)", "olan (at) gmail.com, olan[at]gmail.com", "X, X"],
		["full-width phone", "\uFF14\uFF11\uFF12\uFF13\uFF14\uFF15\uFF16\uFF17", "X"],
		["email with (a)", "olan(a)gmail.com", "X"],
		["email with dashes", "olan -at- gmail.com", "X"],
		["email with at", "olan at gmail.com", "X"],
		["email with (dot)", "olan (at) gmail (dot) com", "X"],
		["email with krøllalfa", "olan krøllalfa gmail punktum com", "X"],
		["email without a domain ending", "olan@gmail", "X"],
		["handle", "Følg @kari_n på insta", "Følg X på insta"],
		["home page handle", "Se ~karin", "Se X"],
		["link", "Se https://linkedin.com/in/karinordmann nå", "Se X nå"],
		["link with www", "www.eksempel.no/karin", "X"],
		["LinkedIn link", "Se linkedin.com/in/ola-n nå", "Se X nå"],
		["uppercase link", "LinkedIn.com/in/ola-n", "X"],
		["GitHub link", "github.com/karinord og no.linkedin.com/in/karin", "X og X"],
		["university link", "ifi.uio.no/~karin", "X"],
		["host", "Se olan.dev", "Se X"],
		["uppercase host", "OLAN.DEV, olan.DEV og olan.NO", "X, X og X"],
		["capitalized host", "Olan.Dev og Olan.Com", "X og X"],
	])("removes %s", (_case, text, expected) => {
		expect(markRemovals(text)).toBe(expected);
	});

	it.each([
		"41234567",
		"412 34 567",
		"41 23 45 67",
		"41-23-45-67",
		"41.23.45.67",
		"4123 4567",
		"41 234 567",
		"41 234 000",
		"412\u201334\u2013567",
		"412 \u2014 34 \u2014 567",
		"412/34/567",
		"412\u00A034\u00A0567",
		"+47 41234567",
		"0047 412 34 567",
		"(+47) 412 34 567",
		"+46 70-123 45 67",
		"070-123 45 67",
		"(555) 123-4567",
		"2210-2230",
		"4 1 2 3 4 5 6 7",
		"412_34_567",
		"412*34*567",
		"456 000 - 87",
		"815 000-00",
		"80.000/123",
		"kl 9800-1001",
		"2077-2098",
	])("removes the phone number %s", (phone) => {
		expect(anonymize(`Ring ${phone} i dag`)).not.toMatch(/\d/);
		expect(anonymize(`Den 12.10.2026 ${phone}`).replace("12.10.2026", "")).not.toMatch(/\d/);
	});

	it.each([
		"40 plasser kl. 16:00 i 2026",
		"Den 12.10.2026 var fin",
		"Den 1.2.2026, 12/10/2026 og 12/10-2026",
		"Fra 2026-10-12",
		"Fra 12.10.2026 16:00 til 18:00",
		"Den 12.-14.10.2026 og 12.10-14.10.2026",
		"Studieåret 2025-2026, 2025/2026 og 2025\u20132026",
		"De omsetter for 10 000 000 kr",
		"De har 10 000 000 brukere",
		"Lønn på 500 000 - 600 000 kr",
		"Lønn på 500 000\u2013600 000",
		"De tjente 12 345 678 kr og kr 12.345.678",
		"Kl. 16.00-18.00 og kl 1600-1800",
		"2 per dag, på et berg, med hans andre",
		"De var flinke",
		"Olaf, karikatur og perfekt",
		"Vi kan bli flere",
		"Jeg må si at maten var god, og nå må de få mer",
		"Bra tempo.Mer mat og f.eks. pizza, osv.",
		"Bra mat.De var flinke",
		"Jeg bor i Oslo.No vet det, spør der.Me too",
		"Fin app.Info kom sent.Se på det",
		"De var y og x",
		"Snakk mer om TCP/IP, og/eller Node.js",
	])("keeps %s", (text) => {
		expect(anonymize(text)).toBe(text);
	});
});
