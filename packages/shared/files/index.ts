export const FILE_TYPES = {
	pdf: "application/pdf",
	word: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	excel: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	csv: "text/csv",
} as const;

const TYPE_BY_EXTENSION: ReadonlyMap<string, string> = new Map([
	["pdf", FILE_TYPES.pdf],
	["docx", FILE_TYPES.word],
	["xlsx", FILE_TYPES.excel],
	["csv", FILE_TYPES.csv],
	["txt", "text/plain"],
	["md", "text/markdown"],
	["png", "image/png"],
	["jpg", "image/jpeg"],
	["jpeg", "image/jpeg"],
	["webp", "image/webp"],
	["svg", "image/svg+xml"],
]);

const BYTES_PER_MB = 1_000_000;
export const MAX_FILE_BYTES = 10 * BYTES_PER_MB;
export const MAX_IMAGE_BYTES = BYTES_PER_MB;

export const MAX_ATTACHED_FILES = 4;
export const MAX_FILE_NAME_LENGTH = 200;
export const ATTACHMENT_ACCEPT = [
	...[...TYPE_BY_EXTENSION.keys()].map((extension) => `.${extension}`),
	...new Set(TYPE_BY_EXTENSION.values()),
].join(",");

export const isImage = (contentType: string) => contentType.startsWith("image/");

export const getFileType = (name: string) =>
	TYPE_BY_EXTENSION.get(name.split(".").at(-1)?.toLowerCase() ?? "");

export function getFileProblem(name: string, size: number) {
	const contentType = getFileType(name);
	if (!contentType) return "Filen må være PDF, Word, Excel, CSV, tekst eller et bilde.";
	const maxBytes = isImage(contentType) ? MAX_IMAGE_BYTES : MAX_FILE_BYTES;
	if (size > maxBytes)
		return `${isImage(contentType) ? "Bildet" : "Filen"} kan være høyst ${maxBytes / BYTES_PER_MB} MB.`;
	return size === 0 ? "Filen er tom." : undefined;
}
