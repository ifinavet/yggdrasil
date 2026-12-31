import { REMOVED, removeSecrets } from "./redaction";

export const MIN_GROUP_FOR_ANONYMITY = 5;

const EMAIL_SIGN = String.raw`(?:\s*@\s*|\s*[\[({<]\s*(?:@|at?|krøllalfa|alfakrøll)\s*[\])}>]\s*|\s*-at-\s*|\s+(?:at|krøllalfa|alfakrøll)\s+)`;
const DOMAIN_DOT = String.raw`(?:\.|\s*[\[({<]\s*(?:dot|punktum)\s*[\])}>]\s*|\s+(?:dot|punktum)\s+)`;
const LABEL = String.raw`[\p{L}\p{N}\-]+`;
const LOCAL_PART = String.raw`[\p{L}\p{N}._%+\-]`;
const HOST_ENDINGS = "ai|co|com|dev|dk|edu|eu|fi|io|org|uk|xyz";
const WORD_ENDINGS = "app|blog|de|info|me|net|no|page|se|site|tech";

const createHostPattern = (endings: string, flags: string) =>
	new RegExp(String.raw`(?:${LABEL}\.)+(?:${endings})(?![\p{L}\p{N}\-])(?:[?#:]\S*)?`, flags);

const CONTACT_PATTERNS = [
	new RegExp(`${LOCAL_PART}+${EMAIL_SIGN}${LABEL}(?:${DOMAIN_DOT}${LABEL})+`, "giu"),
	/(?:[a-z]{2,10}:\/\/|www\.)\S+/gi,
	new RegExp(String.raw`(?:${LABEL}\.)+\p{L}{2,}\/\S*`, "gu"),
	createHostPattern(HOST_ENDINGS, "giu"),
	createHostPattern(`${WORD_ENDINGS}|${WORD_ENDINGS.toUpperCase()}`, "gu"),
	new RegExp(`${LOCAL_PART}*@${LOCAL_PART}+`, "gu"),
	/~\p{L}[\p{L}\p{N}._-]*/gu,
];

const DASH = String.raw`[\-\u2010-\u2015\u2212]`;
const YEAR = String.raw`(?:19\d|20[0-4])\d`;
const MONTH = "(?:0?[1-9]|1[0-2])";
const DAY = String.raw`(?:0?[1-9]|[12]\d|3[01])`;
const CLOCK = String.raw`(?:[01]?\d|2[0-4])[.:][0-5]\d`;
const THOUSANDS = String.raw`\d{1,3}(?:[^\S\n]|\.)`;
const ROUND_AMOUNT = String.raw`\d{1,3}(?:(?:[^\S\n]|\.)000)+`;
const DAY_MINUTES = String.raw`(?:[01]\d|2[0-4])[0-5]\d`;
const NEXT_DIGIT = String.raw`(?:[^\S\n]|[.()\/_*\-\u2010-\u2015\u2212]){0,3}\d`;
const ORDINARY_NUMBERS = [
	String.raw`(?:${DAY}\.(?:${MONTH}\.?)?\s?${DASH}\s?)?${DAY}[./\-]\s?${MONTH}[./\-]\s?${YEAR}`,
	`${YEAR}-${MONTH}-${DAY}`,
	String.raw`${YEAR}\s?(?:${DASH}|\/)\s?${YEAR}`,
	String.raw`${CLOCK}\s?${DASH}\s?${CLOCK}`,
	String.raw`(?<=\bkl\.?\s?)${DAY_MINUTES}\s?${DASH}\s?${DAY_MINUTES}`,
	String.raw`${ROUND_AMOUNT}(?:\s?${DASH}\s?${ROUND_AMOUNT})?(?!${NEXT_DIGIT})`,
	String.raw`(?<=\bkr\.?\s?)${THOUSANDS}(?:\d{3}(?:[^\S\n]|\.))*\d{3}`,
	String.raw`${THOUSANDS}(?:\d{3}(?:[^\S\n]|\.))*\d{3}(?=\s?(?:kr|kroner|nok)\b)`,
].join("|");
const LONG_NUMBER = new RegExp(
	String.raw`((?<![\d+])(?:${ORDINARY_NUMBERS})(?!\d))|\+\d(?:${NEXT_DIGIT}){6,}|\d(?:${NEXT_DIGIT}){7,}`,
	"giu",
);

const MIN_USERNAME_SURNAME = 5;
const WORD = /[\p{L}\p{M}]+/gu;
const LATIN_LETTER = /\p{Script=Latin}/u;
const NAME_PARTICLES = new Set(["al", "av", "de", "den", "der", "du", "el", "la", "von"]);
const COMMON_WORDS = new Set(
	`alm an and andre are art ask bakke bar be berg birk bjørn bo bra by can dag dal dale do du else
	eng even falk far fin finn frank fri få får gard glad god grace gran grande gry gå ha hall han
	hans haug hell her ho holm hope hus is jo joy kan lang le li lie lin lind liv long lund lunde lys
	mai man mark marked may min mo mor my myr må mål ny nå no nor odd or per ro rose rune sand se si
	signe sin skog så so sol son stein stig storm strand stå sund sunn tale the to tone tor tro ulv
	ung van vang var vi vik vinter vold voll vår våge will young år øye`.split(/\s+/),
);

