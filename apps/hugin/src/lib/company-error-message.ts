import { COMPANY_CONTACT_EMAIL } from "@workspace/shared/constants";
import { getConvexErrorMessage } from "@workspace/shared/utils";

export const UNEXPECTED_COMPANY_ERROR = `Noe gikk galt. Prøv igjen, eller skriv til ${COMPANY_CONTACT_EMAIL}.`;

export function formatCompanyError(error: unknown): string {
	return getConvexErrorMessage(error, UNEXPECTED_COMPANY_ERROR);
}
