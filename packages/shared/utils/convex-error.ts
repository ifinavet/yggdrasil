import { ConvexError } from "convex/values";

export function getConvexErrorMessage(
	error: unknown,
	fallback = "Noe gikk galt. Prøv igjen.",
): string {
	return error instanceof ConvexError && typeof error.data === "string"
		? error.data.replace(/^Unauthorized: /, "")
		: fallback;
}

export function isMissingDocumentError(error: unknown): boolean {
	if (error instanceof ConvexError) {
		return typeof error.data === "string" && /(ble ikke funnet|finnes ikke)\.$/.test(error.data);
	}
	return error instanceof Error && error.message.includes("ArgumentValidationError");
}
