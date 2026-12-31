import { LOGO_MESSAGES } from "@workspace/shared/logo";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { logoCodecs } from "./logo-codecs";
import { compressLogo, LogoCompressionError } from "./logo-compression";

const UPLOAD_TIMEOUT_MS = 60_000;

export async function uploadLogo(
	file: Blob,
	generateUploadUrl: () => Promise<string>,
): Promise<string> {
	const logo = await compressLogo(file, logoCodecs);
	const response = await fetch(await generateUploadUrl(), {
		method: "POST",
		headers: { "Content-Type": logo.type },
		body: logo,
		signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
	});
	if (!response.ok) throw new Error(LOGO_MESSAGES.uploadFailed);
	const { storageId } = (await response.json()) as { storageId: string };
	return storageId;
}

export function formatLogoUploadError(
	error: unknown,
	fallback: string = LOGO_MESSAGES.uploadFailed,
): string {
	if (error instanceof LogoCompressionError) return error.message;
	return getConvexErrorMessage(error, fallback);
}
