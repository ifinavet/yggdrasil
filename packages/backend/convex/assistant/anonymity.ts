import { REMOVED, removeSecrets } from "./scope";

export const MIN_GROUP_FOR_ANONYMITY = 5;

const LINK = /(?:https?:\/\/|www\.)\S+/gi;
const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;
const HANDLE = /@[\p{L}\p{N}._-]+/gu;
const PHONE = /\+?\d(?:[\s.()-]{0,2}\d){7,}/g;
const WORD = /[\p{L}\p{M}]+/gu;

const NAME_PARTICLES = new Set(["al", "av", "de", "den", "der", "du", "el", "la", "von"]);
const COMMON_WORDS = new Set(
	`alm an and andre are art ask bakke bar be berg birk bjørn bo bra by can dag dal dale do else
	eng even falk far fin finn frank fri gard glad god grace gran grande gry ha hall han hans haug
	hell her ho holm hope hus is jo joy kan lang le li lie lin lind liv long lund lunde lys mai man
	mark marked may min mo mor my myr ny no nor odd or per ro rose rune sand se si signe sin skog
	so sol son stein stig storm strand sund sunn tale the to tone tor tro ulv ung van vang vi vik
	vinter vold voll vår våge will young øye`.split(/\s+/),
);

const toLower = (word: string) => word.toLocaleLowerCase("nb");

const removeAccents = (word: string) =>
	word.normalize("NFD").replaceAll(/\p{M}/gu, "").replaceAll("ø", "o").replaceAll("æ", "ae");

const listSpellings = (word: string) => [
	word,
	removeAccents(word),
	word.replaceAll("å", "aa").replaceAll("ø", "oe").replaceAll("æ", "ae"),
	word.replaceAll("aa", "å").replaceAll("oe", "ø").replaceAll("ae", "æ"),
];

export function createAnonymizer(names: readonly string[]) {
	const nameWords = new Set(
		names
			.flatMap((name) => toLower(name.normalize("NFC")).match(WORD) ?? [])
			.filter((word) => word.length > 1 && !NAME_PARTICLES.has(word))
			.flatMap(listSpellings),
	);

	function isName(word: string) {
		const lowered = toLower(word);
		const isLowercase = word === lowered;
		return [lowered, lowered.replace(/s$/, "")].some(
			(candidate) => nameWords.has(candidate) && !(isLowercase && COMMON_WORDS.has(candidate)),
		);
	}

	return (text: string) =>
		removeSecrets(text.normalize("NFC"))
			.replaceAll(LINK, REMOVED)
			.replaceAll(EMAIL, REMOVED)
			.replaceAll(HANDLE, REMOVED)
			.replaceAll(PHONE, REMOVED)
			.replaceAll(WORD, (word) => (isName(word) ? REMOVED : word));
}
