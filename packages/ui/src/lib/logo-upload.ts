import { LOGO_MESSAGES } from "@workspace/shared/logo";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { logoCodecs } from "./logo-codecs";
import { compressLogo, type LogoCodecs, LogoCompressionError } from "./logo-compression";
import { uploadFile } from "./upload-file";

export async function uploadLogo(
	file: Blob,
	generateUploadUrl: () => Promise<string>,
	codecs: LogoCodecs = logoCodecs,
): Promise<string> {
	return uploadFile(await compressLogo(file, codecs), generateUploadUrl);
}

export function formatLogoUploadError(
	error: unknown,
	fallback: string = LOGO_MESSAGES.uploadFailed,
): string {
	if (error instanceof LogoCompressionError) return error.message;
	return getConvexErrorMessage(error, fallback);
}
