import { z } from "zod";
import { formatOrList } from "../utils/list";

export const LOGO_FORMAT_LABELS = {
	"image/png": "PNG",
	"image/svg+xml": "SVG",
	"image/webp": "WebP",
	"image/jpeg": "JPEG",
} as const;

export type LogoContentType = keyof typeof LOGO_FORMAT_LABELS;

export const LOGO_CONTENT_TYPES = Object.keys(LOGO_FORMAT_LABELS) as [
	LogoContentType,
	...LogoContentType[],
];
export const LOGO_ACCEPT = LOGO_CONTENT_TYPES.join(",");
export const LOGO_MAX_BYTES = 1_000_000;
export const LOGO_SOURCE_MAX_BYTES = 20_000_000;
export const LOGO_MAX_EDGE_PX = 1024;

const BYTES_PER_MB = 1_000_000;
const formatNames = formatOrList(Object.values(LOGO_FORMAT_LABELS));

export const LOGO_MESSAGES = {
	wrongType: `Logoen må være ${formatNames}.`,
	tooLarge: `Logoen kan være høyst ${LOGO_MAX_BYTES / BYTES_PER_MB} MB.`,
	sourceTooLarge: `Filen kan være høyst ${LOGO_SOURCE_MAX_BYTES / BYTES_PER_MB} MB.`,
	notCompressible: "Vi klarte ikke å gjøre logoen liten nok. Prøv en enklere fil.",
	uploadFailed: "Opplastingen feilet. Prøv igjen.",
	hint: `${formatNames}, høyst ${LOGO_SOURCE_MAX_BYTES / BYTES_PER_MB} MB.`,
} as const;

function buildLogoFileSchema(maxBytes: number, tooLarge: string) {
	return z.object({
		contentType: z.enum(LOGO_CONTENT_TYPES, { error: LOGO_MESSAGES.wrongType }),
		size: z.number().max(maxBytes, tooLarge),
	});
}

export const storedLogoSchema = buildLogoFileSchema(LOGO_MAX_BYTES, LOGO_MESSAGES.tooLarge);
export const sourceLogoSchema = buildLogoFileSchema(
	LOGO_SOURCE_MAX_BYTES,
	LOGO_MESSAGES.sourceTooLarge,
);

function getSchemaProblem(
	schema: ReturnType<typeof buildLogoFileSchema>,
	contentType: string | undefined,
	size: number,
): string | null {
	const result = schema.safeParse({ contentType, size });
	return result.success ? null : (result.error.issues[0]?.message ?? LOGO_MESSAGES.wrongType);
}

export function getLogoProblem(contentType: string | undefined, size: number): string | null {
	return getSchemaProblem(storedLogoSchema, contentType, size);
}

export function getSourceLogoProblem(contentType: string | undefined, size: number): string | null {
	return getSchemaProblem(sourceLogoSchema, contentType, size);
}
