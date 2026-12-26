import { COMPANY_CONTACT_EMAIL } from "@workspace/shared/constants";
import { convexErrorMessage } from "@workspace/shared/utils";

export const UNEXPECTED_COMPANY_ERROR = `Noe gikk galt. Prøv igjen, eller skriv til ${COMPANY_CONTACT_EMAIL}.`;

export function companyErrorMessage(error: unknown): string {
	return convexErrorMessage(error, UNEXPECTED_COMPANY_ERROR);
}
