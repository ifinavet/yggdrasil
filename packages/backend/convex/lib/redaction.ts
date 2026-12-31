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