const BASE_LETTERS: Readonly<Record<string, string>> = {
	æ: "ae",
	ð: "d",
	đ: "d",
	ı: "i",
	ł: "l",
	ø: "o",
	œ: "oe",
	ß: "ss",
	þ: "th",
};
const LETTER_PAIRS: Readonly<Record<string, string>> = {
	å: "aa",
	ä: "ae",
	ö: "oe",
	ø: "oe",
	ü: "ue",
};

const PAIRED_LETTER = /([åäöøü])/;
const MAX_SPELLINGS = 256;

const toLower = (word: string) => word.toLocaleLowerCase("nb");

const replaceLetters = (word: string, letters: Readonly<Record<string, string>>) =>
	Array.from(word, (letter) => letters[letter] ?? letter).join("");

const removeAccents = (word: string) =>
	replaceLetters(word, BASE_LETTERS).normalize("NFD").replaceAll(/\p{M}/gu, "");

const createSpellingKey = (word: string) =>
	removeAccents(word)
		.replaceAll("e", "")
		.replaceAll(/(.)\1+/gu, "$1");

function listSpellings(word: string) {
	return word.split(PAIRED_LETTER).reduce<string[]>(
		(beginnings, part) => {
			const pair = beginnings.length < MAX_SPELLINGS ? LETTER_PAIRS[part] : undefined;
			return [removeAccents(part), ...(pair ? [pair] : [])].flatMap((ending) =>
				beginnings.map((beginning) => beginning + ending),
			);
		},
		[""],
	);
}

function hasSharedSpelling(word: string, nameWords: readonly string[] = []) {
	if (nameWords.length === 0) return false;
	const spellings = new Set(listSpellings(word));
	return nameWords.some((nameWord) =>
		listSpellings(nameWord).some((spelling) => spellings.has(spelling)),
	);
}

const splitName = (fullName: string): string[] =>
	toLower(fullName.normalize("NFC")).match(WORD) ?? [];

const isDistinctive = (part: string) =>
	!NAME_PARTICLES.has(part) && (part.length > 1 || !LATIN_LETTER.test(part));

function listNameWords(fullName: string) {
	const parts = splitName(fullName);
	const words = parts.filter(isDistinctive);
	const joinedPairs = words.flatMap((first) =>
		words
			.filter((second) => second !== first)
			.flatMap((second) => [
				first + second,
				...(second.length >= MIN_USERNAME_SURNAME ? [first.charAt(0) + second] : []),
			]),
	);
	const wholeName = parts.length > 1 ? [parts.join("")] : [];
	return [...words, ...joinedPairs, ...wholeName];
}

function groupNameWords(fullNames: readonly string[]) {
	const nameWordsByKey = new Map<string, string[]>();
	for (const word of new Set(fullNames.flatMap(listNameWords))) {
		const key = createSpellingKey(word);
		nameWordsByKey.set(key, [...(nameWordsByKey.get(key) ?? []), word]);
	}
	return nameWordsByKey;
}

function createPhrasePattern(names: readonly string[][]) {
	const phrases = names
		.filter((parts) => parts.length > 1)
		.flatMap((parts) => [parts, [...parts].reverse()])
		.map((parts) => parts.join(String.raw`[\s\-]+`));
	return phrases.length > 0
		? new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${phrases.join("|")})(?![\p{L}\p{N}])`, "giu")
		: undefined;
}

const removePattern = (text: string, pattern: RegExp | undefined) =>
	pattern ? text.replaceAll(pattern, REMOVED) : text;

export function createFullNameRemover(fullName: string) {
	const parts = splitName(fullName);
	const pattern = createPhrasePattern([parts, [...parts.slice(0, 1), ...parts.slice(1).slice(-1)]]);
	return (text: string) => removePattern(text, pattern);
}

export function createNameRemover(fullNames: readonly string[]) {
	const nameWordsByKey = groupNameWords(fullNames);
	const shortNamePattern = createPhrasePattern(
		fullNames.map(splitName).filter((parts) => !parts.some(isDistinctive)),
	);

	function isName(word: string) {
		const lowered = toLower(word);
		const isLowercase = word === lowered;
		return [lowered, lowered.replace(/s$/, "")].some(
			(candidate) =>
				!(isLowercase && COMMON_WORDS.has(candidate)) &&
				hasSharedSpelling(candidate, nameWordsByKey.get(createSpellingKey(candidate))),
		);
	}

	return (text: string) =>
		removePattern(text, shortNamePattern).replaceAll(WORD, (word) =>
			isName(word) ? REMOVED : word,
		);
}

export function createAnonymizer(fullNames: readonly string[]) {
	const removeNames = createNameRemover(fullNames);
	return (text: string) =>
		removeNames(
			CONTACT_PATTERNS.reduce(
				(cleaned, pattern) => cleaned.replaceAll(pattern, REMOVED),
				removeSecrets(text.normalize("NFKC").replaceAll(/\p{Cf}/gu, "")),
			).replaceAll(LONG_NUMBER, (_match, ordinaryNumber?: string) => ordinaryNumber ?? REMOVED),
		);
}
