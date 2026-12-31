export const ORG_NUMBER_PATTERN = /^\d{9}$/;

const CHECK_DIGIT_WEIGHTS = [3, 2, 7, 6, 5, 4, 3, 2];

export function normalizeOrgNumber(value: string): string {
	return value.replace(/\s/g, "");
}

export function isValidOrgNumber(value: string): boolean {
	const digits = normalizeOrgNumber(value);
	if (!ORG_NUMBER_PATTERN.test(digits)) return false;

	const sum = CHECK_DIGIT_WEIGHTS.reduce(
		(total, weight, index) => total + weight * Number(digits[index]),
		0,
	);
	const remainder = sum % 11;
	const checkDigit = remainder === 0 ? 0 : 11 - remainder;

	return checkDigit === Number(digits[8]);
}

export function formatOrgNumber(orgNumber: string): string {
	return normalizeOrgNumber(orgNumber).replace(/(\d{3})(?=\d)/g, "$1 ");
}

export function toCompanyProfileOrgNumber(orgNumber: string): number {
	return Number(normalizeOrgNumber(orgNumber));
}
